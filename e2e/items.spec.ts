import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./fixtures/pageErrors";

test.describe("items page", () => {
  test("lists signed-in game items, known checks, hint points, and hint requests", async ({
    page,
  }) => {
    const assertNoPageErrors = trackPageErrors(page);
    const outbound: Array<{ cmd?: string; text?: string }> = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes(":53087")) return;
      ws.on("framesent", (frame) => {
        try {
          const parsed = JSON.parse(String(frame.payload)) as unknown;
          if (!Array.isArray(parsed)) return;
          for (const packet of parsed) {
            if (packet && typeof packet === "object") {
              outbound.push(packet as { cmd?: string; text?: string });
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
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Connected as Dandoku.")).toBeVisible();

    await page.getByRole("tab", { name: "Items" }).click();
    const items = page.getByRole("region", { name: "Items" });
    await expect(items.getByRole("heading", { name: "Items", level: 2 })).toBeVisible();
    await expect(items.getByText("Hint points")).toBeVisible();
    await expect(items.getByText("3", { exact: true })).toBeVisible();
    await expect(items.getByRole("cell", { name: "E2E Item", exact: true })).toBeVisible();
    await expect(items.getByText("E2E Location Alpha").first()).toBeVisible();
    await expect(items.getByRole("cell", { name: "E2E Mystery Relic", exact: true })).toBeVisible();
    await expect(items.getByRole("cell", { name: "E2E Locked Relic", exact: true })).toBeVisible();

    const mysteryRow = items.getByRole("row").filter({ hasText: "E2E Mystery Relic" });
    await expect(mysteryRow.getByText("Unknown")).toBeVisible();

    await items.getByRole("button", { name: "Request hint for E2E Mystery Relic" }).click();
    await expect(mysteryRow.getByText("E2E Scout Target")).toBeVisible({ timeout: 15_000 });
    await expect(items.getByText("2", { exact: true })).toBeVisible();

    await items.getByRole("button", { name: "Request hint for E2E Locked Relic" }).click();
    await expect(items.getByRole("status")).toContainText("Nothing found");

    await page.getByRole("tab", { name: "Hints" }).click();
    await expect(page.getByRole("heading", { name: "Hints", level: 2 })).toBeVisible();
    await expect(page.getByText("E2E Mystery Relic")).toBeVisible({ timeout: 15_000 });

    expect(outbound.some((p) => p.cmd === "LocationChecks")).toBe(false);
    expect(outbound.some((p) => p.cmd === "StatusUpdate")).toBe(false);
    expect(outbound.some((p) => p.cmd === "Say" && p.text === "!hint E2E Mystery Relic")).toBe(
      true,
    );

    assertNoPageErrors();
  });
});
