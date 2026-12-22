// Records the real VS Code (desktop build, extension installed from its VSIX)
// in a portrait window on a virtual display, while a script uses it: open the
// lab, draw a link, deploy, open a shell, run the tests.
//
// Saves take.mkv (without a pointer) and take.json: named moments, pointer
// positions and clicks, all in seconds into the recording.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { probe } from "../music/mix.mjs";

const WINDOW = { width: 720, height: 900 }, SCALE = 2; // CSS pixels, device pixels per CSS pixel
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SETTINGS = {
  "window.title": "${rootName}", "window.titleBarStyle": "custom", "window.menuBarVisibility": "compact",
  "window.restoreWindows": "none", "workbench.startupEditor": "none", "workbench.tips.enabled": false,
  "workbench.layoutControl.enabled": false, "workbench.secondarySideBar.defaultVisibility": "hidden",
  "security.workspace.trust.enabled": false, "telemetry.telemetryLevel": "off", "update.mode": "none",
  "extensions.autoUpdate": false, "extensions.autoCheckUpdates": false, "extensions.ignoreRecommendations": true,
  "chat.disableAIFeatures": true, "git.enabled": false, "editor.minimap.enabled": false, "editor.fontSize": 14,
  "terminal.integrated.fontSize": 13, "files.exclude": { "**/*.json": true }, "netlab-ui.connectAgentPanels": "off",
};
const KEYS = [
  { key: "ctrl+alt+1", command: "workbench.action.moveEditorToBelowGroup" },
  { key: "ctrl+alt+3", command: "workbench.action.closeEditorsInGroup" },
  { key: "ctrl+alt+4", command: "workbench.action.toggleSidebarVisibility" },
];

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** A virtual display; X picks a free number. */
async function startDisplay() {
  // Higher than the window: without a window manager VS Code doesn't sit at 0,0.
  const xvfb = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", `${WINDOW.width * SCALE}x${(WINDOW.height + 60) * SCALE}x24`, "-nolisten", "tcp"],
    { stdio: ["ignore", "ignore", "ignore", "pipe"] });
  const number = await new Promise((resolve, reject) => {
    xvfb.once("error", () => reject(new Error("Xvfb is required (package xvfb, or xorg.xvfb in nixpkgs)")));
    xvfb.once("exit", () => reject(new Error("Xvfb did not start")));
    xvfb.stdio[3].once("data", (data) => resolve(String(data).trim()));
  });
  return { display: `:${number}`, stop: () => xvfb.kill() };
}

async function connect(chromium, port) {
  for (let i = 0; i < 60; i++) {
    const targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []);
    if (targets.some((t) => t.url.includes("workbench.html"))) break;
    await sleep(500);
  }
  // The workbench reloads its context while it starts; let it settle first.
  await sleep(4000);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = browser.contexts()[0].pages().find((p) => p.url().includes("workbench"));
  if (!page) throw new Error("VS Code did not open its window");
  page.setDefaultTimeout(20_000);
  return { browser, page };
}

