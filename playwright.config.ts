import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const port = 5174;
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const executablePath = process.platform === "win32" ? [chrome, edge].find(existsSync) : undefined;

export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  timeout: 90000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: { executablePath },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    timeout: 90000,
    reuseExistingServer: process.env.BLACKBOX_REUSE_TEST_SERVER === "1",
    env: { DEMO_MODE: "true", BLACKBOX_DATA_DIR: ".data/ui-test", BLACKBOX_NEXT_DIST_DIR: ".next-ui", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
