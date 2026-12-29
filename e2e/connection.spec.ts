import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./fixtures/pageErrors";

/**
 * Integration: a real Node `ws` server (see playwright.config webServer) sends RoomInfo.
 * This exercises the browser WebSocket API end-to-end — not Playwright `routeWebSocket` mocks.
 */

test.describe("connection", () => {
  test("shows host, port, and connect on load", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Archipelago Tracker" })).toBeVisible();
    await expect(page.getByLabel("Host")).toBeVisible();
    await expect(page.getByLabel("Port")).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  test("requires host and port", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Host").fill("");
    await page.getByLabel("Port").fill("");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Host is required.")).toBeVisible();
    await expect(page.getByText("Port is required.")).toBeVisible();
  });

  test("connects over real WebSocket to local server and shows RoomInfo", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const outboundPackets: Array<{ cmd?: string; games?: unknown }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      ws.on("framesent", (frame) => {
        try {
          const parsed = JSON.parse(String(frame.payload)) as unknown;
          if (!Array.isArray(parsed)) return;
          for (const packet of parsed) {
            if (packet && typeof packet === "object") {
              outboundPackets.push(packet as { cmd?: string; games?: unknown });
            }
          }
        } catch {
          /* ignore non-JSON frames */
        }
      });
    });
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();

    await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toBeVisible();
    await expect(page.getByRole("banner")).toContainText("127.0.0.1:53087");
    const chooseGame = page.locator(".MuiCard-root").filter({
      has: page.getByRole("heading", { name: "Choose a game", level: 2 }),
    });
    await expect(chooseGame.getByText("Completed checks")).toHaveCount(0);
    await expect(chooseGame.getByRole("progressbar", { name: "Completed checks progress" })).toHaveCount(0);
    await expect(chooseGame).not.toContainText("Data package loaded");
    await expect(chooseGame).not.toContainText("Known checks");
    await expect(chooseGame).not.toContainText("Known items");
    await expect(chooseGame).not.toContainText("Data package games");
    const cachedSummaries = () =>
      page.evaluate(() => {
        const raw = localStorage.getItem("archipelago-tracker.roomProgressSummaries");
        return raw ? (JSON.parse(raw) as unknown) : null;
      });
    await expect.poll(cachedSummaries).toEqual([
      expect.objectContaining({
        host: "127.0.0.1",
        port: "53087",
        seedName: "integration-ws-seed",
        cachedAt: expect.any(Number),
        summary: expect.objectContaining({
          locationCount: 7,
          itemCount: 6,
          loadedGameCount: 2,
          requestedGameCount: 2,
        }),
      }),
    ]);
    await expect(page.getByRole("heading", { name: "Games (2)", level: 3 })).toBeVisible();
    await expect(page.getByText("Pick Me Game").first()).toBeVisible();
    await expect(page.getByText("Seed: integration-ws-seed")).toBeVisible();
    await expect(page.getByText("Server version")).toBeHidden();

    const gamesHeadingBox = await page.getByRole("heading", { name: "Games (2)", level: 3 }).boundingBox();
    const serverDetailsBox = await page.getByText("Server details").boundingBox();
    expect(gamesHeadingBox).not.toBeNull();
    expect(serverDetailsBox).not.toBeNull();
    expect(gamesHeadingBox!.y).toBeLessThan(serverDetailsBox!.y);

    const messageLog = page.getByRole("region", { name: "Message log" });
    await expect(messageLog).toBeVisible();
    await messageLog.getByRole("button", { name: "Expand message log" }).click();
    await expect(messageLog).toContainText("RoomInfo");
    await expect(messageLog).toContainText("integration-ws-seed");
    await expect(messageLog).toContainText("Pick Me Game");

    await expect
      .poll(() => outboundPackets.find((packet) => packet.cmd === "GetDataPackage"))
      .toEqual({
        cmd: "GetDataPackage",
        games: ["Pick Me Game", "Second Quest"],
      });

    assertNoPageErrors();
  });

  test("registers multiple slots and switches active tracker session", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const slotGetDataPackage: Array<{ cmd?: string; games?: unknown }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      ws.on("framesent", (frame) => {
        try {
          const parsed = JSON.parse(String(frame.payload)) as unknown;
          if (!Array.isArray(parsed)) return;
          for (const packet of parsed) {
            if (
              packet &&
              typeof packet === "object" &&
              (packet as { cmd?: string }).cmd === "GetDataPackage"
            ) {
              slotGetDataPackage.push(packet as { cmd?: string; games?: unknown });
            }
          }
        } catch {
          /* ignore non-JSON frames */
        }
      });
    });
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();

    await page.getByRole("button", { name: "Pick Me Game" }).click();
    await page.getByLabel("Slot name").fill("Dandoku");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();

    await expect(page.getByText("Connected as Dandoku.")).toBeVisible();
    await expect(page.getByText(/Dandoku · Pick Me Game/)).toBeVisible();
    await expect
      .poll(() =>
        slotGetDataPackage.some(
          (packet) =>
            Array.isArray(packet.games) &&
            packet.games.includes("Pick Me Game") &&
            packet.games.includes("Second Quest"),
        ),
      )
      .toBe(true);
    const activeSlotCombobox = page.getByRole("combobox", { name: /Active slot/i });
    await expect(activeSlotCombobox).toBeVisible();
    await expect(activeSlotCombobox).toContainText("Dandoku");
    await expect(page.getByRole("banner").getByRole("button", { name: "Log Out" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Manage Slots", level: 2 })).toHaveCount(0);

    const overallStatus = page.getByRole("region", { name: "Overall status" });
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(overallStatus.getByRole("progressbar", { name: "Completed checks progress" })).toBeVisible();
    await expect(page.getByText("33.3%")).toBeVisible();
    await expect(page.getByText("1 checked · 2 remaining")).toBeVisible();
    await expect(page.getByText("Hint points")).toBeVisible();
    await expect(page.getByText("3", { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Checks", exact: true }).click();
    // Default Checks sub-tab is Received; location rows live under Sent.
    await page.getByRole("tab", { name: "Sent" }).click();
    await expect(page.getByText("E2E Location Alpha")).toBeVisible();
    await expect(page.getByText("E2E Scout Target")).toBeVisible();

    await page.getByRole("button", { name: "Scout" }).click();
    await expect(page.getByText(/^Scout:/)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Progression").first()).toBeVisible();

    await page.getByRole("tab", { name: "Hints" }).click();
    await expect(page.getByRole("heading", { name: "Hints", level: 2 })).toBeVisible();
    await expect(page.getByRole("tab", { name: "For you (4)" })).toBeVisible();

    // Integration server returns two hints in Retrieved.keys — empty state must not win the race.
    await expect(page.getByText("No hints in this list.")).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText("E2E Item")).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Hint status" })).toBeVisible();
    await expect(page.getByText("Priority").first()).toBeVisible();
    await expect(page.getByText("E2E Location Alpha")).toBeVisible();
    await expect(page.getByText("Shared Trinket")).toBeVisible();
    await expect(page.getByText("E2E Location Beta")).toBeVisible();

    await page.getByRole("tab", { name: /In your world/ }).click();
    await expect(page.getByRole("columnheader", { name: "Goes to" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Hint status" })).toBeVisible();
    await expect(page.getByText("E2E Location Alpha")).toBeVisible();
    await expect(page.getByText("E2E Location Beta")).toBeVisible();

    await page.getByRole("tab", { name: "All (4)" }).click();
    await expect(page.getByRole("columnheader", { name: "Hint status" })).toBeVisible();
    await expect(page.getByText("Priority").first()).toBeVisible();

    await page.getByRole("tab", { name: "Checks", exact: true }).click();
    await page.getByRole("tab", { name: /^Received \(\d+\)$/ }).click();
    await expect(page.getByRole("heading", { name: "Checks", level: 2 })).toBeVisible();
    await expect(page.getByText(/1 item received/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("cell", { name: "Shared Trinket" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "E2E Location Alpha" })).toBeVisible();

    await page.getByRole("banner").getByRole("button", { name: "Manage Slots" }).click();
    await expect(page.getByRole("heading", { name: "Manage Slots", level: 2 })).toBeVisible();
    await expect(page.getByText("Seed: integration-ws-seed")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Games (2)", level: 3 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Previous sessions (1)", level: 3 })).toBeVisible();
    await expect(page.getByText("Connected (Dandoku)")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Disconnect saved slot Pick Me Game Dandoku" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Second Quest" }).click();
    await page.getByLabel("Slot name").fill("Ranger");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Connected as Ranger.")).toBeVisible();
    await expect(activeSlotCombobox).toContainText("Ranger");
    await expect(page.getByText(/Ranger · Second Quest/)).toBeVisible();

    await activeSlotCombobox.click();
    await page.getByRole("option", { name: "Dandoku · Pick Me Game" }).click();
    await expect(activeSlotCombobox).toContainText("Dandoku · Pick Me Game");
    await expect(activeSlotCombobox).toContainText("Dandoku");

    assertNoPageErrors();
  });

  test("disconnect returns to the main screen and allows connecting again", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const sockets: Array<{ url: string; closed: boolean }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      const record = { url: ws.url(), closed: false };
      sockets.push(record);
      ws.on("close", () => {
        record.closed = true;
      });
    });

    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();

    await page.getByRole("button", { name: "Pick Me Game" }).click();
    await page.getByLabel("Slot name").fill("Dandoku");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Log Out" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Disconnect" })).toHaveCount(0);

    await page.getByRole("banner").getByRole("button", { name: "Log Out" }).click();
    await expect(page.getByText("Logged out from 127.0.0.1:53087.")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Host" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Port" })).toBeVisible();
    const connectFormButton = page.locator('form button[type="submit"]');
    await expect(connectFormButton).toBeVisible();
    await expect(connectFormButton).toHaveText("Connect");
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("button", { name: "Log Out" })).toHaveCount(0);
    await expect(page.getByRole("banner")).not.toContainText("127.0.0.1:53087");

    await expect.poll(() => sockets.length).toBeGreaterThanOrEqual(2);
    await expect.poll(() => sockets.every((socket) => socket.closed)).toBe(true);

    await connectFormButton.click();
    await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toBeVisible();
    await expect(page.getByRole("banner")).toContainText("127.0.0.1:53087");

    await page.getByRole("button", { name: "Second Quest", exact: true }).click();
    await page.getByLabel("Slot name").fill("Ranger");
    await page.getByRole("dialog").getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByText("Connected as Ranger.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Ranger");

    assertNoPageErrors();
  });

  test("add-slot side menu shows Previous sessions above Games without Completed checks", async ({
    page,
  }) => {
    const assertNoPageErrors = trackPageErrors(page);
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();

    await page.getByRole("button", { name: "Pick Me Game" }).click();
    await page.getByLabel("Slot name").fill("Dandoku");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Connected as Dandoku.")).toBeVisible();

    await page.getByRole("banner").getByRole("button", { name: "Manage Slots" }).click();
    const addSlotHeading = page.getByRole("heading", { name: "Manage Slots", level: 2 });
    await expect(addSlotHeading).toBeVisible();
    const addSlotMenu = page.locator(".MuiCard-root").filter({ has: addSlotHeading });

    const previousSessions = addSlotMenu.getByRole("heading", {
      name: "Previous sessions (1)",
      level: 3,
    });
    const games = addSlotMenu.getByRole("heading", { name: "Games (2)", level: 3 });
    await expect(previousSessions).toBeVisible();
    await expect(games).toBeVisible();
    await expect(addSlotMenu.getByText("Completed checks")).toHaveCount(0);
    await expect(addSlotMenu.getByRole("progressbar", { name: "Completed checks progress" })).toHaveCount(0);

    const previousBox = await previousSessions.boundingBox();
    const gamesBox = await games.boundingBox();
    expect(previousBox).not.toBeNull();
    expect(gamesBox).not.toBeNull();
    expect(previousBox!.y).toBeLessThan(gamesBox!.y);

    await expect(
      page.getByRole("region", { name: "Overall status" }).getByRole("progressbar", {
        name: "Completed checks progress",
      }),
    ).toBeVisible();

    assertNoPageErrors();
  });

  test("disconnect stays on screen after sign-in on a narrow viewport", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();
    await page.getByRole("button", { name: "Pick Me Game" }).click();
    await page.getByLabel("Slot name").fill("Dandoku");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();

    const logOut = page.getByRole("banner").getByRole("button", { name: "Log Out" });
    await expect(logOut).toBeVisible();
    await logOut.click();
    await expect(page.getByRole("textbox", { name: "Host" })).toBeVisible();
    await expect(page.locator('form button[type="submit"]')).toBeVisible();

    assertNoPageErrors();
  });

  test("Choose a game page shows Previous sessions above Games without Completed checks", async ({
    page,
  }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const chooseGameHeading = page.getByRole("heading", { name: "Choose a game", level: 2 });
    const connect = async () => {
      await page.goto("/");
      await page.getByRole("textbox", { name: "Host" }).fill("127.0.0.1");
      await page.getByRole("textbox", { name: "Port" }).fill("53087");
      await page.locator('form button[type="submit"]').click();
      await expect(chooseGameHeading).toBeVisible();
    };

    await connect();
    await page.getByRole("button", { name: "Pick Me Game" }).click();
    await page.getByLabel("Slot name").fill("Dandoku");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();

    await connect();
    const chooseGame = page.locator(".MuiCard-root").filter({ has: chooseGameHeading });
    await expect(chooseGame.getByRole("heading", { level: 3 })).toHaveText([
      "Previous sessions (1)",
      "Games (2)",
      /^Server details/,
    ]);
    await expect(chooseGame.getByText("Completed checks")).toHaveCount(0);
    await expect(chooseGame.getByRole("progressbar", { name: "Completed checks progress" })).toHaveCount(0);

    const previousBox = await chooseGame
      .getByRole("heading", { name: "Previous sessions (1)", level: 3 })
      .boundingBox();
    const gamesBox = await chooseGame.getByRole("heading", { name: "Games (2)", level: 3 }).boundingBox();
    const serverDetailsBox = await chooseGame.getByText("Server details").boundingBox();
    expect(previousBox).not.toBeNull();
    expect(gamesBox).not.toBeNull();
    expect(serverDetailsBox).not.toBeNull();
    expect(previousBox!.y).toBeLessThan(gamesBox!.y);
    expect(gamesBox!.y).toBeLessThan(serverDetailsBox!.y);

    await chooseGame.getByRole("button", { name: "Connect saved slot Pick Me Game Dandoku" }).click();
    await expect(
      page.getByRole("region", { name: "Overall status" }).getByRole("progressbar", {
        name: "Completed checks progress",
      }),
    ).toBeVisible();

    assertNoPageErrors();
  });

  test("disconnect from room info returns to the connection form", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toBeVisible();

    await page.getByRole("banner").getByRole("button", { name: "Log Out" }).click();
    await expect(page.getByRole("textbox", { name: "Host" })).toBeVisible();
    await expect(page.locator('form button[type="submit"]')).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose a game", level: 2 })).toHaveCount(0);

    assertNoPageErrors();
  });


  test("slot disconnect removes only that slot session", async ({ page }) => {
    const assertNoPageErrors = trackPageErrors(page);
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("53087");
    await page.getByRole("button", { name: "Connect" }).click();

    await page.getByRole("button", { name: "Pick Me Game" }).click();
    await page.getByLabel("Slot name").fill("Dandoku");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();

    await page.getByRole("banner").getByRole("button", { name: "Manage Slots" }).click();
    await page.getByRole("button", { name: "Second Quest", exact: true }).click();
    await page.getByLabel("Slot name").fill("Ranger");
    await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Connected as Ranger.")).toBeVisible();

    await page.getByRole("button", { name: "Disconnect saved slot Second Quest Ranger" }).click();
    await expect(page.getByText("Disconnected Ranger.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Overall status", level: 2 })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Active slot/i })).toContainText("Dandoku");
    await expect(page.getByRole("textbox", { name: "Host" })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("button", { name: "Log Out" })).toBeVisible();

    assertNoPageErrors();
  });

  /** No server on this port — expect refused / error quickly (not the integration server). */
  test("shows error when connection fails", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByLabel("Port").fill("65431");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("alert")).toContainText("Could not connect.");
  });
});
