/** Archipelago server → client packets used by the tracker (beyond RoomInfo / Connected). */

export interface RoomUpdatePacket {
  cmd: "RoomUpdate";
  checked_locations?: number[];
  hint_points?: number;
  players?: import("./connectPackets").NetworkPlayer[];
}

export interface DataPackagePacket {
  cmd: "DataPackage";
  data: DataPackageContents;
}

/** Subset of Data Package Contents we need for name resolution. */
export type DataPackageContents = {
  games?: Record<
    string,
    {
      location_name_to_id?: Record<string, number>;
      item_name_to_id?: Record<string, number>;
    }
  >;
};

/** Server → client: values live under `keys` (see network protocol Retrieved). */
export interface RetrievedPacket {
  cmd: "Retrieved";
  keys?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SetReplyPacket {
  cmd: "SetReply";
  key: string;
  value: unknown;
}

/** https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#networkitem */
export interface NetworkItem {
  item: number;
  location: number;
  /** Slot of the world where the item was found (finder). */
  player: number;
  flags: number;
}

/** https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#locationinfo */
export interface LocationInfoPacket {
  cmd: "LocationInfo";
  locations: NetworkItem[];
}

/** https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#locationscouts */
export interface LocationScoutsPacket {
  cmd: "LocationScouts";
  locations: number[];
  create_as_hint: number;
}

/** https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#receiveditems */
export interface ReceivedItemsPacket {
  cmd: "ReceivedItems";
  /** Next empty slot in the receiving client's item list; `0` means full inventory replacement. */
  index: number;
  items: NetworkItem[];
}

/** https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#hint */
export interface HintPacket {
  receiving_player: number;
  finding_player: number;
  location: number;
  item: number;
  found: boolean;
  entrance?: string;
  item_flags?: number;
  status?: number;
}

/** Matches Archipelago `NetUtils.HintStatus` (IntEnum). */
export const HINT_STATUS = {
  HINT_UNSPECIFIED: 0,
  HINT_NO_PRIORITY: 10,
  HINT_AVOID: 20,
  HINT_PRIORITY: 30,
  HINT_FOUND: 40,
} as const;

export interface PrintJsonPacket {
  cmd: "PrintJSON";
  data?: unknown[];
  type?: string;
}

export interface GetDataPackagePacket {
  cmd: "GetDataPackage";
  /** Required on Archipelago 0.6.8+: missing `games` is treated as an empty set. */
  games: string[];
}

export interface GetPacket {
  cmd: "Get";
  keys: string[];
}

export interface SetNotifyPacket {
  cmd: "SetNotify";
  keys: string[];
}

/** Client → server: https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#updatehint */
export interface UpdateHintPacket {
  cmd: "UpdateHint";
  /** Finding player's slot ID (`Hint.finding_player`). */
  player: number;
  location: number;
  status: number;
}

export function buildGetDataPackagePacket(games: string[]): GetDataPackagePacket {
  return { cmd: "GetDataPackage", games };
}

export function buildGetPacket(keys: string[]): GetPacket {
  return { cmd: "Get", keys };
}

export function buildSetNotifyPacket(keys: string[]): SetNotifyPacket {
  return { cmd: "SetNotify", keys };
}

export function buildUpdateHintPacket(args: {
  /** Finding player's slot ID (`Hint.finding_player`). */
  player: number;
  location: number;
  status: number;
}): UpdateHintPacket {
  return {
    cmd: "UpdateHint",
    player: args.player,
    location: args.location,
    status: args.status,
  };
}

/** Values for `LocationScouts.create_as_hint` (see upstream network protocol). */
export const LOCATION_SCOUT_CREATE_AS_HINT = {
  /** Scout only; no hint. */
  NONE: 0,
  /** Create hints and broadcast to all clients. */
  BROADCAST_ALL: 1,
  /** Create hints; broadcast only new hints (typical “share” / avoid duplicate spam). */
  BROADCAST_NEW: 2,
} as const;

export function buildLocationScoutsPacket(args: {
  locations: number[];
  /**
   * `0` = scout only; `1` = create hints + broadcast all; `2` = create hints + broadcast only new.
   * Defaults to `0`.
   */
  createAsHint?: number;
}): LocationScoutsPacket {
  return {
    cmd: "LocationScouts",
    locations: args.locations,
    create_as_hint: args.createAsHint ?? 0,
  };
}

/** Client → server: https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#createhints */
export interface CreateHintsPacket {
  cmd: "CreateHints";
  locations: number[];
  /** Slot whose locations are being hinted. Defaults to the requesting slot. */
  player?: number;
  status?: number;
}

/** Client → server: https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md#say */
export interface SayPacket {
  cmd: "Say";
  text: string;
}

export function buildCreateHintsPacket(args: {
  locations: number[];
  player?: number;
  status?: number;
}): CreateHintsPacket {
  const packet: CreateHintsPacket = {
    cmd: "CreateHints",
    locations: args.locations,
  };
  if (args.player !== undefined) packet.player = args.player;
  if (args.status !== undefined) packet.status = args.status;
  return packet;
}

export function buildSayPacket(text: string): SayPacket {
  return { cmd: "Say", text };
}

/** Documented server command: `!hint <item name>` requests a hint for that item. */
export function hintItemSayText(itemName: string): string {
  return `!hint ${itemName}`;
}

export function readHintsStorageKey(team: number, slot: number): string {
  return `_read_hints_${team}_${slot}`;
}

export function locationNameGroupsStorageKey(gameName: string): string {
  return `_read_location_name_groups_${gameName}`;
}
