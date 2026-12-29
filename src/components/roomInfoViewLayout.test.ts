import { describe, expect, it } from "vitest";
import { roomInfoPanelSections } from "./roomInfoViewLayout";

describe("roomInfoPanelSections", () => {
  it("puts Previous sessions above Games on the add-slot menu", () => {
    expect(
      roomInfoPanelSections({ compact: true, hasPreviousSessions: true }),
    ).toEqual(["previousSessions", "games"]);
  });

  it("shows only Games on the add-slot menu when there are no previous sessions", () => {
    expect(
      roomInfoPanelSections({ compact: true, hasPreviousSessions: false }),
    ).toEqual(["games"]);
  });

  it("puts Previous sessions above Games on the Choose a game panel", () => {
    expect(
      roomInfoPanelSections({ compact: false, hasPreviousSessions: true }),
    ).toEqual(["previousSessions", "games", "serverDetails"]);
  });

  it("starts with Games on the Choose a game panel when there are no previous sessions", () => {
    expect(
      roomInfoPanelSections({ compact: false, hasPreviousSessions: false }),
    ).toEqual(["games", "serverDetails"]);
  });
});