/** The scenes. `take` logs the pointer, clicks and named moments. */
async function play(page, take) {
  const wait = (ms) => page.waitForTimeout(ms);
  const frame = async (match) => {
    for (let i = 0; i < 200; i++) {
      const found = page.frames().find((f) => match(new URL(f.url(), "http://none").searchParams));
      if (found) return found;
      await wait(100);
    }
    throw new Error("netlab-ui did not load in VS Code");
  };
  const { mark, put, go, click } = take;

  await mark("open");
  await click(page.locator('.activitybar [aria-label*="netlab"]').first());
  const explorer = await frame((q) => q.get("vscodeView") === "explorer");
  const entry = explorer.getByText("fabric", { exact: true }).first();
  await entry.waitFor(); mark("listed"); await wait(700);
  await click(entry);
  const lab = await frame((q) => q.has("lab"));
  const id = (name) => lab.locator(`[data-testid=${name}]`);
  await id("rf__node-l3").waitFor(); mark("canvas"); await wait(2200);

  // Not shown: put topology.yml below the canvas, scrolled to the links.
  const zoomOut = async () => {
    await id("navbar-fit-viewport").click(); await wait(900);
    await id("canvas-zoom-controls").locator("button").nth(1).click(); await wait(500);
  };
  await page.keyboard.press("Control+p"); await wait(500);
  await page.keyboard.type("topology.yml"); await wait(1200);
  await page.keyboard.press("Enter"); await wait(1000);
  await page.keyboard.press("Control+Alt+1"); await wait(500);
  await page.keyboard.press("Control+Alt+4"); await wait(1000);
  await page.keyboard.press("Control+g"); await wait(400);
  await page.keyboard.type("22"); await page.keyboard.press("Enter"); await wait(400); // centers it, below the links
  await zoomOut();
  await id("navbar-lock").click(); await wait(600);
  await put(330, 330); await wait(1500);

  mark("link"); await wait(300);
  await click(id("rf__node-s2"), { button: "right" }); await wait(450);
  await click(lab.getByRole("menuitem", { name: "Create Link" }), { ms: 450 }); await wait(200);
  await click(id("rf__node-l3"), { ms: 800 }); mark("linked"); await wait(150);
  await go(330, 330, 600); await wait(2800);
  const line = await page.locator(".monaco-editor .view-line").filter({ hasText: "s2-l3" }).boundingBox();
  if (!line) throw new Error("the new link did not appear in topology.yml");
  // The line's box spans the editor; frame just its start.
  take.highlight = { x: line.x + 4, y: line.y, width: 130, height: line.height };

  // Not shown: give the canvas the whole window again.
  await page.locator(".tab").filter({ hasText: "topology.yml" }).click();
  await page.keyboard.press("Control+Alt+3"); await wait(900);
  await zoomOut();
  await put(360, 600); await wait(1500);

  await click(id("navbar-deploy")); mark("deployClick"); await wait(300);
  await go(400, 820, 500);
  const done = lab.getByText(/^(Completed|Failed)$/).first();
  await done.waitFor({ timeout: 600_000 });
  if ((await done.innerText()).trim() === "Failed") {
    throw new Error(`deploy failed: ${(await lab.getByRole("dialog").last().innerText()).slice(-600)}`);
  }
  mark("deployDone"); await wait(1100);
  await click(lab.getByRole("button", { name: "Close" }).last()); mark("green"); await wait(200);
  await go(600, 220, 500); await wait(7500); mark("greenEnd"); // links turn green at the next poll

  mark("shell");
  await click(id("rf__node-l1"), { button: "right" }); await wait(350);
  await click(lab.getByRole("menuitem", { name: "Shell", exact: true }), { ms: 450 }); await wait(100);
  await go(610, 190, 500); await wait(1300); mark("term"); // off the links, whose tooltip would cover the canvas
  await page.keyboard.type("ping -c 3 l3", { delay: 55 }); await wait(150);
  await page.keyboard.press("Enter"); await wait(3600); mark("shellEnd");

  // Not shown: open the Validation lens.
  await page.keyboard.press("Control+j"); await wait(700);
  await id("panel-toggle-btn").click(); await wait(500);
  await id("panel-tab-netlab-lenses").click(); await wait(500);
  await lab.getByRole("tablist", { name: "Netlab lens" }).getByRole("tab", { name: /^Validation/ }).click(); await wait(1500);
  await put(330, 760); await wait(1200);

  mark("tests"); await wait(200);
  const run = lab.getByRole("button", { name: "Run all tests" });
  await click(run); await wait(900);
  await run.waitFor({ timeout: 240_000 }); mark("pass"); // the button reads "Running…" meanwhile
  await go(560, 740, 600); await wait(3500);
  if (!(await lab.getByText("Validation passed").first().isVisible())) throw new Error("the lab's tests did not pass");
}

