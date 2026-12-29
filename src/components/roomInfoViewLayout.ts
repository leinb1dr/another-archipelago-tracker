export type RoomInfoPanelSection = "previousSessions" | "games" | "serverDetails";

/**
 * Section order for the room / add-slot panel.
 * Previous sessions come first, then Games. The full Choose a game panel also shows server details.
 */
export function roomInfoPanelSections(options: {
  compact: boolean;
  hasPreviousSessions: boolean;
}): RoomInfoPanelSection[] {
  const sections: RoomInfoPanelSection[] = [];
  if (options.hasPreviousSessions) {
    sections.push("previousSessions");
  }
  sections.push("games");
  if (!options.compact) {
    sections.push("serverDetails");
  }
  return sections;
}
