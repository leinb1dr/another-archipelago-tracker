import type { NetworkPlayer } from "../protocol/connectPackets";
import type { IdNameMaps } from "./dataPackageMaps";
import { resolveItemName, resolveLocationName } from "./resolveNames";

/** Maps already loaded for this tracker session, used to turn PrintJSON ids into names. */
export type PrintJsonNameLookup = {
  mapsByGame: Record<string, IdNameMaps>;
  players: NetworkPlayer[];
  slotGames: Record<number, string>;
  sessionGame: string;
};

function parseNumericId(text: string): number | null {
  if (!/^-?\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : null;
}

function knownPlayerName(players: NetworkPlayer[], slot: number): string | null {
  const p = players.find((x) => x.slot === slot);
  if (!p) return null;
  const name = p.alias || p.name;
  return name.length > 0 ? name : null;
}

function knownItemName(
  mapsByGame: Record<string, IdNameMaps>,
  itemId: number,
  preferredGame: string | undefined,
): string | null {
  const resolved = resolveItemName(mapsByGame, itemId, preferredGame);
  return resolved === `#${itemId}` ? null : resolved;
}

function knownLocationName(
  mapsByGame: Record<string, IdNameMaps>,
  locationId: number,
  preferredGame: string,
): string | null {
  const resolved = resolveLocationName(mapsByGame, preferredGame, locationId);
  return resolved === `#${locationId}` ? null : resolved;
}

function gameForPartPlayer(
  lookup: PrintJsonNameLookup,
  player: unknown,
): string {
  if (typeof player === "number" && Number.isFinite(player)) {
    return lookup.slotGames[player] ?? lookup.sessionGame;
  }
  return lookup.sessionGame;
}

function displayTextForPart(part: Record<string, unknown>, lookup?: PrintJsonNameLookup): string {
  const raw = typeof part.text === "string" ? part.text : "";
  if (!lookup || raw.length === 0) return raw;
  const type = typeof part.type === "string" ? part.type : "";
  const id = parseNumericId(raw);
  if (id === null) return raw;

  if (type === "player_id") {
    return knownPlayerName(lookup.players, id) ?? raw;
  }
  if (type === "item_id") {
    return knownItemName(lookup.mapsByGame, id, gameForPartPlayer(lookup, part.player)) ?? raw;
  }
  if (type === "location_id") {
    return knownLocationName(lookup.mapsByGame, id, gameForPartPlayer(lookup, part.player)) ?? raw;
  }
  return raw;
}

/**
 * Flatten Archipelago `PrintJSON.data` parts into a single display string.
 * When `lookup` is provided, `player_id` / `item_id` / `location_id` parts are
 * replaced with names from the player list and data package. Unknown ids stay as ids.
 */
export function printJsonDataText(data: unknown, lookup?: PrintJsonNameLookup): string {
  if (!Array.isArray(data)) return "";
  const parts: string[] = [];
  for (const part of data) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    if (part === null || typeof part !== "object") continue;
    const text = displayTextForPart(part as Record<string, unknown>, lookup);
    if (text.length > 0) {
      parts.push(text);
    }
  }
  return parts.join("");
}

export type HintFeedbackPacket = {
  cmd: string;
  type?: string;
  text?: string;
  original_cmd?: string;
  data?: unknown;
};

/** Server text to show after a hint request, or null if this packet is unrelated. */
export function hintRequestFeedbackFromPacket(
  packet: unknown,
  lookup?: PrintJsonNameLookup,
): string | null {
  if (packet === null || typeof packet !== "object" || !("cmd" in packet)) return null;
  const p = packet as HintFeedbackPacket;
  if (p.cmd === "InvalidPacket") {
    const original = p.original_cmd;
    if (original === "Say" || original === "CreateHints" || original === undefined) {
      return typeof p.text === "string" && p.text.length > 0 ? p.text : "The server refused the hint request.";
    }
    return null;
  }
  if (p.cmd !== "PrintJSON") return null;
  const text = printJsonDataText(p.data, lookup).trim();
  if (!text) return null;
  if (p.type === "CommandResult" || p.type === "Hint" || p.type === "ServerChat") {
    return text;
  }
  return null;
}