export async function record({ chromium, ffmpeg, code, vsix, executable, workspace, output }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nlui-code-")); // short: it holds a socket
  const user = path.join(profile, "User");
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(path.join(user, "settings.json"), JSON.stringify({ ...SETTINGS, "netlab-ui.executable": executable }));
  fs.writeFileSync(path.join(user, "keybindings.json"), JSON.stringify(KEYS));
  const root = process.getuid?.() === 0 ? ["--no-sandbox"] : [];
  const dirs = [...root, `--user-data-dir=${profile}`, `--extensions-dir=${path.join(profile, "extensions")}`];
  let screen, browser, encoder;
  try {
    execFileSync(code, [...dirs, "--install-extension", vsix], { stdio: ["ignore", "ignore", "pipe"] });
    screen = await startDisplay();
    const port = await freePort();
    spawn(code, [...dirs, "--disable-gpu", "--ozone-platform=x11", `--remote-debugging-port=${port}`,
      `--force-device-scale-factor=${SCALE}`, `--window-size=${WINDOW.width},${WINDOW.height + 60}`, "--window-position=0,0",
      "--skip-welcome", "--skip-release-notes", workspace],
    { env: { ...process.env, DISPLAY: screen.display, WAYLAND_DISPLAY: "" }, stdio: "ignore", detached: true }).unref();
    let page;
    ({ browser, page } = await connect(chromium, port));
    await page.addStyleTag({ content: ".notifications-toasts, .statusbar-item.warning-kind { display: none !important; }" }).catch(() => {});
    const place = await page.evaluate(() => ({ x: screenX, y: screenY, width: innerWidth, height: innerHeight }));
    if (place.width !== WINDOW.width || place.height !== WINDOW.height) {
      throw new Error(`VS Code's window is ${place.width}×${place.height}, expected ${WINDOW.width}×${WINDOW.height}`);
    }

    const video = path.join(output, "take.mkv");
    const marks = {}, pointer = [], clicks = [];
    const now = () => Date.now() / 1000;
    let at = { x: 470, y: 640 };
    const take = {
      mark: (name) => { marks[name] = now(); },
      async put(x, y) { await page.mouse.move(x, y); at = { x, y }; pointer.push({ t: now(), x, y }); },
      async go(x, y, ms = 650) {
        const from = at, start = Date.now();
        for (let p = 0; p < 1;) {
          p = Math.min(1, (Date.now() - start) / ms);
          const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
          await take.put(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
          await sleep(14);
        }
      },
      async click(target, { button = "left", ms } = {}) {
        await target.waitFor();
        const box = await target.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
        await take.go(x, y, ms); await sleep(130);
        clicks.push({ t: now(), x, y });
        await page.mouse.click(x, y, { button, delay: 50 });
      },
    };
    await take.put(at.x, at.y);
    // -copyts keeps x11grab's wall-clock timestamps: they line up with Date.now().
    encoder = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-copyts", "-thread_queue_size", "512",
      "-f", "x11grab", "-draw_mouse", "0", "-framerate", "30", "-video_size", `${WINDOW.width * SCALE}x${WINDOW.height * SCALE}`,
      "-i", `${screen.display}+${place.x * SCALE},${place.y * SCALE}`,
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv420p", video], { stdio: ["pipe", "inherit", "inherit"] });
    const encoded = new Promise((resolve) => encoder.once("exit", resolve));
    await sleep(2000);
    try {
      await play(page, take);
    } catch (error) {
      await page.screenshot({ path: path.join(output, "error.png") }).catch(() => {});
      throw error;
    } finally {
      encoder.stdin.write("q");
      await encoded;
    }
    const start = Number(probe(video).format.start_time);
    const relative = (entry) => ({ ...entry, t: entry.t - start });
    fs.writeFileSync(path.join(output, "take.json"), JSON.stringify({
      window: WINDOW, highlight: take.highlight,
      marks: Object.fromEntries(Object.entries(marks).map(([name, t]) => [name, t - start])),
      pointer: pointer.map(relative), clicks: clicks.map(relative),
    }));
  } finally {
    if (browser) {
      // Quits VS Code (and with it the netlab-ui server the extension started).
      await browser.newBrowserCDPSession().then((cdp) => cdp.send("Browser.close")).catch(() => {});
      await sleep(1500);
    }
    screen?.stop();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}
