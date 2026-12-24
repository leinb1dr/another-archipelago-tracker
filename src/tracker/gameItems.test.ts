import { describe, expect, it } from "vitest";
import type { HintPacket, NetworkItem } from "../protocol/serverPackets";
import {
  formatKnownCheckLabel,
  knownChecksForItem,
  listSignedInGameItems,
  shouldOfferItemHintRequest,
} from "./gameItems";
import type { ReceivedItemRecord } from "./packetHandlers";

const hint = (o: Partial<HintPacket> & Pick<HintPacket, "item" | "location">): HintPacket => ({
  receiving_player: 1,
  finding_player: 1,
  found: false,
  ...o,
});

describe("knownChecksForItem", () => {
  it("uses hints for this slot and item only", () => {
    const checks = knownChecksForItem({
      itemId: 200,
      mySlot: 1,
      hints: [
        hint({ item: 200, location: 100 }),
        hint({ item: 201, location: 101 }),
        hint({ item: 200, location: 300, receiving_player: 2, finding_player: 2 }),
      ],
      scoutedLocations: {},
      receivedItems: [],
      checkedLocationIds: [],
    });
    expect(checks).toEqual([
      { locationId: 100, findingPlayer: 1, found: false, source: "hint" },
    ]);
  });

  it("uses scouted LocationInfo when the receiver is this slot", () => {
    const scouted: Record<number, NetworkItem[]> = {
      102: [{ item: 202, location: 102, player: 1, flags: 1 }],
      101: [{ item: 202, location: 101, player: 2, flags: 0 }],
    };
    const checks = knownChecksForItem({
      itemId: 202,
      mySlot: 1,
      hints: [],
      scoutedLocations: scouted,
      receivedItems: [],
      checkedLocationIds: [102],
    });
    expect(checks).toEqual([
      { locationId: 102, findingPlayer: 1, found: true, source: "scout" },
    ]);
  });

  it("uses ReceivedItems locations", () => {
    const receivedItems: ReceivedItemRecord[] = [
      {
        item: { item: 201, location: 100, player: 1, flags: 0 },
        firstSeenAt: 1,
      },
    ];
    const checks = knownChecksForItem({
      itemId: 201,
      mySlot: 1,
      hints: [],
      scoutedLocations: {},
      receivedItems,
      checkedLocationIds: [100],
    });
    expect(checks).toEqual([
      { locationId: 100, findingPlayer: 1, found: true, source: "received" },
    ]);
  });

  it("does not invent a check when nothing has revealed the item", () => {
    expect(
      knownChecksForItem({
        itemId: 202,
        mySlot: 1,
        hints: [],
        scoutedLocations: {},
        receivedItems: [],
        checkedLocationIds: [100, 101],
      }),
    ).toEqual([]);
  });
});

describe("listSignedInGameItems", () => {
  it("lists data-package item names sorted and skips reserved ids", () => {
    const rows = listSignedInGameItems({
      maps: {
        locationIdToName: { 100: "Alpha" },
        itemIdToName: { 201: "Shared Trinket", 200: "E2E Item", [-1]: "Archipelago" },
      },
      mySlot: 1,
      hints: [hint({ item: 200, location: 100, found: true })],
      scoutedLocations: {},
      receivedItems: [],
      checkedLocationIds: [100],
    });
    expect(rows.map((r) => r.name)).toEqual(["E2E Item", "Shared Trinket"]);
    expect(rows[0]?.knownChecks).toHaveLength(1);
    expect(rows[1]?.knownChecks).toEqual([]);
  });

  it("returns an empty list when the data package is missing", () => {
    expect(
      listSignedInGameItems({
        maps: undefined,
        mySlot: 1,
        hints: [],
        scoutedLocations: {},
        receivedItems: [],
        checkedLocationIds: [],
      }),
    ).toEqual([]);
  });
});

describe("shouldOfferItemHintRequest", () => {
  it("offers a hint when the item has not been found", () => {
    expect(shouldOfferItemHintRequest([])).toBe(true);
    expect(
      shouldOfferItemHintRequest([
        { locationId: 100, findingPlayer: 1, found: false, source: "hint" },
      ]),
    ).toBe(true);
  });

  it("hides a hint when every known copy is found", () => {
    expect(
      shouldOfferItemHintRequest([
        { locationId: 101, findingPlayer: 1, found: true, source: "hint" },
      ]),
    ).toBe(false);
    expect(
      shouldOfferItemHintRequest([
        { locationId: 101, findingPlayer: 1, found: true, source: "received" },
        { locationId: 100, findingPlayer: 1, found: true, source: "received" },
      ]),
    ).toBe(false);
  });

  it("keeps a hint when some copies are found and others are still unfound", () => {
    expect(
      shouldOfferItemHintRequest([
        { locationId: 103, findingPlayer: 1, found: true, source: "hint" },
        { locationId: 104, findingPlayer: 1, found: false, source: "hint" },
      ]),
    ).toBe(true);
  });
});

describe("formatKnownCheckLabel", () => {
  it("resolves the location in the finding player's game", () => {
    expect(
      formatKnownCheckLabel({
        check: { locationId: 300, findingPlayer: 2, found: false, source: "hint" },
        mapsByGame: {
          "Pick Me Game": { locationIdToName: { 100: "Alpha" }, itemIdToName: {} },
          "Second Quest": { locationIdToName: { 300: "SQ Location One" }, itemIdToName: {} },
        },
        slotGames: { 1: "Pick Me Game", 2: "Second Quest" },
        sessionGame: "Pick Me Game",
      }),
    ).toBe("SQ Location One");
  });
});
