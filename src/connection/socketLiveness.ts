/** WebSocket `readyState` value for an open socket. */
export const WEBSOCKET_OPEN = 1;

export type LivenessSocket = {
  readyState: number;
  send: (data: string) => void;
  addEventListener: (
    type: "message" | "close",
    listener: (ev: Event) => void,
  ) => void;
  removeEventListener: (
    type: "message" | "close",
    listener: (ev: Event) => void,
  ) => void;
};

/**
 * Transport-level liveness: the browser WebSocket API exposes `readyState`.
 * Idle silence is not a dead connection; only a non-OPEN socket is dead here.
 */
export function isWebSocketOpen(socket: { readyState: number } | null | undefined): boolean {
  return socket != null && socket.readyState === WEBSOCKET_OPEN;
}

/**
 * Send one Archipelago JSON command array and wait for any inbound frame.
 * A reply proves the socket is not a zombie. Silence after the probe times out.
 * This does not treat idle quiet as death by itself — the caller decides when to probe.
 */
export function probeWebSocketLiveness(
  socket: LivenessSocket,
  packet: unknown,
  timeoutMs: number,
): Promise<boolean> {
  if (!isWebSocketOpen(socket)) return Promise.resolve(false);

  return new Promise((resolve) => {
    let settled = false;

    const finish = (alive: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      resolve(alive);
    };

    const onMessage = () => {
      finish(true);
    };
    const onClose = () => {
      finish(false);
    };

    const timer = setTimeout(() => {
      finish(false);
    }, timeoutMs);

    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);

    try {
      socket.send(JSON.stringify([packet]));
    } catch {
      finish(false);
    }
  });
}
