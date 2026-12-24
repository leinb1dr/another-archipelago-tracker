import { describe, expect, it } from "vitest";
import { hintRequestFeedbackFromPacket, printJsonDataText } from "./printJsonText";

describe("printJsonDataText", () => {
  it("joins text parts", () => {
    expect(
      printJsonDataText([{ text: "You can't afford the hint. " }, { text: "Need 1." }]),
    ).toBe("You can't afford the hint. Need 1.");
  });

  it("returns empty for non-arrays", () => {
    expect(printJsonDataText(null)).toBe("");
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
