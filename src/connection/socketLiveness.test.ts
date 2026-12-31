import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WEBSOCKET_OPEN,
  isWebSocketOpen,
  probeWebSocketLiveness,
  type LivenessSocket,
} from "./socketLiveness";

function fakeSocket(readyState = WEBSOCKET_OPEN): LivenessSocket & {
  emit: (type: "message" | "close") => void;
  sent: string[];
} {
  const listeners: Record<string, Array<(ev: Event) => void>> = {
    message: [],
    close: [],
  };
  const sent: string[] = [];
  return {
    readyState,
    sent,
    send(data: string) {
      sent.push(data);
    },
    addEventListener(type, listener) {
      listeners[type]?.push(listener);
    },
    removeEventListener(type, listener) {
      listeners[type] = (listeners[type] ?? []).filter((fn) => fn !== listener);
    },
    emit(type) {
      for (const listener of [...(listeners[type] ?? [])]) {
        listener(new Event(type));
      }
    },
  };
}

describe("isWebSocketOpen", () => {
  it("treats only OPEN as transport-alive", () => {
    expect(isWebSocketOpen({ readyState: WEBSOCKET_OPEN })).toBe(true);
    expect(isWebSocketOpen({ readyState: 0 })).toBe(false);
    expect(isWebSocketOpen({ readyState: 2 })).toBe(false);
    expect(isWebSocketOpen({ readyState: 3 })).toBe(false);
    expect(isWebSocketOpen(null)).toBe(false);
  });
});

describe("probeWebSocketLiveness", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves true when any inbound frame arrives", async () => {
    const socket = fakeSocket();
    const pending = probeWebSocketLiveness(socket, { cmd: "GetDataPackage", games: [] }, 1_000);
    expect(socket.sent).toEqual([JSON.stringify([{ cmd: "GetDataPackage", games: [] }])]);
    socket.emit("message");
    await expect(pending).resolves.toBe(true);
  });

  it("resolves false when the socket closes during the probe", async () => {
    const socket = fakeSocket();
    const pending = probeWebSocketLiveness(socket, { cmd: "Get", keys: ["_read_race_mode"] }, 1_000);
    socket.emit("close");
    await expect(pending).resolves.toBe(false);
  });

  it("resolves false when a quiet probe times out", async () => {
    vi.useFakeTimers();
    const socket = fakeSocket();
    const pending = probeWebSocketLiveness(socket, { cmd: "GetDataPackage", games: ["A"] }, 500);
    await vi.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toBe(false);
  });

  it("resolves false without sending when the socket is not OPEN", async () => {
    const socket = fakeSocket(3);
    await expect(probeWebSocketLiveness(socket, { cmd: "GetDataPackage", games: [] }, 100)).resolves.toBe(
      false,
    );
    expect(socket.sent).toEqual([]);
  });

  it("resolves false when send throws", async () => {
    const socket = fakeSocket();
    socket.send = () => {
      throw new Error("send failed");
    };
    await expect(probeWebSocketLiveness(socket, { cmd: "GetDataPackage", games: [] }, 100)).resolves.toBe(
      false,
    );
  });
});
