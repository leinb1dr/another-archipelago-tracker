/**
 * HTTP + WebSocket server for e2e: GET /health; first frame RoomInfo; Connect → Connected;
 * GetDataPackage → DataPackage; Get → Retrieved (hints + location groups);
 * Say `!hint` / CreateHints → hint updates or CommandResult refusal.
 */
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.ROOMINFO_WS_PORT ?? 53087);

const GAME_A = "Pick Me Game";
const GAME_B = "Second Quest";

const roomInfoPacket = [
  {
    cmd: "RoomInfo",
    password: false,
    games: [GAME_A, GAME_B],
    tags: ["E2E"],
    version: { major: 0, minor: 6, build: 7, class: "Version" },
    generator_version: { major: 0, minor: 6, build: 7, class: "Version" },
    permissions: { release: 6, remaining: 2, collect: 6 },
    hint_cost: 10,
    location_check_points: 1,
    seed_name: "integration-ws-seed",
    time: 1775913966.8457608,
  },
];

/** @type {Set<import("ws").WebSocket>} */
const clients = new Set();
/** Sockets that stay open but ignore inbound packets (zombie simulation). */
const zombies = new Set();

const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");
    return;
  }
  if (req.url === "/drop") {
    for (const client of clients) {
      try {
        client.terminate();
      } catch {
        /* ignore */
      }
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("dropped");
    return;
  }
  if (req.url === "/zombie") {
    for (const client of clients) zombies.add(client);
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("zombied");
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server });

const ALL_GAME_PACKAGES = {
  [GAME_A]: {
    location_name_to_id: {
      "E2E Location Alpha": 100,
      "E2E Location Beta": 101,
      "E2E Scout Target": 102,
      "E2E Location Gamma": 103,
      "E2E Location Delta": 104,
    },
    item_name_to_id: {
      "E2E Item": 200,
      "Shared Trinket": 201,
      "E2E Mystery Relic": 202,
      "E2E Locked Relic": 203,
      "E2E Heart Piece": 204,
    },
  },
  [GAME_B]: {
    location_name_to_id: {
      "SQ Location One": 300,
      "SQ Location Two": 301,
    },
    item_name_to_id: {
      "SQ Item": 400,
    },
  },
};

/** Item placed at each location in the fixture worlds. */
const LOCATION_CONTENTS = {
  100: { item: 200, player: 1, flags: 1 },
  101: { item: 201, player: 1, flags: 0 },
  102: { item: 202, player: 1, flags: 1 },
  103: { item: 204, player: 1, flags: 0 },
  104: { item: 204, player: 1, flags: 0 },
  300: { item: 400, player: 2, flags: 1 },
  301: { item: 400, player: 2, flags: 0 },
};

const HINT_COST_POINTS = 1;

/**
 * Archipelago 0.6.8+: missing `games` is treated as an empty set and the
 * server returns `"games": {}`. Only requested, known games are included.
 */
function dataPackageReply(requestedGames) {
  const names = Array.isArray(requestedGames) ? requestedGames : [];
  const games = {};
  for (const name of names) {
    if (typeof name === "string" && ALL_GAME_PACKAGES[name]) {
      games[name] = ALL_GAME_PACKAGES[name];
    }
  }
  return {
    cmd: "DataPackage",
    data: { games },
  };
}

function initialHintsForSlot(slot) {
  if (slot === 2) {
    return [
      {
        receiving_player: 2,
        finding_player: 2,
        location: 300,
        item: 400,
        found: 0,
        item_flags: 1,
        status: 20,
      },
    ];
  }
  return [
    {
      receiving_player: 1,
      finding_player: 1,
      location: 100,
      item: 200,
      found: 0,
      item_flags: 1,
      status: 30,
    },
    {
      receiving_player: 1,
      finding_player: 1,
      location: 101,
      item: 201,
      found: true,
      status: 0,
    },
    {
      receiving_player: 1,
      finding_player: 1,
      location: 103,
      item: 204,
      found: true,
      status: 0,
    },
    {
      receiving_player: 1,
      finding_player: 1,
      location: 104,
      item: 204,
      found: false,
      status: 0,
    },
  ];
}

function commandResult(text) {
  return {
    cmd: "PrintJSON",
    type: "CommandResult",
    data: [{ text }],
  };
}

