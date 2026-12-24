import type { HintPacket, NetworkItem } from "../protocol/serverPackets";
import type { IdNameMaps } from "./dataPackageMaps";
import type { ReceivedItemRecord } from "./packetHandlers";
import { resolveLocationName } from "./resolveNames";
import { gameForHintLocation } from "./slotGames";

/** How the tracker learned that this check holds the item. */
export type KnownCheckSource = "hint" | "scout" | "received";

export type KnownItemCheck = {
  locationId: number;
  findingPlayer: number;
  found: boolean;
  source: KnownCheckSource;
};

export type GameItemRow = {
  itemId: number;
  name: string;
  knownChecks: KnownItemCheck[];
};

/**
 * Offer a hint request unless every known copy of the item is already found.
 * Unfound items, unknown placements, and items with remaining unfound copies stay hintable.
 */
export function shouldOfferItemHintRequest(knownChecks: KnownItemCheck[]): boolean {
  const foundCount = knownChecks.filter((check) => check.found).length;
  if (foundCount === 0) return true;
  return knownChecks.some((check) => !check.found);
}

function checkKey(locationId: number, findingPlayer: number): string {
  return `${findingPlayer}:${locationId}`;
}

/**
 * Checks that contain `itemId` for this slot, using only packets the tracker already received.
 * Does not infer placements from the data package.
 */
export function knownChecksForItem(options: {
  itemId: number;
  mySlot: number;
  hints: HintPacket[];
  scoutedLocations: Record<number, NetworkItem[]>;
  receivedItems: ReceivedItemRecord[];
  checkedLocationIds: number[];
}): KnownItemCheck[] {
  const { itemId, mySlot, hints, scoutedLocations, receivedItems, checkedLocationIds } = options;
  const checked = new Set(checkedLocationIds);
  const byKey = new Map<string, KnownItemCheck>();

  const upsert = (next: KnownItemCheck) => {
    const key = checkKey(next.locationId, next.findingPlayer);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, next);
      return;
    }
    const sourceRank: Record<KnownCheckSource, number> = { received: 3, hint: 2, scout: 1 };
    byKey.set(key, {
      locationId: next.locationId,
      findingPlayer: next.findingPlayer,
      found: prev.found || next.found,
      source: sourceRank[next.source] >= sourceRank[prev.source] ? next.source : prev.source,
    });
  };

  for (const h of hints) {
    if (h.receiving_player !== mySlot) continue;
    if (h.item !== itemId) continue;
    upsert({
      locationId: h.location,
      findingPlayer: h.finding_player,
      found: h.found,
      source: "hint",
    });
  }

  for (const [locRaw, items] of Object.entries(scoutedLocations)) {
    const locationId = Number(locRaw);
    if (!Number.isFinite(locationId)) continue;
    for (const ni of items) {
      // LocationInfo.player is the receiving slot, not the finder.
      if (ni.player !== mySlot) continue;
      if (ni.item !== itemId) continue;
      upsert({
        locationId,
        findingPlayer: mySlot,
        found: checked.has(locationId),
        source: "scout",
      });
    }
  }

  for (const rec of receivedItems) {
    const ni = rec.item;
    if (ni.item !== itemId) continue;
    upsert({
      locationId: ni.location,
      findingPlayer: ni.player,
      found: true,
      source: "received",
    });
  }

  return [...byKey.values()].sort(
    (a, b) => a.locationId - b.locationId || a.findingPlayer - b.findingPlayer,
  );
}

/** Item names from the signed-in game's data package, with known checks attached. */
export function listSignedInGameItems(options: {
  maps: IdNameMaps | undefined;
  mySlot: number;
  hints: HintPacket[];
  scoutedLocations: Record<number, NetworkItem[]>;
  receivedItems: ReceivedItemRecord[];
  checkedLocationIds: number[];
}): GameItemRow[] {
  const { maps } = options;
  if (!maps) return [];
  const rows: GameItemRow[] = [];
  for (const [idRaw, name] of Object.entries(maps.itemIdToName)) {
    const itemId = Number(idRaw);
    if (!Number.isFinite(itemId) || itemId <= 0) continue;
    if (typeof name !== "string" || name.length === 0) continue;
    rows.push({
      itemId,
      name,
      knownChecks: knownChecksForItem({ ...options, itemId }),
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.itemId - b.itemId);
  return rows;
}

export function formatKnownCheckLabel(options: {
  check: KnownItemCheck;
  mapsByGame: Record<string, IdNameMaps>;
  slotGames: Record<number, string>;
  sessionGame: string;
}): string {
  const game = gameForHintLocation(options.slotGames, options.check.findingPlayer) ?? options.sessionGame;
  return resolveLocationName(options.mapsByGame, game, options.check.locationId);
}
