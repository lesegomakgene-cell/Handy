import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";

/**
 * Writes sw.js with the exact list of files in this build, so the service
 * worker can cache the whole app on first visit and run with no network.
 */
function offlineServiceWorker(): Plugin {
  return {
    name: "offline-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).map((f) => `./${f}`);
      const precache = [
        "./",
        "./index.html",
        "./manifest.webmanifest",
        "./icon.svg",
        ...files,
      ];
      const version = Date.now().toString(36);
      const template = readFileSync(
        new URL("./src/sw-template.js", import.meta.url),
        "utf8",
      );
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template
          .replace("__PRECACHE__", JSON.stringify([...new Set(precache)]))
          .replace("__VERSION__", version),
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), offlineServiceWorker()],
  build: { target: "es2022", minify: process.env.NO_MINIFY ? false : "oxc" },
  test: { environment: "node", include: ["tests/unit/**/*.test.ts"] },
} as never);
