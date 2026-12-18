import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * monaco-editor 0.58+ added an `exports` map (`./*.js` -> `./esm/vs/*.js`) that
 * blocks legacy `monaco-editor/esm/vs/...` imports in transitive deps like
 * `monaco-worker-manager` while `@containerlab/clab-ui` still ships 0.55.x.
 * Fall back to the on-disk `esm/vs/...` file only when normal resolution fails.
 */
function monacoLegacyEsmFallback(): Plugin {
  const monacoRoot = path.resolve(import.meta.dirname, "node_modules/monaco-editor");
  return {
    name: "monaco-legacy-esm-fallback",
    async resolveId(source, importer, options) {
      if (!source.startsWith("monaco-editor/esm/vs/")) return null;
      try {
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
        if (resolved) return resolved;
      } catch {
        // Package `exports` rejected the legacy `esm/vs/` subpath.
      }
      const candidate = path.join(monacoRoot, source.slice("monaco-editor/".length));
      return fs.existsSync(candidate) ? candidate : null;
    },
  };
}

function appVersion() {
  if (process.env.NETLAB_UI_VERSION) return process.env.NETLAB_UI_VERSION;
  if (process.env.VITE_NETLAB_UI_VERSION) return process.env.VITE_NETLAB_UI_VERSION;
  try {
    return execFileSync("git", ["describe", "--tags", "--dirty", "--always"], { encoding: "utf-8" }).trim() || "dev";
  } catch {
    return "dev";
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "/",
  cacheDir: "/tmp/vite-cache-netlab",
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  plugins: [react(), monacoLegacyEsmFallback()],
  worker: {
    plugins: () => [monacoLegacyEsmFallback()],
  },
  resolve: {
    dedupe: ["react", "react-dom", "@emotion/react", "@emotion/styled", "@mui/material"],
  },
  server: {
    // Keep browser traffic same-origin in development. This covers ordinary
    // fetches, long-lived SSE streams, and shell WebSockets without depending
    // on which hostname was used to open Vite.
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:8000",
        changeOrigin: true,
        ws: true,
      },
      "/mcp": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:8000",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
