import { defineConfig } from "@playwright/test";
import fs from "node:fs";

const chromePath = "/usr/bin/google-chrome";
const hasSystemChrome = fs.existsSync(chromePath);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  retries: 0,
  timeout: 30_000,
  use: {
    baseURL: "http://127.0.0.1:4173",
    headless: true,
    launchOptions: hasSystemChrome ? { executablePath: chromePath } : undefined,
  },
  webServer: {
    command: "node tests/e2e/serve-out.mjs",
    url: "http://127.0.0.1:4173/login",
    reuseExistingServer: true,
    timeout: 20_000,
  },
});
