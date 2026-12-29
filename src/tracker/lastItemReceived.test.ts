import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectedPacket } from "../protocol/connectPackets";
import type { NetworkItem } from "../protocol/serverPackets";
import {
  beginLastItemReceivedVisit,
  formatLastItemReceivedAt,
  itemsSinceLastReceived,
  lastItemReceivedStorageKey,
  loadLastItemReceived,
  nextLastItemReceived,
  processTrackerPacket,
  recordLastItemReceived,
  saveLastItemReceived,
  startLastItemReceivedVisit,
} from "./lastItemReceived";
import { initTrackerState, type TrackerRuntimeState } from "./packetHandlers";

const KEY = lastItemReceivedStorageKey("seed", 0, 1);

const item = (id: number): NetworkItem => ({ item: id, location: 100 + id, player: 2, flags: 0 });

const connected: ConnectedPacket = { cmd: "Connected", team: 0, slot: 1, players: [] };

function visit(storageKey = KEY): TrackerRuntimeState {
  return beginLastItemReceivedVisit(initTrackerState(connected), storageKey);
}

function receive(state: TrackerRuntimeState, index: number, items: NetworkItem[], storageKey = KEY) {
  return processTrackerPacket(state, { cmd: "ReceivedItems", index, items }, "Game", { storageKey });
}

function newIds(state: TrackerRuntimeState): number[] {
  return itemsSinceLastReceived(state.receivedItems, state.lastItemReceivedAtVisitStart).map((r) => r.item.item);
}

describe("lastItemReceived", () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    });
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keys storage by encoded seed, team, and slot", () => {
    expect(lastItemReceivedStorageKey("my seed", 0, 3)).toBe("archipelago-tracker.lastItemReceived:v1:my%20seed:0:3");
  });

  it("round-trips and ignores corrupt values", () => {
    expect(loadLastItemReceived(KEY)).toBeNull();
    saveLastItemReceived(KEY, { receivedAt: 5, itemCount: 2 });
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 5, itemCount: 2 });
    for (const raw of ["not-json", "null", "[]", '{"receivedAt":"x","itemCount":1}', '{"receivedAt":1,"itemCount":-1}']) {
      store[KEY] = raw;
      expect(loadLastItemReceived(KEY)).toBeNull();
    }
  });

  it("tolerates missing or failing storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(startLastItemReceivedVisit(KEY)).toBeNull();
    vi.stubGlobal("localStorage", undefined);
    expect(loadLastItemReceived(KEY)).toBeNull();
    expect(() => saveLastItemReceived(KEY, { receivedAt: 1, itemCount: 1 })).not.toThrow();
  });

  it("keeps the marker when the inventory is unchanged", () => {
    const stored = { receivedAt: 10, itemCount: 3 };
    expect(nextLastItemReceived(stored, 3, 99)).toBe(stored);
    expect(nextLastItemReceived(stored, 4, 99)).toEqual({ receivedAt: 99, itemCount: 4 });
    expect(recordLastItemReceived(KEY, [], 99)).toEqual({ receivedAt: null, itemCount: 0 });
  });

  it("treats the first visit as a baseline and records every item received", () => {
    let state = visit();
    expect(state.lastItemReceivedAtVisitStart).toBeNull();
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: null, itemCount: 0 });

    state = receive(state, 0, [item(1), item(2)]);
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 1_000, itemCount: 2 });

    vi.setSystemTime(2_000);
    state = receive(state, 2, [item(3)]);
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 2_000, itemCount: 3 });
    expect(newIds(state)).toEqual([]);
  });

  it("lists items received while away and keeps them for the visit", () => {
    receive(visit(), 0, [item(1), item(2)]);

    vi.setSystemTime(5_000);
    let state = visit();
    state = receive(state, 0, [item(1), item(2), item(3), item(4)]);
    expect(state.lastItemReceivedAtVisitStart).toEqual({ receivedAt: 1_000, itemCount: 2 });
    expect(newIds(state)).toEqual([3, 4]);
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 5_000, itemCount: 4 });

    state = processTrackerPacket(state, { cmd: "RoomUpdate", hint_points: 9 }, "Game", { storageKey: KEY });
    state = receive(state, 0, [item(1), item(2), item(3), item(4)]);
    expect(newIds(state)).toEqual([3, 4]);

    const later = receive(visit(), 0, [item(1), item(2), item(3), item(4)]);
    expect(newIds(later)).toEqual([]);
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 5_000, itemCount: 4 });
  });

  it("adds items received during the current visit", () => {
    receive(visit(), 0, [item(1)]);

    vi.setSystemTime(3_000);
    let state = receive(visit(), 0, [item(1), item(2)]);
    vi.setSystemTime(4_000);
    state = receive(state, 2, [item(3)]);
    expect(newIds(state)).toEqual([2, 3]);
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 4_000, itemCount: 3 });
  });

  it("counts identical items received in the same millisecond", () => {
    receive(visit(), 0, [item(1)]);
    const state = receive(visit(), 0, [item(1), item(1)]);
    expect(newIds(state)).toEqual([1]);
  });

  it("shows items that arrived after a visit with an empty inventory", () => {
    visit();
    const state = receive(visit(), 0, [item(7)]);
    expect(newIds(state)).toEqual([7]);
  });

  it("does not move the marker on a ReceivedItems index mismatch", () => {
    let state = receive(visit(), 0, [item(1)]);
    vi.setSystemTime(2_000);
    state = receive(state, 5, [item(2)]);
    expect(state.receivedItemsSyncError).not.toBeNull();
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 1_000, itemCount: 1 });
  });

  it("keeps separate markers per slot", () => {
    const other = lastItemReceivedStorageKey("seed", 0, 2);
    receive(visit(), 0, [item(1)]);
    expect(visit(other).lastItemReceivedAtVisitStart).toBeNull();
    expect(loadLastItemReceived(KEY)).toEqual({ receivedAt: 1_000, itemCount: 1 });
  });

  it("formats the stored time", () => {
    const at = new Date(1_700_000_000_000);
    expect(formatLastItemReceivedAt(at.getTime())).toBe(`${at.toLocaleDateString()} ${at.toLocaleTimeString()}`);
  });
});
