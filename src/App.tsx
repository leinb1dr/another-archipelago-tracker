import Alert from "@mui/material/Alert";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import { alpha, useTheme } from "@mui/material/styles";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildArchipelagoWsUrl,
  normalizeHost,
} from "./connection/buildWsUrl";
import {
  CONNECTION_FAILED_MESSAGE,
  connectAndAwaitRoomInfo,
} from "./connection/connectArchipelago";
import { leaveRoomSession } from "./connection/leaveRoomSession";
import {
  connectSlotSession,
  type MultiSlotCredentials,
} from "./connection/multiSlotSessions";
import { useInboundMessageLog } from "./connection/useInboundMessageLog";
import {
  loadRecentGameSignIns,
  removeRecentGameSignIn,
  upsertRecentGameSignIn,
  type RecentGameSignIn,
} from "./connection/recentGameSignInsStorage";
import {
  loadRecentConnections,
  removeRecentConnection,
  upsertRecentConnection,
  type RecentConnection,
} from "./connection/recentConnectionsStorage";
import { useRoomDataPackage } from "./connection/useRoomDataPackage";
import {
  assignSlotConnectionColor,
  buildConnectionColorsByTeamSlot,
  loadSlotConnectionColors,
  removeSlotConnectionColor,
  slotConnectionColorKey,
} from "./connection/slotConnectionColorsStorage";
import { ConnectionView } from "./components/ConnectionView";
import { MessageLogPanel } from "./components/MessageLogPanel";
import { OptionsMenu } from "./components/OptionsMenu";
import { RoomInfoView } from "./components/RoomInfoView";
import { SessionStatusDialog } from "./components/SessionStatusDialog";
import { TrackerShell } from "./components/TrackerShell";
import type { SlotSession } from "./protocol/connectPackets";
import type { RoomInfo } from "./protocol/roomInfo";
import { summarizeRoomDataPackage, type RoomProgressSummary } from "./tracker/roomProgressSummary";
import {
  loadCachedRoomProgressSummary,
  saveCachedRoomProgressSummary,
} from "./tracker/roomProgressSummaryStorage";

function validateHost(host: string): string {
  if (!normalizeHost(host)) return "Host is required.";
  return "";
}

function validatePort(port: string): string {
  const t = port.trim();
  if (!t) return "Port is required.";
  if (!/^\d+$/.test(t)) return "Port must be a number.";
  const n = Number(t);
  if (n < 1 || n > 65535) return "Port must be between 1 and 65535.";
  return "";
}

const DEFAULT_HOST = "archipelago.gg";

type SlotSessionEntry = {
  key: string;
  socket: WebSocket;
  session: SlotSession;
  slotNameUsed: string;
};

