import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { useState } from "react";
import type { SlotSession } from "../protocol/connectPackets";
import type { RoomInfo } from "../protocol/roomInfo";
import { useNotifyNewCheckedLocations } from "../tracker/useNotifyNewCheckedLocations";
import { useTrackerSession } from "../tracker/useTrackerSession";
import { ChecksView } from "./tracker/ChecksView";
import { HintsView } from "./tracker/HintsView";
import { ItemsView } from "./tracker/ItemsView";
import { OverallStatusView } from "./tracker/OverallStatusView";

export type TrackerShellProps = {
  room: RoomInfo;
  socket: WebSocket;
  slotSession: SlotSession;
  reconnecting?: boolean;
  onNotify?: (message: string) => void;
  registeredGames?: string[];
  /** Accent for this tracker tab (persisted per connection). */
  connectionColor?: string;
  /** team:slot → hex for UI rows that reference other registered slots */
  connectionColorsByTeamSlot?: ReadonlyMap<string, string>;
};

export function TrackerShell({
  room,
  socket,
  slotSession,
  reconnecting = false,
  onNotify,
  registeredGames = [],
  connectionColor,
  connectionColorsByTeamSlot,
}: TrackerShellProps) {
  const { tracker, protocolError } = useTrackerSession({ socket, slotSession, room });
  const [tab, setTab] = useState(0);

  useNotifyNewCheckedLocations(tracker, slotSession, onNotify);

  return (
    <Box
      sx={{
        position: "relative",
        opacity: reconnecting ? 0.65 : 1,
        borderLeft: connectionColor ? 4 : 0,
        borderColor: connectionColor ?? "transparent",
        pl: connectionColor ? 1.5 : 0,
        ml: connectionColor ? -0.5 : 0,
      }}
    >
      {reconnecting ? (
        <LinearProgress
          sx={{
            position: "absolute",
            top: -8,
            left: 0,
            right: 0,
            borderRadius: 1,
            zIndex: 2,
          }}
        />
      ) : null}
      {protocolError ? (
        <Box sx={{ mb: 2, color: "error.main" }} role="alert">
          {protocolError}
        </Box>
      ) : null}
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label="Status" />
        <Tab label="Checks" />
        <Tab label="Items" />
        <Tab label="Hints" />
      </Tabs>
      {!tracker ? (
        <LinearProgress />
      ) : (
        <>
          {tab === 0 ? <OverallStatusView room={room} slotSession={slotSession} tracker={tracker} /> : null}
          {tab === 1 ? (
            <ChecksView
              socket={socket}
              slotSession={slotSession}
              tracker={tracker}
              registeredGames={registeredGames}
              connectionColorsByTeamSlot={connectionColorsByTeamSlot}
            />
          ) : null}
          {tab === 2 ? (
            <ItemsView room={room} socket={socket} slotSession={slotSession} tracker={tracker} />
          ) : null}
          {tab === 3 ? (
            <HintsView
              socket={socket}
              slotSession={slotSession}
              tracker={tracker}
              registeredGames={registeredGames}
              connectionColorsByTeamSlot={connectionColorsByTeamSlot}
            />
          ) : null}
        </>
      )}
    </Box>
  );
}
