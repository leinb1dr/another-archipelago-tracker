import { describe, expect, it } from "vitest";
import { slotDataPackageGames, uniqueDataPackageGames } from "./dataPackageGames";

describe("uniqueDataPackageGames", () => {
  it("trims, drops blanks, and deduplicates", () => {
    expect(uniqueDataPackageGames([" Pokemon Red and Blue ", "", "Pokemon Red and Blue", "TUNIC"])).toEqual([
      "Pokemon Red and Blue",
      "TUNIC",
    ]);
  });

  it("returns an empty list when every name is blank", () => {
    expect(uniqueDataPackageGames(["", "  "])).toEqual([]);
  });
});

describe("slotDataPackageGames", () => {
  it("uses unique RoomInfo games when present", () => {
    expect(slotDataPackageGames(["TUNIC", "Pokemon Red and Blue"], "Pokemon Red and Blue")).toEqual([
      "TUNIC",
      "Pokemon Red and Blue",
    ]);
  });

  it("falls back to the slot game when RoomInfo games is empty", () => {
    expect(slotDataPackageGames([], "Pokemon Red and Blue")).toEqual(["Pokemon Red and Blue"]);
  });

  it("returns an empty list when room games and the slot game are both blank", () => {
    expect(slotDataPackageGames(["  "], "  ")).toEqual([]);
  });
});
