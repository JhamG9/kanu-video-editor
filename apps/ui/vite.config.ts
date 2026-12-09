import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// El motor sirve la interfaz compilada en /static (index.html en /). En desarrollo, Vite pasa /api al motor.
export default defineConfig({
  base: "/static/",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, assetsDir: "assets" },
  server: { port: 5173, proxy: { "/api": "http://localhost:8765" } },
  test: { environment: "jsdom", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
});
