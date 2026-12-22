import { defineConfig } from "@playwright/test";

const port = 3100;

// Testerna kör mot en egen databas i en egen katalog och rör aldrig den lokala demodatan.
export default defineConfig({
  testDir: "tests/e2e",
  workers: 3,
  timeout: 120_000,
  use: {
    baseURL: `http://localhost:${port}`,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1440, height: 900 },
    locale: "sv-SE",
    timezoneId: "Europe/Stockholm",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `rm -rf .data-e2e && npx next start -p ${port}`,
    url: `http://localhost:${port}/login`,
    timeout: 120_000,
    env: { DEMO_MODE: "true", DATA_DIR: "./.data-e2e" },
  },
});
