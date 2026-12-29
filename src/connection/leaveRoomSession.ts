import {
  removeSlotConnectionColor,
  slotConnectionColorKey,
} from "./slotConnectionColorsStorage";

export type LeaveRoomSocket = {
  close: () => void;
};

export type LeaveRoomSlotSession = {
  socket: LeaveRoomSocket;
  session: {
    connected: {
      team: number;
      slot: number;
    };
  };
};

export type LeaveRoomSessionArgs = {
  roomSocket: LeaveRoomSocket | null;
  slotSessions: LeaveRoomSlotSession[];
  host: string;
  port: string;
  seedName: string | null;
};

/**
 * Close the room WebSocket and every signed-in slot socket, and drop this
 * room's slot colors so a later session can be assigned fresh accents.
 */
export function leaveRoomSession(args: LeaveRoomSessionArgs): void {
  for (const entry of args.slotSessions) {
    if (args.seedName) {
      removeSlotConnectionColor(
        slotConnectionColorKey(
          args.host,
          args.port,
          args.seedName,
          entry.session.connected.team,
          entry.session.connected.slot,
        ),
      );
    }
    entry.socket.close();
  }
  args.roomSocket?.close();
}