/** Matches Archipelago `Hint.as_network_message`: ids live in typed PrintJSON parts. */
function hintPrint(hint) {
  const status = hint.status ?? 0;
  const statusText =
    status === 40
      ? "(found)"
      : status === 30
        ? "(priority)"
        : status === 20
          ? "(avoid)"
          : status === 10
            ? "(no priority)"
            : "(unspecified)";
  return {
    cmd: "PrintJSON",
    type: "Hint",
    receiving: hint.receiving_player,
    item: {
      item: hint.item,
      location: hint.location,
      player: hint.finding_player,
      flags: hint.item_flags ?? 0,
    },
    found: Boolean(hint.found),
    data: [
      { text: "[Hint]: " },
      { text: String(hint.receiving_player), type: "player_id" },
      { text: "'s " },
      {
        text: String(hint.item),
        type: "item_id",
        player: hint.receiving_player,
        flags: hint.item_flags ?? 0,
      },
      { text: " is at " },
      { text: String(hint.location), type: "location_id", player: hint.finding_player },
      { text: " in " },
      { text: String(hint.finding_player), type: "player_id" },
      { text: "'s World. " },
      { text: statusText, type: "hint_status", hint_status: status },
    ],
  };
}

function hintsStorageKey(slot) {
  return `_read_hints_0_${slot}`;
}

/** Matches Archipelago `Retrieved`: `keys` is a dict of requested key → value. */
function retrievedReply(requestedKeys, session) {
  const keys = {};
  if (session) {
    const hk = hintsStorageKey(session.slot);
    if (requestedKeys.includes(hk)) {
      keys[hk] = session.hints;
    }
  } else {
    if (requestedKeys.includes("_read_hints_0_1")) {
      keys["_read_hints_0_1"] = initialHintsForSlot(1);
    }
    if (requestedKeys.includes("_read_hints_0_2")) {
      keys["_read_hints_0_2"] = initialHintsForSlot(2);
    }
  }
  if (requestedKeys.includes(`_read_location_name_groups_${GAME_A}`)) {
    keys[`_read_location_name_groups_${GAME_A}`] = {
      Dungeon: ["E2E Location Alpha", "E2E Scout Target"],
      Field: ["E2E Location Beta"],
    };
  }
  if (requestedKeys.includes(`_read_location_name_groups_${GAME_B}`)) {
    keys[`_read_location_name_groups_${GAME_B}`] = {
      Area: ["SQ Location One", "SQ Location Two"],
    };
  }
  return { cmd: "Retrieved", keys };
}

function findHint(session, location) {
  return session.hints.find((h) => h.location === location && h.finding_player === session.slot);
}

function addHint(session, hint) {
  if (findHint(session, hint.location)) return false;
  session.hints.push(hint);
  return true;
}

function handleHintItem(session, itemName) {
  const game = session.slot === 2 ? GAME_B : GAME_A;
  const itemId = ALL_GAME_PACKAGES[game].item_name_to_id[itemName];
  if (itemId === undefined) {
    return [commandResult(`No item named "${itemName}" was found.`)];
  }
  if (itemName === "E2E Locked Relic") {
    return [
      commandResult(
        `Nothing found for recognized item name "${itemName}". Item appears to not exist in this multiworld.`,
      ),
    ];
  }

  const existing = session.hints.filter((h) => h.item === itemId && h.receiving_player === session.slot);
  const placements = Object.entries(LOCATION_CONTENTS).filter(
    ([, contents]) => contents.item === itemId && contents.player === session.slot,
  );
  if (placements.length === 0) {
    return [
      commandResult(
        `Nothing found for recognized item name "${itemName}". Item appears to not exist in this multiworld.`,
      ),
    ];
  }
  const unfoundPlacement = placements.find(([locationRaw]) => {
    const location = Number(locationRaw);
    const hinted = existing.find((h) => h.location === location);
    return !hinted?.found;
  });
  if (!unfoundPlacement) {
    return [
      commandResult(
        `Nothing found for recognized item name "${itemName}". Item appears to not exist in this multiworld.`,
      ),
    ];
  }
  const location = Number(unfoundPlacement[0]);
  const already = existing.find((h) => h.location === location);
  if (already) {
    return [hintPrint(already), commandResult("Hint was previously used, no points deducted.")];
  }
  if (session.hintPoints < HINT_COST_POINTS) {
    return [
      commandResult(
        `You can't afford the hint. You have ${session.hintPoints} points and need at least ${HINT_COST_POINTS}.`,
      ),
    ];
  }
  const hint = {
    receiving_player: session.slot,
    finding_player: session.slot,
    location,
    item: itemId,
    found: false,
    item_flags: unfoundPlacement[1].flags,
    status: 30,
  };
  addHint(session, hint);
  session.hintPoints -= HINT_COST_POINTS;
  return [
    hintPrint(hint),
    { cmd: "RoomUpdate", hint_points: session.hintPoints },
    {
      cmd: "SetReply",
      key: `hints_0_${session.slot}`,
      value: session.hints,
    },
  ];
}

