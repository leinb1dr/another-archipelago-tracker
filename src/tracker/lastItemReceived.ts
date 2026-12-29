import { processUnknownPacket, type ReceivedItemRecord, type TrackerRuntimeState } from "./packetHandlers";
import type { ResolveReceivedItemsFirstSeen } from "./receivedItemsFirstSeenMerge";

const LAST_ITEM_RECEIVED_PREFIX = "archipelago-tracker.lastItemReceived:v1:";

/**
 * When this slot last received an item, plus the inventory position at that time.
 * `NetworkItem` carries no timestamp, so the position is what comparisons use.
 */
export type LastItemReceived = {
  /** Milliseconds since Unix epoch, or `null` while the slot has received no items. */
  receivedAt: number | null;
  /** Number of received items at `receivedAt`; the next new item sits at this index. */
  itemCount: number;
};

export function lastItemReceivedStorageKey(seedName: string, team: number, slot: number): string {
  return `${LAST_ITEM_RECEIVED_PREFIX}${encodeURIComponent(seedName)}:${team}:${slot}`;
}

function isLastItemReceived(x: unknown): x is LastItemReceived {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return false;
  const { receivedAt, itemCount } = x as Record<string, unknown>;
  const timeOk = receivedAt === null || (typeof receivedAt === "number" && Number.isFinite(receivedAt));
  return timeOk && typeof itemCount === "number" && Number.isInteger(itemCount) && itemCount >= 0;
}

export function loadLastItemReceived(storageKey: string): LastItemReceived | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null || raw === "") return null;
    const parsed = JSON.parse(raw) as unknown;
    return isLastItemReceived(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLastItemReceived(storageKey: string, value: LastItemReceived): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    /* quota / private mode */
  }
}

/**
 * Reads the marker left by the previous visit. Call this before handling any
 * `ReceivedItems` of the new visit, and keep the result for the whole visit.
 * Returns `null` on the first visit and records that the slot was visited,
 * because the server sends no `ReceivedItems` for an empty inventory.
 */
export function startLastItemReceivedVisit(storageKey: string): LastItemReceived | null {
  const previous = loadLastItemReceived(storageKey);
  if (previous === null) {
    saveLastItemReceived(storageKey, { receivedAt: null, itemCount: 0 });
  }
  return previous;
}

/** Next stored marker for the full inventory, or the same object when nothing new arrived. */
export function nextLastItemReceived(
  stored: LastItemReceived | null,
  itemCount: number,
  now: number,
): LastItemReceived {
  if (stored !== null && itemCount === stored.itemCount) return stored;
  return { receivedAt: itemCount === 0 ? null : now, itemCount };
}

/** Moves the stored marker forward when the inventory has grown. */
export function recordLastItemReceived(
  storageKey: string,
  receivedItems: readonly ReceivedItemRecord[],
  now: number,
): LastItemReceived {
  const stored = loadLastItemReceived(storageKey);
  const next = nextLastItemReceived(stored, receivedItems.length, now);
  if (next !== stored) saveLastItemReceived(storageKey, next);
  return next;
}

/** Items after the marker captured at the start of this visit. */
export function formatLastItemReceivedAt(ms: number): string {
  const at = new Date(ms);
  return `${at.toLocaleDateString()} ${at.toLocaleTimeString()}`;
}

export function itemsSinceLastReceived(
  receivedItems: readonly ReceivedItemRecord[],
  visitStart: LastItemReceived | null,
): ReceivedItemRecord[] {
  if (visitStart === null) return [];
  return receivedItems.slice(visitStart.itemCount);
}

/** Captures the previous visit's marker on a fresh session before any of its packets are applied. */
export function beginLastItemReceivedVisit(
  state: TrackerRuntimeState,
  storageKey: string,
): TrackerRuntimeState {
  return { ...state, lastItemReceivedAtVisitStart: startLastItemReceivedVisit(storageKey) };
}

/** Applies a server packet and advances the stored marker when the inventory changed. */
export function processTrackerPacket(
  prev: TrackerRuntimeState,
  packet: unknown,
  gameName: string,
  options: { storageKey: string; resolveReceivedItemsFirstSeen?: ResolveReceivedItemsFirstSeen },
): TrackerRuntimeState {
  const next = processUnknownPacket(prev, packet, gameName, {
    resolveReceivedItemsFirstSeen: options.resolveReceivedItemsFirstSeen,
  });
  if (next.receivedItems !== prev.receivedItems) {
    recordLastItemReceived(options.storageKey, next.receivedItems, Date.now());
  }
  return next;
}
