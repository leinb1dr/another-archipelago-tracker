import { describe, expect, it } from "vitest";
import type { NetworkPlayer } from "../protocol/connectPackets";
import type { IdNameMaps } from "./dataPackageMaps";
import {
  hintRequestFeedbackFromPacket,
  printJsonDataText,
  type PrintJsonNameLookup,
} from "./printJsonText";

const players: NetworkPlayer[] = [
  { team: 0, slot: 1, alias: "Dandoku", name: "Dandoku" },
  { team: 0, slot: 10, alias: "Seeker", name: "Seeker" },
];

const mapsByGame: Record<string, IdNameMaps> = {
  "Pick Me Game": {
    itemIdToName: { 172000009: "Moon Pearl" },
    locationIdToName: { 4108321659: "Eastern Palace - Big Chest" },
  },
};

const lookup: PrintJsonNameLookup = {
  mapsByGame,
  players,
  slotGames: { 1: "Pick Me Game", 10: "Pick Me Game" },
  sessionGame: "Pick Me Game",
};

const hintParts = [
  { text: "[Hint]: " },
  { text: "10", type: "player_id" },
  { text: "'s " },
  { text: "172000009", type: "item_id", player: 10, flags: 1 },
  { text: " is at " },
  { text: "4108321659", type: "location_id", player: 1 },
  { text: " in " },
  { text: "1", type: "player_id" },
  { text: "'s World. " },
  { text: "(priority)", type: "hint_status", hint_status: 30 },
];

describe("printJsonDataText", () => {
  it("joins text parts", () => {
    expect(
      printJsonDataText([{ text: "You can't afford the hint. " }, { text: "Need 1." }]),
    ).toBe("You can't afford the hint. Need 1.");
  });

  it("returns empty for non-arrays", () => {
    expect(printJsonDataText(null)).toBe("");
  });

  it("leaves PrintJSON ids in place when no lookup is provided", () => {
    expect(printJsonDataText(hintParts)).toBe(
      "[Hint]: 10's 172000009 is at 4108321659 in 1's World. (priority)",
    );
  });

  it("resolves hint item, location, and player ids when names are known", () => {
    expect(printJsonDataText(hintParts, lookup)).toBe(
      "[Hint]: Seeker's Moon Pearl is at Eastern Palace - Big Chest in Dandoku's World. (priority)",
    );
  });

  it("keeps ids when a name is unavailable", () => {
    expect(
      printJsonDataText(
        [
          { text: "99", type: "player_id" },
          { text: "'s " },
          { text: "1", type: "item_id", player: 99 },
          { text: " is at " },
          { text: "2", type: "location_id", player: 99 },
        ],
        lookup,
      ),
    ).toBe("99's 1 is at 2");
  });
});

describe("hintRequestFeedbackFromPacket", () => {
  it("reads CommandResult PrintJSON", () => {
    expect(
      hintRequestFeedbackFromPacket({
        cmd: "PrintJSON",
        type: "CommandResult",
        data: [{ text: "Nothing found for recognized item name \"E2E Locked Relic\"." }],
      }),
    ).toContain("Nothing found");
  });

  it("resolves Hint PrintJSON ids with the session lookup", () => {
    expect(
      hintRequestFeedbackFromPacket(
        {
          cmd: "PrintJSON",
          type: "Hint",
          data: hintParts,
        },
        lookup,
      ),
    ).toBe(
      "[Hint]: Seeker's Moon Pearl is at Eastern Palace - Big Chest in Dandoku's World. (priority)",
    );
  });

  it("reads InvalidPacket refusals for Say and CreateHints", () => {
    expect(
      hintRequestFeedbackFromPacket({
        cmd: "InvalidPacket",
        original_cmd: "CreateHints",
        text: "CreateHints: Can only create hints for own items or own locations.",
      }),
    ).toMatch(/CreateHints/);
  });

  it("ignores unrelated packets", () => {
    expect(hintRequestFeedbackFromPacket({ cmd: "RoomUpdate" })).toBeNull();
    expect(
      hintRequestFeedbackFromPacket({
        cmd: "PrintJSON",
        type: "Chat",
        data: [{ text: "hello" }],
      }),
    ).toBeNull();
  });
});
