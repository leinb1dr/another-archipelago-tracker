import { describe, expect, it } from "vitest";
import {
  buildCreateHintsPacket,
  buildGetDataPackagePacket,
  buildSayPacket,
  buildUpdateHintPacket,
  HINT_STATUS,
  hintItemSayText,
} from "./serverPackets";

describe("buildGetDataPackagePacket", () => {
  it("always includes the games list", () => {
    expect(buildGetDataPackagePacket(["Pokemon Red and Blue", "TUNIC"])).toEqual({
      cmd: "GetDataPackage",
      games: ["Pokemon Red and Blue", "TUNIC"],
    });
  });

  it("still includes games when the list is empty so the field is never omitted", () => {
    expect(buildGetDataPackagePacket([])).toEqual({
      cmd: "GetDataPackage",
      games: [],
    });
    expect(JSON.parse(JSON.stringify(buildGetDataPackagePacket([])))).toEqual({
      cmd: "GetDataPackage",
      games: [],
    });
  });
});

describe("buildUpdateHintPacket", () => {
  it("matches Archipelago UpdateHint wire shape", () => {
    expect(
      buildUpdateHintPacket({
        player: 2,
        location: 100,
        status: HINT_STATUS.HINT_PRIORITY,
      }),
    ).toEqual({
      cmd: "UpdateHint",
      player: 2,
      location: 100,
      status: HINT_STATUS.HINT_PRIORITY,
    });
  });
});

describe("buildCreateHintsPacket", () => {
  it("matches Archipelago CreateHints wire shape", () => {
    expect(buildCreateHintsPacket({ locations: [102], player: 1 })).toEqual({
      cmd: "CreateHints",
      locations: [102],
      player: 1,
    });
  });
});

describe("buildSayPacket and hintItemSayText", () => {
  it("sends the documented !hint command", () => {
    expect(hintItemSayText("E2E Mystery Relic")).toBe("!hint E2E Mystery Relic");
    expect(buildSayPacket("!hint E2E Mystery Relic")).toEqual({
      cmd: "Say",
      text: "!hint E2E Mystery Relic",
    });
  });
});
