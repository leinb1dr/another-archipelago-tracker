export type RoomInfoPanelSection =
  | "completedChecks"
  | "previousSessions"
  | "games"
  | "serverDetails";

/**
 * Section order for the room / add-slot panel.
 * The compact add-slot side menu puts Previous sessions first and omits Completed checks.
 */
export function roomInfoPanelSections(options: {
  compact: boolean;
  hasPreviousSessions: boolean;
}): RoomInfoPanelSection[] {
  const sections: RoomInfoPanelSection[] = [];
  if (options.compact) {
    if (options.hasPreviousSessions) {
      sections.push("previousSessions");
    }
    sections.push("games");
    return sections;
  }

  sections.push("completedChecks", "games");
  if (options.hasPreviousSessions) {
    sections.push("previousSessions");
  }
  sections.push("serverDetails");
  return sections;
}