function handleCreateHints(session, packet) {
  const locations = Array.isArray(packet.locations) ? packet.locations : [];
  if (locations.length === 0) {
    return [
      {
        cmd: "InvalidPacket",
        type: "arguments",
        text: "CreateHints: No locations specified.",
        original_cmd: "CreateHints",
      },
    ];
  }
  const created = [];
  for (const location of locations) {
    const contents = LOCATION_CONTENTS[location];
    if (!contents) continue;
    const hint = {
      receiving_player: contents.player,
      finding_player: session.slot,
      location,
      item: contents.item,
      found: false,
      item_flags: contents.flags,
      status: 0,
    };
    if (addHint(session, hint)) created.push(hint);
  }
  if (created.length === 0) return [];
  return [
    ...created.map(hintPrint),
    {
      cmd: "SetReply",
      key: `hints_0_${session.slot}`,
      value: session.hints,
    },
  ];
}

wss.on("connection", (socket) => {
  clients.add(socket);
  socket.on("close", () => {
    clients.delete(socket);
    zombies.delete(socket);
  });
  socket.send(JSON.stringify(roomInfoPacket));
  /** @type {{ slot: number, hints: object[], hintPoints: number } | null} */
  let session = null;

  socket.on("message", (raw) => {
    if (zombies.has(socket)) return;
    try {
      const data = JSON.parse(raw.toString());
      if (!Array.isArray(data)) return;
      const reply = [];

      let connectJustHandled = false;
      for (const p of data) {
        if (!p || typeof p !== "object") continue;
        if (p.cmd === "LocationChecks") {
          reply.push({
            cmd: "InvalidPacket",
            type: "cmd",
            text: "Trackers can't register new Location Checks",
            original_cmd: "LocationChecks",
          });
          continue;
        }
        if (p.cmd === "StatusUpdate" && p.status === 30) {
          reply.push({
            cmd: "InvalidPacket",
            type: "cmd",
            text: "Trackers can't register Goal Complete",
            original_cmd: "StatusUpdate",
          });
          continue;
        }
        if (p.cmd === "Connect") {
          connectJustHandled = true;
          const slot = p.game === GAME_B ? 2 : 1;
          session = {
            slot,
            hints: initialHintsForSlot(slot),
            hintPoints: 3,
          };
          const missing_locations = slot === 2 ? [300] : [100, 102];
          const checked_locations = slot === 2 ? [301] : [101];
          reply.push({
            cmd: "Connected",
            team: 0,
            slot,
            players: [
              {
                team: 0,
                slot: 1,
                alias: "Dandoku",
                name: "Dandoku",
                class: "NetworkPlayer",
              },
              {
                team: 0,
                slot: 2,
                alias: "Ranger",
                name: "Ranger",
                class: "NetworkPlayer",
              },
            ],
            missing_locations,
            checked_locations,
            hint_points: 3,
            slot_info: {
              1: {
                name: "Dandoku",
                game: GAME_A,
                type: 1,
              },
              2: { name: "Ranger", game: GAME_B, type: 1 },
            },
          });
        }
        if (p.cmd === "GetDataPackage") {
          reply.push(dataPackageReply(p.games));
        }
        if (p.cmd === "Get" && Array.isArray(p.keys)) {
          reply.push(retrievedReply(p.keys, session));
        }
        if (p.cmd === "LocationScouts" && Array.isArray(p.locations)) {
          reply.push({
            cmd: "LocationInfo",
            locations: p.locations.map((locId) => {
              const contents = LOCATION_CONTENTS[locId] ?? { item: 200, player: 1, flags: 1 };
              return {
                item: contents.item,
                location: locId,
                player: contents.player,
                flags: contents.flags,
              };
            }),
          });
        }
        if (session && p.cmd === "Say" && typeof p.text === "string") {
          const text = p.text.trim();
          if (text === "!hint" || text.startsWith("!hint ")) {
            const itemName = text === "!hint" ? "" : text.slice("!hint ".length).trim();
            if (!itemName) {
              reply.push(
                commandResult(
                  `A hint costs ${HINT_COST_POINTS} points. You have ${session.hintPoints} points.`,
                ),
              );
            } else {
              reply.push(...handleHintItem(session, itemName));
            }
          }
        }
        if (session && p.cmd === "CreateHints") {
          reply.push(...handleCreateHints(session, p));
        }
      }

      if (reply.length) {
        socket.send(JSON.stringify(reply));
      }
      if (connectJustHandled) {
        const receivedItemsPacket = [
          {
            cmd: "ReceivedItems",
            index: 0,
            items: [
              {
                item: data.some((p) => p?.game === GAME_B) ? 400 : 201,
                location: data.some((p) => p?.game === GAME_B) ? 300 : 100,
                player: data.some((p) => p?.game === GAME_B) ? 2 : 1,
                flags: 0,
              },
            ],
          },
        ];
        setTimeout(() => {
          try {
            socket.send(JSON.stringify(receivedItemsPacket));
          } catch {
            /* ignore */
          }
        }, 50);
      }
    } catch {
      /* ignore */
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(
    `[roominfo-ws-server] http://127.0.0.1:${PORT}/health  ws://127.0.0.1:${PORT}/`,
  );
});
