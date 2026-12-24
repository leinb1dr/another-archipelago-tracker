import {
  buildCreateHintsPacket,
  buildSayPacket,
  hintItemSayText,
  type CreateHintsPacket,
  type SayPacket,
} from "../protocol/serverPackets";
import type { KnownItemCheck } from "./gameItems";

/**
 * Server hint cost in points: `max(1, int(hint_cost% * location_count))` when cost is on, else 0.
 * Matches Archipelago `Context.get_hint_cost`.
 */
export function hintCostPoints(hintCostPercent: number, locationCount: number): number {
  if (!Number.isFinite(hintCostPercent) || hintCostPercent <= 0) return 0;
  if (!Number.isFinite(locationCount) || locationCount <= 0) return 0;
  return Math.max(1, Math.trunc(hintCostPercent * 0.01 * locationCount));
}

export type HintRequestPlan =
  | { kind: "createHints"; packets: CreateHintsPacket[] }
  | { kind: "sayHint"; packet: SayPacket; text: string };

/**
 * If the tracker already knows unhinted checks for this item, create those hints.
 * Otherwise a click cannot name a location, so send the documented `!hint` command.
 */
export function planHintRequest(options: {
  itemName: string;
  knownChecks: KnownItemCheck[];
}): HintRequestPlan {
  const unhinted = options.knownChecks.filter((c) => c.source !== "hint");
  if (unhinted.length > 0) {
    const byFinder = new Map<number, number[]>();
    for (const check of unhinted) {
      const list = byFinder.get(check.findingPlayer) ?? [];
      if (!list.includes(check.locationId)) list.push(check.locationId);
      byFinder.set(check.findingPlayer, list);
    }
    const packets = [...byFinder.entries()].map(([player, locations]) =>
      buildCreateHintsPacket({ locations, player }),
    );
    return { kind: "createHints", packets };
  }
  const text = hintItemSayText(options.itemName);
  return { kind: "sayHint", packet: buildSayPacket(text), text };
}
