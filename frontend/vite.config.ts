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

/**
 * clab-viewer (the diagram for web pages) loads its files relative to its own
 * address, so they are served as they are, unbundled, under clab-viewer/.
 * files.json lists them for the embed dialog's zip.
 */
function clabViewerFiles(): Plugin {
  const root = path.resolve(import.meta.dirname, "node_modules/@containerlab/clab-viewer");
  const dist = path.join(root, "dist");
  const names = fs.readdirSync(dist, { recursive: true, encoding: "utf-8" })
    .map((name) => name.split(path.sep).join("/"))
    .filter((name) => fs.statSync(path.join(dist, name)).isFile() && !name.endsWith(".d.ts") && name !== "startup-budget.json");
  const files = new Map<string, () => string | Uint8Array>(names.map((name) => [name, () => fs.readFileSync(path.join(dist, name))]));
  files.set("LICENSE", () => fs.readFileSync(path.join(root, "LICENSE")));
  const list = JSON.stringify([...files.keys()]);
  files.set("files.json", () => list);
  const types: Record<string, string> = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json" };
  return {
    name: "clab-viewer-files",
    configureServer(server) {
      server.middlewares.use(`${server.config.base}clab-viewer`, (req, res, next) => {
        const name = (req.url ?? "").split("?")[0].replace(/^\//, "");
        const read = files.get(name);
        if (!read) return next();
        res.setHeader("Content-Type", types[path.extname(name)] ?? "text/plain");
        res.end(read());
      });
    },
    generateBundle() {
      for (const [name, read] of files) this.emitFile({ type: "asset", fileName: `clab-viewer/${name}`, source: read() });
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
  plugins: [react(), monacoLegacyEsmFallback(), clabViewerFiles()],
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
