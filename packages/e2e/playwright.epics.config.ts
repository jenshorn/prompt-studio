import { defineConfig } from "@playwright/test";
import config from "./playwright.config";
import { PSTDIO_E2E_PLANNER_EXTENSION } from "./src/default-extensions";
import { serveWebServer } from "./src/serve-web-server";

export default defineConfig({
  ...config,
  testMatch: "**/planner-epic-lane.p1.spec.ts",
  webServer: [
    { ...serveWebServer, env: { ...serveWebServer.env, PSTDIO_DEFAULT_EXTENSIONS: PSTDIO_E2E_PLANNER_EXTENSION } },
  ],
});