function App() {
  const theme = useTheme();
  const appBarContrast = theme.palette.primary.contrastText;
  const appBarOutline = alpha(appBarContrast, 0.5);
  const appBarOutlineStrong = alpha(appBarContrast, 0.85);
  const appBarLabel = alpha(appBarContrast, 0.85);
  const appBarLabelFocused = alpha(appBarContrast, 0.95);

  const [host, setHost] = useState(DEFAULT_HOST);
  const [port, setPort] = useState("");
  const [hostError, setHostError] = useState("");
  const [portError, setPortError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [roomSocket, setRoomSocket] = useState<WebSocket | null>(null);
  const [slotSessions, setSlotSessions] = useState<SlotSessionEntry[]>([]);
  const [activeSlotKey, setActiveSlotKey] = useState<string | null>(null);
  const [slotConnectBusy, setSlotConnectBusy] = useState(false);
  const [slotConnectError, setSlotConnectError] = useState<string | null>(null);
  const [showRoomInfo, setShowRoomInfo] = useState(false);
  const [sessionDialogOpen, setSessionDialogOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [recentConnections, setRecentConnections] = useState<RecentConnection[]>([]);
  const [connectionName, setConnectionName] = useState("");
  const [recentGameSignIns, setRecentGameSignIns] = useState<RecentGameSignIn[]>([]);
  const [sessionHandshakeRaw, setSessionHandshakeRaw] = useState<string | null>(null);
  const [connectionColors, setConnectionColors] = useState(loadSlotConnectionColors);
  const [cachedRoomProgressSummary, setCachedRoomProgressSummary] = useState<RoomProgressSummary | null>(null);

  const { entries: messageLogEntries, clear: clearMessageLog } = useInboundMessageLog(
    roomSocket,
    sessionHandshakeRaw,
  );
  const roomDataPackage = useRoomDataPackage(roomSocket, room);

  const activeSlotEntry = slotSessions.find((entry) => entry.key === activeSlotKey) ?? null;
  const visibleSlotKey = activeSlotEntry?.key ?? slotSessions[0]?.key ?? null;
  const registeredGames = Array.from(new Set(slotSessions.map((entry) => entry.session.game)));
  const connectedSlotSignIns = useMemo(() => {
    if (!room) return [];
    return slotSessions.map((entry) => {
      const sk = slotConnectionColorKey(
        host,
        port,
        room.seed_name,
        entry.session.connected.team,
        entry.session.connected.slot,
      );
      return {
        game: entry.session.game,
        slotName: entry.slotNameUsed,
        displayName: entry.session.displayName,
        color: connectionColors[sk],
      };
    });
  }, [room, slotSessions, host, port, connectionColors]);

  const connectionColorsByTeamSlot = useMemo(() => {
    if (!room) return new Map<string, string>();
    return buildConnectionColorsByTeamSlot(slotSessions, host, port, room.seed_name, connectionColors);
  }, [room, slotSessions, host, port, connectionColors]);

  useEffect(() => {
    setRecentConnections(loadRecentConnections());
    setRecentGameSignIns(loadRecentGameSignIns());
  }, []);

  useEffect(() => {
    if (!room) {
      setCachedRoomProgressSummary(null);
      return;
    }
    setCachedRoomProgressSummary(loadCachedRoomProgressSummary(host, port, room.seed_name)?.summary ?? null);
  }, [host, port, room?.seed_name]);

  useEffect(() => {
    if (!room || roomDataPackage.status !== "ready" || !roomDataPackage.data) return;
    const summary = summarizeRoomDataPackage(room.games, roomDataPackage.data);
    saveCachedRoomProgressSummary({
      host,
      port,
      seedName: room.seed_name,
      summary,
    });
    setCachedRoomProgressSummary(summary);
  }, [host, port, room, roomDataPackage.status, roomDataPackage.data]);

  useEffect(() => {
    return () => {
      roomSocket?.close();
      for (const entry of slotSessions) entry.socket.close();
    };
  }, [roomSocket, slotSessions]);

  const runConnect = useCallback(async (hostRaw: string, portRaw: string, friendlyName?: string) => {
    const he = validateHost(hostRaw);
    const pe = validatePort(portRaw);
    setHostError(he);
    setPortError(pe);
    if (he || pe) return;

    const nextHost = normalizeHost(hostRaw);
    const nextPort = portRaw.trim();
    setHost(nextHost);
    setPort(nextPort);

    setFormError(null);
    setConnecting(true);
    try {
      const url = buildArchipelagoWsUrl(nextHost, nextPort);
      const { room: nextRoom, socket, firstMessageRaw } = await connectAndAwaitRoomInfo(url);
      setActiveSlotKey(null);
      setShowRoomInfo(false);
      setSlotSessions((prev) => {
        if (room) {
          for (const entry of prev) {
            removeSlotConnectionColor(
              slotConnectionColorKey(
                host,
                port,
                room.seed_name,
                entry.session.connected.team,
                entry.session.connected.slot,
              ),
            );
          }
        }
        for (const entry of prev) entry.socket.close();
        return [];
      });
      setConnectionColors(loadSlotConnectionColors());
      roomSocket?.close();
      setRoom(nextRoom);
      setSessionHandshakeRaw(firstMessageRaw);
      setRoomSocket(socket);
      upsertRecentConnection(nextHost, nextPort, friendlyName);
      setRecentConnections(loadRecentConnections());
    } catch (e) {
      const msg = e instanceof Error ? e.message : CONNECTION_FAILED_MESSAGE;
      setFormError(msg);
    } finally {
      setConnecting(false);
    }
  }, [host, port, room, roomSocket]);

  const handleConnect = useCallback(() => {
    void runConnect(host, port, connectionName);
  }, [host, port, connectionName, runConnect]);

  const leaveCurrentRoom = useCallback(() => {
    leaveRoomSession({
      roomSocket,
      slotSessions,
      host,
      port,
      seedName: room?.seed_name ?? null,
    });
    setSessionDialogOpen(false);
    setShowRoomInfo(false);
    setSlotConnectBusy(false);
    setSlotConnectError(null);
    setActiveSlotKey(null);
    setSlotSessions([]);
    setRoom(null);
    setRoomSocket(null);
    setSessionHandshakeRaw(null);
    setConnectionColors(loadSlotConnectionColors());
    setSnackbarMessage(`Disconnected from ${host}:${port}.`);
  }, [roomSocket, slotSessions, host, port, room]);

  const performSlotLogout = useCallback(() => {
    if (!activeSlotEntry) return;
    setSessionDialogOpen(false);
    if (room) {
      removeSlotConnectionColor(
        slotConnectionColorKey(
          host,
          port,
          room.seed_name,
          activeSlotEntry.session.connected.team,
          activeSlotEntry.session.connected.slot,
        ),
      );
      setConnectionColors(loadSlotConnectionColors());
    }
    activeSlotEntry.socket.close();
    setSlotSessions((prev) => prev.filter((entry) => entry.key !== activeSlotEntry.key));
    setActiveSlotKey((prev) => {
      if (prev !== activeSlotEntry.key) return prev;
      const remaining = slotSessions.filter((entry) => entry.key !== activeSlotEntry.key);
      return remaining[0]?.key ?? null;
    });
    setSnackbarMessage(`Logged out ${activeSlotEntry.session.displayName}.`);
  }, [activeSlotEntry, slotSessions, room, host, port]);

  const logoutSavedSignIn = useCallback(
    (entry: RecentGameSignIn) => {
      const game = entry.game.trim();
      const slotName = entry.slotName.trim();
      const matched = slotSessions.find(
        (sessionEntry) =>
          sessionEntry.session.game.trim() === game &&
          sessionEntry.slotNameUsed.trim() === slotName,
      );
      if (!matched) return;
      if (room) {
        removeSlotConnectionColor(
          slotConnectionColorKey(
            host,
            port,
            room.seed_name,
            matched.session.connected.team,
            matched.session.connected.slot,
          ),
        );
        setConnectionColors(loadSlotConnectionColors());
      }
      matched.socket.close();
      setSlotSessions((prev) => prev.filter((sessionEntry) => sessionEntry.key !== matched.key));
      setActiveSlotKey((prev) => {
        if (prev !== matched.key) return prev;
        const remaining = slotSessions.filter((sessionEntry) => sessionEntry.key !== matched.key);
        return remaining[0]?.key ?? null;
      });
      setSnackbarMessage(`Logged out ${matched.session.displayName}.`);
    },
    [slotSessions, room, host, port],
  );

  const registerSlot = useCallback(
    async (credentials: MultiSlotCredentials) => {
      if (!room) throw new Error("Room info is unavailable.");
      setSlotConnectBusy(true);
      setSlotConnectError(null);
      try {
        const { socket, session } = await connectSlotSession(host, port, room.version, credentials);
        const key = `${session.connected.team}:${session.connected.slot}`;
        setSlotSessions((prev) => {
          const existing = prev.find((entry) => entry.key === key);
          if (existing) existing.socket.close();
          const next = prev.filter((entry) => entry.key !== key);
          return [...next, { key, socket, session, slotNameUsed: credentials.slotName }];
        });
        setActiveSlotKey(key);
        assignSlotConnectionColor(
          slotConnectionColorKey(host, port, room.seed_name, session.connected.team, session.connected.slot),
        );
        setConnectionColors(loadSlotConnectionColors());
        upsertRecentGameSignIn({
          host,
          port,
          game: session.game,
          slotName: credentials.slotName,
        });
        setRecentGameSignIns(loadRecentGameSignIns());
        setSnackbarMessage(`Connected as ${session.displayName}.`);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not complete sign-in.";
        setSlotConnectError(message);
        throw error;
      } finally {
        setSlotConnectBusy(false);
      }
    },
    [host, port, room],
  );

  return (
    <Box
      sx={{
        flexGrow: 1,
        minHeight: "100vh",
        bgcolor: "background.default",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <AppBar position="static" elevation={1}>
        <Toolbar sx={{ flexWrap: "wrap", gap: 1, py: 1 }}>
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ alignItems: "baseline", minWidth: 0, flexShrink: 1 }}
          >
            <Typography variant="h6" component="h1" sx={{ flexShrink: 0 }}>
              Archipelago Tracker
            </Typography>
            {roomSocket ? (
              <Typography
                component="span"
                variant="body2"
                color="inherit"
                sx={{
                  opacity: 0.85,
                  fontFamily: "monospace",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0,
                  maxWidth: { xs: 140, sm: 280, md: 360 },
                }}
                title={`${host}:${port}`}
              >
                {host}:{port}
              </Typography>
            ) : null}
          </Stack>
          <Box sx={{ flexGrow: 1, display: { xs: "none", sm: "block" } }} />
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{
              alignItems: "center",
              flexWrap: "wrap",
              justifyContent: { xs: "flex-start", sm: "flex-end" },
              flex: { xs: "1 1 100%", sm: "0 1 auto" },
              minWidth: 0,
              maxWidth: "100%",
            }}
          >
            {activeSlotEntry ? (
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{
                  alignItems: "center",
                  flexWrap: "wrap",
                  width: { xs: "100%", sm: "auto" },
                  maxWidth: "100%",
                  minWidth: 0,
                }}
              >
                <FormControl
                  size="small"
                  sx={{
                    minWidth: { xs: 120, sm: 200 },
                    maxWidth: { xs: 168, sm: 280 },
                    flexShrink: 1,
                    "& .MuiOutlinedInput-root": {
                      color: "inherit",
                    },
                    "& .MuiOutlinedInput-notchedOutline": {
                      borderColor: appBarOutline,
                    },
                    "&:hover .MuiOutlinedInput-notchedOutline": {
                      borderColor: appBarOutlineStrong,
                    },
                    "& .MuiSvgIcon-root": {
                      color: "inherit",
                    },
                  }}
                >
                  <InputLabel
                    id="active-slot-label"
                    sx={{
                      color: appBarLabel,
                      "&.Mui-focused": { color: appBarLabelFocused },
                    }}
                  >
                    Active slot
                  </InputLabel>
                <Select
                  labelId="active-slot-label"
                  id="active-slot-select"
                  label="Active slot"
                  value={visibleSlotKey ?? ""}
                  onChange={(e) => setActiveSlotKey(String(e.target.value))}
                  inputProps={{ "aria-label": "Active slot" }}
                  renderValue={(key) => {
                    const entry = slotSessions.find((s) => s.key === key);
                    if (!entry || !room) return "";
                    const col =
                      connectionColors[
                        slotConnectionColorKey(
                          host,
                          port,
                          room.seed_name,
                          entry.session.connected.team,
                          entry.session.connected.slot,
                        )
                      ];
                    return (
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
                        {col ? (
                          <Box
                            component="span"
                            sx={{
                              width: 10,
                              height: 10,
                              borderRadius: "50%",
                              bgcolor: col,
                              flexShrink: 0,
                            }}
                            aria-hidden
                          />
                        ) : null}
                        <Typography component="span" variant="body2" noWrap sx={{ minWidth: 0 }}>
                          {`${entry.session.displayName} · ${entry.session.game}`}
                        </Typography>
                      </Stack>
                    );
                  }}
                >
                  {slotSessions.map((entry) => {
                    const col = room
                      ? connectionColors[
                          slotConnectionColorKey(
                            host,
                            port,
                            room.seed_name,
                            entry.session.connected.team,
                            entry.session.connected.slot,
                          )
                        ]
                      : undefined;
                    return (
                      <MenuItem key={entry.key} value={entry.key}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
                          {col ? (
                            <Box
                              component="span"
                              sx={{
                                width: 10,
                                height: 10,
                                borderRadius: "50%",
                                bgcolor: col,
                                flexShrink: 0,
                              }}
                              aria-hidden
                            />
                          ) : null}
                          <Typography component="span" variant="body2" noWrap sx={{ minWidth: 0 }}>
                            {`${entry.session.displayName} · ${entry.session.game}`}
                          </Typography>
                        </Stack>
                      </MenuItem>
                    );
                  })}
                </Select>
              </FormControl>
              <Button
                color="inherit"
                size="small"
                variant={showRoomInfo ? "contained" : "outlined"}
                aria-pressed={showRoomInfo}
                aria-expanded={showRoomInfo}
                onClick={() => setShowRoomInfo((prev) => !prev)}
                sx={{
                  borderColor: appBarOutline,
                  flexShrink: 0,
                  ...(showRoomInfo
                    ? {
                        bgcolor: "background.paper",
                        color: "text.primary",
                        borderColor: "transparent",
                        "&:hover": {
                          bgcolor: "action.hover",
                          borderColor: "transparent",
                        },
                      }
                    : {}),
                }}
              >
                Add slot
              </Button>
              <Button
                color="inherit"
                size="small"
                variant="text"
                onClick={() => setSessionDialogOpen(true)}
                sx={{
                  flexShrink: 0,
                  color: "inherit",
                  opacity: 0.95,
                  textDecoration: "underline",
                  textUnderlineOffset: 2,
                }}
              >
                Log out
              </Button>
              </Stack>
            ) : null}
            {roomSocket ? (
              <Button
                color="inherit"
                size="small"
                variant="outlined"
                onClick={leaveCurrentRoom}
                sx={{
                  borderColor: appBarOutline,
                  flexShrink: 0,
                }}
              >
                Disconnect
              </Button>
            ) : null}
            <OptionsMenu />
          </Stack>
        </Toolbar>
      </AppBar>
      <Box
        sx={{
          display: "flex",
          flex: 1,
          minHeight: 0,
          flexDirection: { xs: "column", md: "row" },
        }}
      >
        {room && roomSocket ? (
          <MessageLogPanel entries={messageLogEntries} onClear={clearMessageLog} />
        ) : null}
        <Box sx={{ display: "flex", flex: 1, minWidth: 0 }}>
          <Container
            maxWidth="md"
            sx={{
              py: 4,
              flex: 1,
              minWidth: 0,
            }}
          >
            {room && roomSocket ? (
              slotSessions.length > 0 ? (
                <>
                  {slotSessions.map((entry) => (
                    <Box key={entry.key} sx={{ display: entry.key === visibleSlotKey ? "block" : "none" }}>
                      <TrackerShell
                        room={room}
                        socket={entry.socket}
                        slotSession={entry.session}
                        onNotify={setSnackbarMessage}
                        registeredGames={registeredGames}
                        connectionColor={
                          connectionColors[
                            slotConnectionColorKey(
                              host,
                              port,
                              room.seed_name,
                              entry.session.connected.team,
                              entry.session.connected.slot,
                            )
                          ]
                        }
                        connectionColorsByTeamSlot={connectionColorsByTeamSlot}
                      />
                    </Box>
                  ))}
                </>
              ) : (
                <RoomInfoView
                  room={room}
                  serverHost={host}
                  serverPort={port}
                  recentGameSignIns={recentGameSignIns}
                  roomDataPackage={roomDataPackage}
                  cachedRoomProgressSummary={cachedRoomProgressSummary}
                  connectedSlotSignIns={connectedSlotSignIns}
                  slotConnectBusy={slotConnectBusy}
                  slotConnectError={slotConnectError}
                  onDeleteGameSignIn={(entry) => {
                    removeRecentGameSignIn(entry);
                    setRecentGameSignIns(loadRecentGameSignIns());
                  }}
                  onSlotConnected={registerSlot}
                  onSlotLogout={logoutSavedSignIn}
                />
              )
            ) : (
              <ConnectionView
                host={host}
                port={port}
                connectionName={connectionName}
                hostError={hostError}
                portError={portError}
                connecting={connecting}
                formError={formError}
                recentConnections={recentConnections}
                onHostChange={(v) => {
                  setHost(v);
                  if (hostError) setHostError("");
                  if (formError) setFormError(null);
                }}
                onPortChange={(v) => {
                  setPort(v);
                  if (portError) setPortError("");
                  if (formError) setFormError(null);
                }}
                onConnectionNameChange={(v) => {
                  setConnectionName(v);
                  if (formError) setFormError(null);
                }}
                onSubmit={handleConnect}
                onConnectRecent={(rec) => {
                  setHost(rec.host);
                  setPort(rec.port);
                  setConnectionName(rec.name ?? "");
                  void runConnect(rec.host, rec.port, rec.name);
                }}
                onDeleteRecent={(rec) => {
                  removeRecentConnection(rec.host, rec.port);
                  setRecentConnections(loadRecentConnections());
                }}
              />
            )}
          </Container>
          {room && roomSocket && slotSessions.length > 0 ? (
            <Box
              sx={{
                width: showRoomInfo ? { xs: "100%", md: 360 } : 0,
                borderLeft: showRoomInfo ? 1 : 0,
                borderColor: "divider",
                bgcolor: "background.paper",
                overflow: "hidden",
                transition: "width 200ms ease",
                p: showRoomInfo ? 2 : 0,
              }}
            >
              {showRoomInfo ? (
                <RoomInfoView
                  room={room}
                  compact
                  serverHost={host}
                  serverPort={port}
                  recentGameSignIns={recentGameSignIns}
                  roomDataPackage={roomDataPackage}
                  cachedRoomProgressSummary={cachedRoomProgressSummary}
                  connectedSlotSignIns={connectedSlotSignIns}
                  slotConnectBusy={slotConnectBusy}
                  slotConnectError={slotConnectError}
                  onDeleteGameSignIn={(entry) => {
                    removeRecentGameSignIn(entry);
                    setRecentGameSignIns(loadRecentGameSignIns());
                  }}
                  onSlotConnected={registerSlot}
                  onSlotLogout={logoutSavedSignIn}
                />
              ) : null}
            </Box>
          ) : null}
        </Box>
      </Box>

      <Snackbar
        key={snackbarMessage ?? "closed"}
        open={Boolean(snackbarMessage)}
        autoHideDuration={8000}
        onClose={() => setSnackbarMessage(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setSnackbarMessage(null)}
          severity="success"
          variant="filled"
          sx={{ width: "100%" }}
        >
          {snackbarMessage}
        </Alert>
      </Snackbar>

      {activeSlotEntry ? (
        <SessionStatusDialog
          open={sessionDialogOpen}
          room={room}
          slotSession={activeSlotEntry.session}
          onClose={() => setSessionDialogOpen(false)}
          onLogout={performSlotLogout}
        />
      ) : null}
    </Box>
  );
}

export default App;
