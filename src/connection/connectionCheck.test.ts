import { describe, expect, it, vi } from "vitest";
import {
  CONNECTION_CHECK_INTERVAL_MS,
  CONNECTION_PROBE_TIMEOUT_MS,
  confirmIntendedSocket,
  connectionCheckIntervalMs,
  connectionProbeTimeoutMs,
  isSocketIdle,
  roomLivenessProbePacket,
  slotLivenessProbePacket,
} from "./connectionCheck";
import { WEBSOCKET_OPEN, type LivenessSocket } from "./socketLiveness";

function fakeSocket(options?: {
  readyState?: number;
  onSend?: (socket: ReturnType<typeof fakeSocket>) => void;
}): LivenessSocket & { sent: unknown[]; emit: (type: "message" | "close") => void } {
  const listeners: Record<string, Array<(ev: Event) => void>> = {
    message: [],
    close: [],
  };
  const sent: unknown[] = [];
  const socket = {
    readyState: options?.readyState ?? WEBSOCKET_OPEN,
    sent,
    send(data: string) {
      sent.push(JSON.parse(data) as unknown);
      options?.onSend?.(socket);
    },
    addEventListener(type: "message" | "close", listener: (ev: Event) => void) {
      listeners[type]?.push(listener);
    },
    removeEventListener(type: "message" | "close", listener: (ev: Event) => void) {
      listeners[type] = (listeners[type] ?? []).filter((fn) => fn !== listener);
    },
    emit(type: "message" | "close") {
      for (const listener of [...(listeners[type] ?? [])]) {
        listener(new Event(type));
      }
    },
  };
  return socket;
}

describe("connection check intervals", () => {
  it("uses defaults when env is empty", () => {
    expect(connectionCheckIntervalMs({})).toBe(CONNECTION_CHECK_INTERVAL_MS);
    expect(connectionProbeTimeoutMs({})).toBe(CONNECTION_PROBE_TIMEOUT_MS);
  });

  it("reads positive millisecond overrides", () => {
    expect(connectionCheckIntervalMs({ VITE_CONNECTION_CHECK_INTERVAL_MS: "1500" })).toBe(1500);
    expect(connectionProbeTimeoutMs({ VITE_CONNECTION_PROBE_TIMEOUT_MS: "800" })).toBe(800);
  });

  it("ignores invalid overrides", () => {
    expect(connectionCheckIntervalMs({ VITE_CONNECTION_CHECK_INTERVAL_MS: "nope" })).toBe(
      CONNECTION_CHECK_INTERVAL_MS,
    );
    expect(connectionProbeTimeoutMs({ VITE_CONNECTION_PROBE_TIMEOUT_MS: "0" })).toBe(
      CONNECTION_PROBE_TIMEOUT_MS,
    );
  });
});

describe("liveness probe packets", () => {
  it("uses GetDataPackage for the unsigned room socket", () => {
    expect(roomLivenessProbePacket(["Pick Me Game"])).toEqual({
      cmd: "GetDataPackage",
      games: ["Pick Me Game"],
    });
  });

  it("uses a read-only Get for a signed-in slot socket", () => {
    expect(slotLivenessProbePacket()).toEqual({
      cmd: "Get",
      keys: ["_read_race_mode"],
    });
  });
});

describe("isSocketIdle", () => {
  it("treats missing activity as idle", () => {
    expect(isSocketIdle(undefined, 10_000, 5_000)).toBe(true);
  });

  it("does not treat recent inbound traffic as idle", () => {
    expect(isSocketIdle(9_000, 10_000, 5_000)).toBe(false);
  });

  it("treats silence longer than the idle window as idle", () => {
    expect(isSocketIdle(1_000, 10_000, 5_000)).toBe(true);
  });
});

describe("confirmIntendedSocket", () => {
  it("skips sockets the user does not intend to keep", async () => {
    const socket = fakeSocket({ readyState: 3 });
    await expect(
      confirmIntendedSocket({
        intended: false,
        socket,
        idle: true,
        probePacket: roomLivenessProbePacket([]),
        timeoutMs: 50,
      }),
    ).resolves.toBe("skip");
    expect(socket.sent).toEqual([]);
  });

  it("recovers a closed socket that is still intended", async () => {
    await expect(
      confirmIntendedSocket({
        intended: true,
        socket: fakeSocket({ readyState: 3 }),
        idle: false,
        probePacket: roomLivenessProbePacket([]),
        timeoutMs: 50,
      }),
    ).resolves.toBe("recover");
  });

  it("keeps a recently active OPEN socket without probing", async () => {
    const socket = fakeSocket();
    await expect(
      confirmIntendedSocket({
        intended: true,
        socket,
        idle: false,
        probePacket: roomLivenessProbePacket(["A"]),
        timeoutMs: 50,
      }),
    ).resolves.toBe("alive");
    expect(socket.sent).toEqual([]);
  });

  it("keeps a quiet OPEN socket when the probe is answered", async () => {
    const socket = fakeSocket({
      onSend: (s) => {
        queueMicrotask(() => s.emit("message"));
      },
    });
    await expect(
      confirmIntendedSocket({
        intended: true,
        socket,
        idle: true,
        probePacket: slotLivenessProbePacket(),
        timeoutMs: 200,
      }),
    ).resolves.toBe("alive");
  });

  it("recovers a zombie OPEN socket when the probe times out", async () => {
    vi.useFakeTimers();
    const socket = fakeSocket();
    const pending = confirmIntendedSocket({
      intended: true,
      socket,
      idle: true,
      probePacket: roomLivenessProbePacket(["A"]),
      timeoutMs: 300,
    });
    await vi.advanceTimersByTimeAsync(300);
    await expect(pending).resolves.toBe("recover");
    vi.useRealTimers();
  });
});
