import { useEffect, useRef, useState } from "react";
import type { RoomInfo } from "../protocol/roomInfo";
import { buildArchipelagoWsUrl } from "./buildWsUrl";
import {
  confirmIntendedSocket,
  connectionCheckIntervalMs,
  connectionProbeTimeoutMs,
  isSocketIdle,
  roomLivenessProbePacket,
  slotLivenessProbePacket,
} from "./connectionCheck";
import { connectAndAwaitRoomInfo, type RoomSocketSession } from "./connectArchipelago";
import {
  connectSlotSession,
  type MultiSlotConnectionResult,
  type MultiSlotCredentials,
} from "./multiSlotSessions";

export type RecoverableSlotSession = {
  key: string;
  socket: WebSocket;
  credentials: MultiSlotCredentials;
};

export function useIntendedConnectionRecovery(options: {
  intended: boolean;
  intendedRef: { current: boolean };
  host: string;
  port: string;
  room: RoomInfo | null;
  roomSocket: WebSocket | null;
  slotSessions: RecoverableSlotSession[];
  slotSessionsRef: { current: RecoverableSlotSession[] };
  onRoomRestored: (session: RoomSocketSession) => void;
  onSlotRestored: (key: string, result: MultiSlotConnectionResult) => void;
}): { reconnecting: boolean } {
  const [reconnecting, setReconnecting] = useState(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const generationRef = useRef(0);
  const recoveringRef = useRef(false);
  const lastActivityRef = useRef(new WeakMap<WebSocket, number>());

  useEffect(() => {
    if (!options.intended) {
      generationRef.current += 1;
      recoveringRef.current = false;
      setReconnecting(false);
    }
  }, [options.intended]);

  useEffect(() => {
    const sockets = [
      options.roomSocket,
      ...options.slotSessions.map((entry) => entry.socket),
    ].filter((socket): socket is WebSocket => socket != null);

    const mark = (socket: WebSocket) => {
      lastActivityRef.current.set(socket, Date.now());
    };

    const cleanups = sockets.map((socket) => {
      if (!lastActivityRef.current.has(socket)) mark(socket);
      const onMessage = () => mark(socket);
      socket.addEventListener("message", onMessage);
      return () => socket.removeEventListener("message", onMessage);
    });

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [options.roomSocket, options.slotSessions]);

  useEffect(() => {
    if (!options.intended || !options.room) return;

    const intervalMs = connectionCheckIntervalMs();
    const timeoutMs = connectionProbeTimeoutMs();

    const recover = async () => {
      const current = optionsRef.current;
      if (!current.intendedRef.current || !current.room || recoveringRef.current) return;
      recoveringRef.current = true;
      const generation = generationRef.current;
      const stillIntended = () =>
        optionsRef.current.intendedRef.current && generationRef.current === generation;

      try {
        const now = Date.now();
        const roomIdle = isSocketIdle(
          current.roomSocket ? lastActivityRef.current.get(current.roomSocket) : undefined,
          now,
          intervalMs,
        );
        const roomResult = await confirmIntendedSocket({
          intended: stillIntended(),
          socket: current.roomSocket,
          idle: roomIdle,
          probePacket: roomLivenessProbePacket(current.room.games),
          timeoutMs,
        });
        if (!stillIntended()) return;

        let roomVersion = current.room.version;
        if (roomResult === "recover") {
          setReconnecting(true);
          current.roomSocket?.close();
          try {
            const restored = await connectAndAwaitRoomInfo(
              buildArchipelagoWsUrl(current.host, current.port),
            );
            if (!stillIntended()) {
              restored.socket.close();
              return;
            }
            roomVersion = restored.room.version;
            lastActivityRef.current.set(restored.socket, Date.now());
            optionsRef.current.onRoomRestored(restored);
          } catch {
            /* Keep the intended session; the next interval retries. */
          }
        }

        const latest = optionsRef.current;
        for (const entry of latest.slotSessionsRef.current) {
          if (!stillIntended()) return;
          const idle = isSocketIdle(
            lastActivityRef.current.get(entry.socket),
            Date.now(),
            intervalMs,
          );
          const slotResult = await confirmIntendedSocket({
            intended: stillIntended(),
            socket: entry.socket,
            idle,
            probePacket: slotLivenessProbePacket(),
            timeoutMs,
          });
          if (!stillIntended()) return;
          if (slotResult !== "recover") continue;

          setReconnecting(true);
          entry.socket.close();
          try {
            const restored = await connectSlotSession(
              latest.host,
              latest.port,
              roomVersion,
              entry.credentials,
            );
            if (!stillIntended()) {
              restored.socket.close();
              return;
            }
            const stillWanted = optionsRef.current.slotSessionsRef.current.some(
              (slot) => slot.key === entry.key,
            );
            if (!stillWanted) {
              restored.socket.close();
              continue;
            }
            lastActivityRef.current.set(restored.socket, Date.now());
            optionsRef.current.onSlotRestored(entry.key, restored);
          } catch {
            /* Keep retrying on the next interval while the slot is still intended. */
          }
        }
      } finally {
        recoveringRef.current = false;
        if (generationRef.current === generation) setReconnecting(false);
      }
    };

    const onClose = () => {
      void recover();
    };

    options.roomSocket?.addEventListener("close", onClose);
    for (const entry of options.slotSessions) {
      entry.socket.addEventListener("close", onClose);
    }

    const timer = window.setInterval(() => {
      void recover();
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
      options.roomSocket?.removeEventListener("close", onClose);
      for (const entry of options.slotSessions) {
        entry.socket.removeEventListener("close", onClose);
      }
    };
  }, [
    options.intended,
    options.host,
    options.port,
    options.room,
    options.roomSocket,
    options.slotSessions,
  ]);

  return { reconnecting };
}
