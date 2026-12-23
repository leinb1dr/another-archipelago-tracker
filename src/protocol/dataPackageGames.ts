/**
 * Game lists for `GetDataPackage`. Archipelago 0.6.8+ returns only the games
 * named in `games`; a missing or empty list yields `"games": {}`.
 * The `games` field itself is always sent, including `games: []`.
 */

export function uniqueDataPackageGames(games: readonly string[]): string[] {
  return Array.from(new Set(games.map((game) => game.trim()).filter(Boolean)));
}

/**
 * Games to request for a slot tracker session.
 *
 * If `RoomInfo.games` is empty, fall back to the signed-in slot's game name.
 * If both are empty, the caller still sends `GetDataPackage` with `games: []`.
 */
export function slotDataPackageGames(
  roomGames: readonly string[] | undefined,
  sessionGame: string,
): string[] {
  const fromRoom = uniqueDataPackageGames(roomGames ?? []);
  if (fromRoom.length > 0) return fromRoom;
  return uniqueDataPackageGames([sessionGame]);
}
