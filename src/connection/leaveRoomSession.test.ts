import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveRoomSession } from "./leaveRoomSession";
import {
  SLOT_CONNECTION_COLORS_STORAGE_KEY,
  loadSlotConnectionColors,
  slotConnectionColorKey,
} from "./slotConnectionColorsStorage";

function mockLocalStorage() {
  let store: Record<string, string> = {};
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      store = {};
    },
  });
}

function fakeSocket() {
  return { close: vi.fn() };
}

describe("leaveRoomSession", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("closes the room socket when no slots are signed in", () => {
    mockLocalStorage();
    const roomSocket = fakeSocket();
    leaveRoomSession({
      roomSocket,
      slotSessions: [],
      host: "127.0.0.1",
      port: "53087",
      seedName: "seed-a",
    });
    expect(roomSocket.close).toHaveBeenCalledTimes(1);
  });

  it("closes every slot socket and the room socket", () => {
    mockLocalStorage();
    const roomSocket = fakeSocket();
    const slotA = fakeSocket();
    const slotB = fakeSocket();
    leaveRoomSession({
      roomSocket,
      slotSessions: [
        { socket: slotA, session: { connected: { team: 0, slot: 1 } } },
        { socket: slotB, session: { connected: { team: 0, slot: 2 } } },
      ],
      host: "127.0.0.1",
      port: "53087",
      seedName: "seed-a",
    });
    expect(slotA.close).toHaveBeenCalledTimes(1);
    expect(slotB.close).toHaveBeenCalledTimes(1);
    expect(roomSocket.close).toHaveBeenCalledTimes(1);
  });

  it("removes stored slot colors for the room being left", () => {
    mockLocalStorage();
    const keyA = slotConnectionColorKey("127.0.0.1", "53087", "seed-a", 0, 1);
    const keyOther = slotConnectionColorKey("127.0.0.1", "53087", "seed-b", 0, 1);
    localStorage.setItem(
      SLOT_CONNECTION_COLORS_STORAGE_KEY,
      JSON.stringify({
        [keyA]: "#1565c0",
        [keyOther]: "#2e7d32",
      }),
    );

    leaveRoomSession({
      roomSocket: fakeSocket(),
      slotSessions: [{ socket: fakeSocket(), session: { connected: { team: 0, slot: 1 } } }],
      host: "127.0.0.1",
      port: "53087",
      seedName: "seed-a",
    });

    expect(loadSlotConnectionColors()).toEqual({
      [keyOther]: "#2e7d32",
    });
  });

  it("still closes sockets when the room socket is already gone", () => {
    mockLocalStorage();
    const slotA = fakeSocket();
    leaveRoomSession({
      roomSocket: null,
      slotSessions: [{ socket: slotA, session: { connected: { team: 0, slot: 1 } } }],
      host: "127.0.0.1",
      port: "53087",
      seedName: null,
    });
    expect(slotA.close).toHaveBeenCalledTimes(1);
  });
});
