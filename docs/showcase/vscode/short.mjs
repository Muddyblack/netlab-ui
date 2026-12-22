#!/usr/bin/env node
// The "netlab-ui in VS Code" Short: record VS Code (record.mjs), then edit
// (timeline.mjs), draw every frame (short.html) and add voice and music as
// shorts.mjs does. Run it through short.sh, which prepares everything.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { findFfmpeg } from "../lib/media.mjs";
import { TRACKS, getMoments, probe } from "../music/mix.mjs";
import { ABOUT, VIDEO_FLAGS, audioFilter, findVoice, musicEnvelope, resolution, speak, speakable, validateExport } from "../shorts.mjs";
import { record } from "./record.mjs";
import { FPS, timeline } from "./timeline.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), SHOWCASE = path.dirname(HERE);
const PAGES = 4; // browser pages drawing frames in parallel

function findChrome() {
  if (process.env.SHOWCASE_CHROME) return process.env.SHOWCASE_CHROME;
  return ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome"]
    .map((name) => spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim()).find(Boolean);
}

async function drawFrames(data, directory) {
  const browser = await chromium.launch({
    executablePath: findChrome(),
    args: ["--allow-file-access-from-files", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : [])],
  });
  try {
    const count = Math.round(data.duration * FPS);
    await Promise.all(Array.from({ length: PAGES }, async (_, n) => {
      const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
      await page.goto(pathToFileURL(path.join(HERE, "short.html")).href);
      await page.evaluate((d) => window.__init(d), data);
      await page.evaluate(() => document.fonts.ready);
      for (let i = Math.floor(count * n / PAGES); i < Math.floor(count * (n + 1) / PAGES); i++) {
        await page.evaluate((t) => window.__render(t), i / FPS + 0.0001);
        await page.screenshot({ type: "jpeg", quality: 96, path: path.join(directory, `${String(i).padStart(5, "0")}.jpg`) });
      }
    }));
  } finally {
    await browser.close();
  }
}

function uploadText(music) {
  const track = TRACKS[1];
  return `netlab-ui is now in VS Code | Network labs #Shorts

netlab-ui was already an app. Now it runs in VS Code too: draw your network lab, deploy it, open a shell and run your tests, without leaving the editor.

1. Extension: search "netlab-ui" in VS Code Extensions
https://marketplace.visualstudio.com/items?itemName=Muddyblack.netlab-ui
2. Backend, on the machine that runs your labs: pipx install netlab-ui
(the extension offers to install it if it is missing)

${ABOUT}

#Shorts #vscode #netlab #containerlab #Networking
${music === "moments" ? `\nMusic:\n${track.title} by ${track.artist}\n${track.url}\nLicense: ${track.license}\n${track.mixingCredit}\nAn edited excerpt, faded and reduced in volume.\n` : ""}`;
}

async function main() {
  const args = process.argv.slice(2), options = {};
  for (let i = 0; i < args.length; i++) {
    const name = args[i].replace(/^--/, "");
    if (["edit", "silent", "no-voice"].includes(name)) options[name] = true;
    else if (["work", "output", "music", "code", "vsix", "executable"].includes(name) && args[i + 1]) options[name] = path.resolve(args[++i]);
    else throw new Error(`Unknown option: ${args[i]}`);
  }
  const { work, output } = options, voice = !options["no-voice"];
  const ffmpeg = findFfmpeg(path.join(SHOWCASE, ".cache"));
  if (!ffmpeg) throw new Error("ffmpeg with libx264 is required");
  // Fetched first: a failed download shouldn't cost a recording.
  const music = options.silent ? null : options.music ?? await getMoments(path.join(SHOWCASE, ".cache/music"), process.env.SHOWCASE_MOMENTS);
  const voiceEnv = voice ? findVoice() : null;

  const take = path.join(work, "take.json");
  if (options.edit) {
    if (!fs.existsSync(take)) throw new Error("No recording to edit yet; run without --edit");
  } else {
    console.log("· Recording VS Code (about 90 seconds, plus the deployment)");
    fs.rmSync(take, { force: true });
    await record({ chromium, ffmpeg, code: options.code, vsix: options.vsix, executable: options.executable, workspace: path.join(work, "labs"), output: work });
  }
  const recording = JSON.parse(fs.readFileSync(take, "utf8"));
  const edit = timeline(recording);

  const temp = fs.mkdtempSync(path.join(work, "render-"));
  try {
    const source = path.join(temp, "source"), drawn = path.join(temp, "frames");
    fs.mkdirSync(source); fs.mkdirSync(drawn);
    console.log(`· Drawing ${edit.duration.toFixed(1)}s of video`);
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", path.join(work, "take.mkv"), "-fps_mode", "passthrough", "-q:v", "2", path.join(source, "%05d.jpg")]);
    await drawFrames({ ...edit, window: recording.window, pointer: recording.pointer, clicks: recording.clicks,
      frames: pathToFileURL(source).href, frameCount: fs.readdirSync(source).length }, drawn);

    const input = ["-framerate", String(FPS), "-i", path.join(drawn, "%05d.jpg")], filters = [];
    const lines = voice ? speak(voiceEnv, edit.voice.map((line) => ({ ...line, text: speakable(line.text) })), temp) : [];
    if (music) {
      // Moments has a quiet opening; start where it has picked up (see TRACKS).
      input.push("-ss", String(options.music ? 0 : TRACKS[1].sourceStart), "-t", String(edit.duration), "-i", music);
      const voiceEnd = lines.length ? Math.max(...lines.map((l) => l.at + l.duration)) : edit.duration * 0.6;
      filters.push(`[1:a]asetpts=PTS-STARTPTS,${musicEnvelope(edit.duration, voiceEnd)}${voice ? "[music]" : "[a]"}`);
    }
    for (const line of lines) input.push("-i", line.out);
    if (voice) filters.push(...audioFilter(music ? 2 : 1, lines, Boolean(music), edit.duration));
    filters.push(`[0:v]scale=out_range=tv:out_color_matrix=bt709,setsar=1,fps=${FPS},format=yuv420p,setparams=range=limited[v]`);
    const audible = Boolean(music) || voice, video = path.join(temp, "video.mp4");
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...input, "-filter_complex", filters.join(";"), "-map", "[v]",
      ...(audible ? ["-map", "[a]", "-c:a", "libmp3lame", "-b:a", "256k", "-ar", "48000"] : ["-an"]),
      "-t", String(edit.duration), ...VIDEO_FLAGS, video], { stdio: ["ignore", "ignore", "pipe"] });
    validateExport(probe(video), resolution("1080"), edit.duration, !audible);
    fs.mkdirSync(output, { recursive: true });
    fs.copyFileSync(video, path.join(output, "vscode.mp4"));
    fs.writeFileSync(path.join(output, "vscode.youtube.txt"), uploadText(music && !options.music ? "moments" : null));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  console.log(`· Saved ${path.join(output, "vscode.mp4")}`);
}

main().catch((error) => { console.error(error.stderr?.toString() || error.message); process.exitCode = 1; });
