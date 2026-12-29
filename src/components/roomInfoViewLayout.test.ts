import { describe, expect, it } from "vitest";
import { roomInfoPanelSections } from "./roomInfoViewLayout";

describe("roomInfoPanelSections", () => {
  it("puts Previous sessions above Games and omits Completed checks on the add-slot menu", () => {
    expect(
      roomInfoPanelSections({ compact: true, hasPreviousSessions: true }),
    ).toEqual(["previousSessions", "games"]);
  });

  it("omits Completed checks from the add-slot menu when there are no previous sessions", () => {
    expect(
      roomInfoPanelSections({ compact: true, hasPreviousSessions: false }),
    ).toEqual(["games"]);
  });

  it("keeps Completed checks, Games, then Previous sessions on the choose-a-game panel", () => {
    expect(
      roomInfoPanelSections({ compact: false, hasPreviousSessions: true }),
    ).toEqual(["completedChecks", "games", "previousSessions", "serverDetails"]);
  });

  it("keeps Completed checks on the choose-a-game panel when there are no previous sessions", () => {
    expect(
      roomInfoPanelSections({ compact: false, hasPreviousSessions: false }),
    ).toEqual(["completedChecks", "games", "serverDetails"]);
  });
});
