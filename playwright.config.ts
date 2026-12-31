import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "e2e",
  /** Live deployment specs use playwright.live.config.ts only. */
  testIgnore: "**/live/**",
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "html",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "node e2e/fixtures/roominfo-ws-server.mjs",
      url: "http://127.0.0.1:53087/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "npx vite --host 127.0.0.1 --port 5173",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      env: {
        ...process.env,
        VITE_CONNECTION_CHECK_INTERVAL_MS: "1500",
        VITE_CONNECTION_PROBE_TIMEOUT_MS: "700",
      },
    },
  ],
});
