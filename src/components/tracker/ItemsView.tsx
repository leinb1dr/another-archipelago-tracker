import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CardHeader from "@mui/material/CardHeader";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useRef, useState } from "react";
import { sendArchipelagoPacket } from "../../connection/sendArchipelagoPacket";
import type { SlotSession } from "../../protocol/connectPackets";
import type { RoomInfo } from "../../protocol/roomInfo";
import {
  formatKnownCheckLabel,
  listSignedInGameItems,
  shouldOfferItemHintRequest,
  type GameItemRow,
} from "../../tracker/gameItems";
import { hintCostPoints, planHintRequest } from "../../tracker/hintRequest";
import type { TrackerRuntimeState } from "../../tracker/packetHandlers";
import { hintRequestFeedbackFromPacket, type PrintJsonNameLookup } from "../../tracker/printJsonText";
import { playerAlias } from "../../tracker/resolveNames";

export type ItemsViewProps = {
  room: RoomInfo;
  socket: WebSocket;
  slotSession: SlotSession;
  tracker: TrackerRuntimeState;
};

export function ItemsView({ room, socket, slotSession, tracker }: ItemsViewProps) {
  const maps = tracker.mapsByGame[slotSession.game];
  const [query, setQuery] = useState("");
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ severity: "success" | "error" | "info"; text: string } | null>(
    null,
  );
  const nameLookupRef = useRef<PrintJsonNameLookup>({
    mapsByGame: tracker.mapsByGame,
    players: tracker.players,
    slotGames: tracker.slotGames,
    sessionGame: slotSession.game,
  });
  nameLookupRef.current = {
    mapsByGame: tracker.mapsByGame,
    players: tracker.players,
    slotGames: tracker.slotGames,
    sessionGame: slotSession.game,
  };

  const locationCount =
    tracker.location.checkedLocationIds.length + tracker.location.missingLocationIds.length;
  const cost = hintCostPoints(room.hint_cost, locationCount);

  const rows = useMemo(
    () =>
      listSignedInGameItems({
        maps,
        mySlot: tracker.slot,
        hints: tracker.hints,
        scoutedLocations: tracker.scoutedLocations,
        receivedItems: tracker.receivedItems,
        checkedLocationIds: tracker.location.checkedLocationIds,
      }),
    [
      maps,
      tracker.slot,
      tracker.hints,
      tracker.scoutedLocations,
      tracker.receivedItems,
      tracker.location.checkedLocationIds,
    ],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => {
      if (row.name.toLowerCase().includes(q)) return true;
      return row.knownChecks.some((check) =>
        formatKnownCheckLabel({
          check,
          mapsByGame: tracker.mapsByGame,
          slotGames: tracker.slotGames,
          sessionGame: slotSession.game,
        })
          .toLowerCase()
          .includes(q),
      );
    });
  }, [rows, query, tracker.mapsByGame, tracker.slotGames, slotSession.game]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const raw = typeof ev.data === "string" ? ev.data : "";
      let data: unknown;
      try {
        data = JSON.parse(raw) as unknown;
      } catch {
        return;
      }
      if (!Array.isArray(data)) return;
      for (const p of data) {
        const text = hintRequestFeedbackFromPacket(p, nameLookupRef.current);
        if (!text) continue;
        const refused =
          p !== null &&
          typeof p === "object" &&
          "cmd" in p &&
          (p as { cmd?: string }).cmd === "InvalidPacket";
        const lower = text.toLowerCase();
        const looksRefused =
          refused ||
          lower.includes("can't afford") ||
          lower.includes("cannot afford") ||
          lower.includes("nothing found") ||
          lower.includes("non-hintable") ||
          lower.includes("refused");
        setFeedback({ severity: looksRefused ? "error" : "info", text });
        setBusyItemId(null);
      }
    };
    socket.addEventListener("message", onMsg);
    return () => socket.removeEventListener("message", onMsg);
  }, [socket]);

  useEffect(() => {
    if (busyItemId === null) return;
    const row = rows.find((r) => r.itemId === busyItemId);
    if (row && row.knownChecks.length > 0) {
      setBusyItemId(null);
    }
  }, [busyItemId, rows]);

  const requestHint = (row: GameItemRow) => {
    setFeedback(null);
    setBusyItemId(row.itemId);
    const plan = planHintRequest({ itemName: row.name, knownChecks: row.knownChecks });
    if (plan.kind === "createHints") {
      for (const packet of plan.packets) {
        sendArchipelagoPacket(socket, packet);
      }
    } else {
      sendArchipelagoPacket(socket, plan.packet);
    }
    window.setTimeout(() => {
      setBusyItemId((cur) => (cur === row.itemId ? null : cur));
    }, 12_000);
  };

  if (!maps) {
    return (
      <Card component="section" aria-label="Items" variant="outlined">
        <CardHeader title="Items" slotProps={{ title: { component: "h2" } }} />
        <CardContent>
          <Typography color="text.secondary">Loading data package…</Typography>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card component="section" aria-label="Items" variant="outlined">
      <CardHeader title="Items" slotProps={{ title: { component: "h2" } }} />
      <CardContent>
        <Stack spacing={2}>
          <Stack spacing={0.5}>
            <Typography variant="subtitle2" color="text.secondary">
              Hint points
            </Typography>
            <Typography variant="body1">
              {tracker.location.hintPoints === null ? "—" : String(tracker.location.hintPoints)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              A hint costs {cost} point{cost === 1 ? "" : "s"}
              {cost === 0 ? " (hints are free on this room)" : ""}. Click an item to request a hint.
              Checks appear only when a hint, scout, or received item has revealed them.
            </Typography>
          </Stack>
          {feedback ? (
            <Alert
              severity={feedback.severity}
              onClose={() => setFeedback(null)}
              role="status"
            >
              {feedback.text}
            </Alert>
          ) : null}
          <TextField
            label="Filter items"
            size="small"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {filtered.length === 0 ? (
            <Typography color="text.secondary">No items match the current filter.</Typography>
          ) : (
            <Table size="small" aria-label="Signed-in game items">
              <TableHead>
                <TableRow>
                  <TableCell>Item</TableCell>
                  <TableCell>Known checks</TableCell>
                  <TableCell align="right">Hint</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((row) => {
                  const offerHint = shouldOfferItemHintRequest(row.knownChecks);
                  return (
                    <TableRow
                      key={row.itemId}
                      hover={offerHint}
                      onClick={offerHint ? () => requestHint(row) : undefined}
                      sx={{ cursor: offerHint ? "pointer" : "default" }}
                    >
                      <TableCell>
                        <Typography variant="body2">{row.name}</Typography>
                      </TableCell>
                      <TableCell>
                        {row.knownChecks.length === 0 ? (
                          <Typography variant="body2" color="text.secondary">
                            Unknown
                          </Typography>
                        ) : (
                          <Stack spacing={0.5}>
                            {row.knownChecks.map((check) => (
                              <Stack
                                key={`${check.findingPlayer}:${check.locationId}`}
                                direction="row"
                                spacing={0.5}
                                sx={{ alignItems: "center", flexWrap: "wrap" }}
                              >
                                <Typography variant="body2">
                                  {formatKnownCheckLabel({
                                    check,
                                    mapsByGame: tracker.mapsByGame,
                                    slotGames: tracker.slotGames,
                                    sessionGame: slotSession.game,
                                  })}
                                </Typography>
                                {check.findingPlayer !== tracker.slot ? (
                                  <Typography variant="caption" color="text.secondary">
                                    {playerAlias(tracker.players, check.findingPlayer)}
                                  </Typography>
                                ) : null}
                                {check.found ? (
                                  <Chip size="small" label="Found" color="success" variant="outlined" />
                                ) : (
                                  <Chip size="small" label="Open" variant="outlined" />
                                )}
                              </Stack>
                            ))}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {offerHint ? (
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={busyItemId !== null}
                            aria-label={`Request hint for ${row.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              requestHint(row);
                            }}
                          >
                            {busyItemId === row.itemId ? "Requesting…" : "Request hint"}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
