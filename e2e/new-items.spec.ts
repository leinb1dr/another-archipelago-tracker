import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { trackPageErrors } from "./fixtures/pageErrors";

type Item = { item: number; location: number; player: number; flags: number };

const TRINKET: Item = { item: 201, location: 100, player: 1, flags: 0 };
const RELIC: Item = { item: 202, location: 102, player: 1, flags: 1 };
const HEART: Item = { item: 204, location: 103, player: 1, flags: 0 };
const LOCKED: Item = { item: 203, location: 104, player: 1, flags: 0 };

const MARKER_KEY = "archipelago-tracker.lastItemReceived:v1:integration-ws-seed:0:1";

/** Replaces the fixture's ReceivedItems with an inventory this test controls. */
async function controlInventory(page: Page, inventory: Item[]) {
  let slotSocket: WebSocketRoute | null = null;
  const outbound: string[] = [];
  await page.routeWebSocket(/:53087/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      for (const packet of JSON.parse(String(message)) as Array<{ cmd?: string }>) {
        if (packet.cmd) outbound.push(packet.cmd);
      }
      server.send(message);
    });
    server.onMessage((message) => {
      const packets = (JSON.parse(String(message)) as Array<{ cmd?: string }>).filter(
        (p) => p.cmd !== "ReceivedItems",
      );
      if (packets.some((p) => p.cmd === "Connected")) {
        slotSocket = ws;
        // Like the real server, replay the inventory alongside Connected.
        const replay = { cmd: "ReceivedItems", index: 0, items: [...inventory] };
        ws.send(JSON.stringify([...packets, replay]));
        return;
      }
      if (packets.length) ws.send(JSON.stringify(packets));
    });
  });

  return {
    outbound,
    grant(item: Item) {
      const index = inventory.length;
      inventory.push(item);
      slotSocket?.send(JSON.stringify([{ cmd: "ReceivedItems", index, items: [item] }]));
    },
  };
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Host" }).fill("127.0.0.1");
  await page.getByRole("textbox", { name: "Port" }).fill("53087");
  await page.getByRole("textbox", { name: "Port" }).press("Enter");
  await page.getByRole("button", { name: "Pick Me Game", exact: true }).click();
  await page.getByLabel("Slot name").fill("Dandoku");
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
}

async function readMarker(page: Page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { receivedAt: number | null; itemCount: number }) : null;
  }, MARKER_KEY);
}

test("lists items received after the last item of the previous visit", async ({ page }) => {
  const assertNoPageErrors = trackPageErrors(page);
  const inventory: Item[] = [TRINKET];
  const server = await controlInventory(page, inventory);
  const section = page.getByRole("group", { name: "New items since last visit" });
  const rows = section.getByRole("listitem");

  await signIn(page);
  await expect(section.getByText("New items will be listed here the next time you connect.")).toBeVisible();
  await expect.poll(async () => (await readMarker(page))?.itemCount).toBe(1);
  const first = await readMarker(page);
  expect(first?.receivedAt).toBeGreaterThan(0);

  // Leave by reloading, then receive an item while away.
  await page.goto("about:blank");
  inventory.push(RELIC);

  await signIn(page);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("E2E Mystery Relic");
  await expect(section).toContainText("after the last item received on your previous visit (");
  await expect.poll(async () => (await readMarker(page))?.itemCount).toBe(2);
  const second = await readMarker(page);
  expect(second?.receivedAt).toBeGreaterThan(first!.receivedAt!);

  server.grant(HEART);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("E2E Mystery Relic");
  await expect(rows.nth(1)).toContainText("E2E Heart Piece");
  await expect(section.getByText("Shared Trinket")).toHaveCount(0);
  await expect.poll(async () => (await readMarker(page))?.itemCount).toBe(3);
  const third = await readMarker(page);
  expect(third?.receivedAt).toBeGreaterThanOrEqual(second!.receivedAt!);

  await page.getByRole("tab", { name: "Checks", exact: true }).click();
  await expect(page.getByText("3 items received")).toBeVisible();
  await page.getByRole("tab", { name: "Status" }).click();
  await expect(rows).toHaveCount(2);

  await page.getByRole("banner").getByRole("button", { name: "Manage Slots" }).click();
  await page.getByRole("button", { name: "Disconnect saved slot Pick Me Game Dandoku" }).click();
  await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toBeVisible();
  inventory.push(LOCKED);

  await page.getByRole("button", { name: "Pick Me Game", exact: true }).click();
  await page.getByLabel("Slot name").fill("Dandoku");
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("E2E Locked Relic");

  await signIn(page);
  await expect(section.getByText("No new items since your last visit.")).toBeVisible();

  expect(new Set(server.outbound)).toEqual(new Set(["Connect", "GetDataPackage", "Get", "SetNotify"]));
  assertNoPageErrors();
});
