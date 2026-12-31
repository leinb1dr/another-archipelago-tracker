import {
  buildGetDataPackagePacket,
  buildGetPacket,
} from "../protocol/serverPackets";
import {
  isWebSocketOpen,
  probeWebSocketLiveness,
  type LivenessSocket,
} from "./socketLiveness";

/** How often intended room and slot sockets are confirmed. */
export const CONNECTION_CHECK_INTERVAL_MS = 60_000;

/** How long to wait for a liveness probe reply before treating the socket as a zombie. */
export const CONNECTION_PROBE_TIMEOUT_MS = 5_000;

function readPositiveMs(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

export function connectionCheckIntervalMs(
  env: { VITE_CONNECTION_CHECK_INTERVAL_MS?: string } = import.meta.env,
): number {
  return readPositiveMs(env.VITE_CONNECTION_CHECK_INTERVAL_MS, CONNECTION_CHECK_INTERVAL_MS);
}

export function connectionProbeTimeoutMs(
  env: { VITE_CONNECTION_PROBE_TIMEOUT_MS?: string } = import.meta.env,
): number {
  return readPositiveMs(env.VITE_CONNECTION_PROBE_TIMEOUT_MS, CONNECTION_PROBE_TIMEOUT_MS);
}

/**
 * Room sockets stay unsigned-in after RoomInfo. `GetDataPackage` is allowed
 * without Connect and is not a gameplay packet.
 */
export function roomLivenessProbePacket(games: string[]) {
  return buildGetDataPackagePacket(games);
}

/**
 * Signed-in slot sockets may send `Get`. `_read_race_mode` is a read-only
 * server key and does not check locations, send items, or chat.
 */
export function slotLivenessProbePacket() {
  return buildGetPacket(["_read_race_mode"]);
}

export type SocketConfirmResult = "skip" | "alive" | "recover";

/**
 * Confirm one socket that is supposed to stay connected.
 * Closed / non-OPEN sockets recover immediately. Quiet OPEN sockets are probed;
 * idle silence alone does not recover.
 */
export async function confirmIntendedSocket(options: {
  intended: boolean;
  socket: LivenessSocket | null;
  idle: boolean;
  probePacket: unknown;
  timeoutMs: number;
}): Promise<SocketConfirmResult> {
  if (!options.intended) return "skip";
  if (!isWebSocketOpen(options.socket)) return "recover";
  if (!options.idle) return "alive";
  const alive = await probeWebSocketLiveness(
    options.socket as LivenessSocket,
    options.probePacket,
    options.timeoutMs,
  );
  return alive ? "alive" : "recover";
}

/** True when a socket has had no inbound traffic for at least `idleMs`. */
export function isSocketIdle(
  lastActivityAt: number | undefined,
  now: number,
  idleMs: number,
): boolean {
  if (lastActivityAt == null) return true;
  return now - lastActivityAt >= idleMs;
}
