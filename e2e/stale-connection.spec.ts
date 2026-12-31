import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./fixtures/pageErrors";

const ROOM_HTTP = "http://127.0.0.1:53087";
const CHECK_WAIT_MS = 4_000;

async function connectRoom(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("Host").fill("127.0.0.1");
  await page.getByLabel("Port").fill("53087");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toBeVisible();
}

async function connectSlot(page: import("@playwright/test").Page) {
  await connectRoom(page);
  await page.getByRole("button", { name: "Pick Me Game" }).click();
  await page.getByLabel("Slot name").fill("Dandoku");
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
}

test.describe("stale connection recovery", () => {
  test("reconnects a dropped room and slot session", async ({ page, request }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const sockets: Array<{ closed: boolean }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      const record = { closed: false };
      sockets.push(record);
      ws.on("close", () => {
        record.closed = true;
      });
    });

    await connectSlot(page);
    await expect.poll(() => sockets.length).toBeGreaterThanOrEqual(2);
    const socketsBeforeDrop = sockets.length;

    const drop = await request.get(`${ROOM_HTTP}/drop`);
    expect(drop.ok()).toBe(true);

    await expect.poll(() => sockets.length).toBeGreaterThan(socketsBeforeDrop);
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Dandoku");
    await expect(page.getByRole("banner")).toContainText("127.0.0.1:53087");
    await expect(page.getByRole("banner").getByRole("button", { name: "Log Out" })).toBeVisible();

    await page.getByRole("tab", { name: "Checks", exact: true }).click();
    await page.getByRole("tab", { name: "Sent" }).click();
    await expect(page.getByText("E2E Location Alpha")).toBeVisible();
    await page.getByRole("button", { name: "Scout" }).click();
    await expect(page.getByText(/^Scout:/)).toBeVisible({ timeout: 10_000 });

    assertNoPageErrors();
  });

  test("reconnects a zombie socket that stays open but stops answering", async ({
    page,
    request,
  }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const sockets: string[] = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      sockets.push(ws.url());
    });

    await connectSlot(page);
    const socketsBefore = sockets.length;

    const zombie = await request.get(`${ROOM_HTTP}/zombie`);
    expect(zombie.ok()).toBe(true);

    await expect.poll(() => sockets.length, { timeout: 15_000 }).toBeGreaterThan(socketsBefore);
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Dandoku");

    await page.getByRole("tab", { name: "Checks", exact: true }).click();
    await page.getByRole("tab", { name: "Sent" }).click();
    await page.getByRole("button", { name: "Scout" }).click();
    await expect(page.getByText(/^Scout:/)).toBeVisible({ timeout: 10_000 });

    assertNoPageErrors();
  });

  test("keeps a quiet healthy session connected across the check interval", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const sockets: Array<{ closed: boolean }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      const record = { closed: false };
      sockets.push(record);
      ws.on("close", () => {
        record.closed = true;
      });
    });

    await connectSlot(page);
    const socketsAfterConnect = sockets.length;
    await page.waitForTimeout(CHECK_WAIT_MS);

    expect(sockets.length).toBe(socketsAfterConnect);
    expect(sockets.every((socket) => !socket.closed)).toBe(true);
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Dandoku");

    assertNoPageErrors();
  });

  test("Log Out stays on the connection screen after the check interval", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const sockets: Array<{ closed: boolean }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      const record = { closed: false };
      sockets.push(record);
      ws.on("close", () => {
        record.closed = true;
      });
    });

    await connectSlot(page);
    await page.getByRole("banner").getByRole("button", { name: "Log Out" }).click();
    await expect(page.getByRole("textbox", { name: "Host" })).toBeVisible();
    await expect(page.locator('form button[type="submit"]')).toBeVisible();
    await expect.poll(() => sockets.every((socket) => socket.closed)).toBe(true);
    const socketsAfterLogout = sockets.length;

    await page.waitForTimeout(CHECK_WAIT_MS);

    expect(sockets.length).toBe(socketsAfterLogout);
    await expect(page.getByRole("textbox", { name: "Host" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("button", { name: "Log Out" })).toHaveCount(0);

    assertNoPageErrors();
  });

  test("slot Disconnect does not reconnect that slot after the check interval", async ({
    page,
  }) => {
    const assertNoPageErrors = trackPageErrors(page);
    await connectSlot(page);

    await page.getByRole("banner").getByRole("button", { name: "Manage Slots" }).click();
    await page.getByRole("button", { name: "Second Quest", exact: true }).click();
    await page.getByLabel("Slot name").fill("Ranger");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Connected as Ranger.")).toBeVisible();

    await page.getByRole("button", { name: "Disconnect saved slot Second Quest Ranger" }).click();
    await expect(page.getByText("Disconnected Ranger.")).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Dandoku");

    await page.waitForTimeout(CHECK_WAIT_MS);

    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Dandoku");
    await expect(page.getByRole("combobox", { name: /Active slot/i })).not.toContainText("Ranger");
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Host" })).toHaveCount(0);

    assertNoPageErrors();
  });
});
