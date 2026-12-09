import { defineConfig } from "@playwright/test";

// Las mismas pruebas corren contra la interfaz anterior (legacy) y la nueva (react).
// Cada una tiene su motor con datos propios; «-vacio» arranca sin videos.
const UI = { legacy: "../legacy-ui", react: "./dist" };
const PORTS = { legacy: 8791, react: 8792, "legacy-vacio": 8793, "react-vacio": 8794 };
const only = process.env.KANU_E2E?.split(",") ?? ["legacy", "react"];

const server = (name: string, ui: string, port: number, empty = false) => ({
  command: `e2e/serve.sh ${name} ${ui} ${port}${empty ? " vacio" : ""}`,
  url: `http://localhost:${port}/api/health`,
  reuseExistingServer: false,
  timeout: 120_000,
});

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { channel: "chrome", viewport: { width: 1440, height: 900 }, locale: "es-CO", timezoneId: "America/Bogota" },
  webServer: only.flatMap((u) => [
    server(u, UI[u as keyof typeof UI], PORTS[u as keyof typeof PORTS]),
    server(`${u}-vacio`, UI[u as keyof typeof UI], PORTS[`${u}-vacio` as keyof typeof PORTS], true),
  ]),
  projects: only.map((u) => ({
    name: u,
    testIgnore: u === "legacy" ? /visual\.spec/ : undefined,
    use: { baseURL: `http://localhost:${PORTS[u as keyof typeof PORTS]}` },
    metadata: { emptyURL: `http://localhost:${PORTS[`${u}-vacio` as keyof typeof PORTS]}`, data: `e2e/.data/${u}` },
  })),
});
