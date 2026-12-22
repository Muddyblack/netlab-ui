// The edit: which parts of the recording are shown, for how long, and what the
// captions and camera do meanwhile. Pure, so it can be changed and re-rendered
// (short.sh --edit) without recording again.
//
// Every cut lands on a beat of link-up.mp3 (124 BPM), and the links turn green
// on its drop. Lengths are in beats; the recording is sped up or slowed to fit.

export const FPS = 30;
const BEAT = 60 / 124, DROP = 40, END_CARD = 6.3;
const frames = (seconds) => Math.round(seconds * FPS) / FPS;
const beat = (n) => frames(n * BEAT);

/** `recording`: what record.mjs saved. Times in `marks` are seconds into the recording. */
export function timeline({ marks: m, highlight }) {
  const segments = [], at = {};
  let beats = 0;
  const show = (name, length, from, to, options = {}) => {
    at[name] = beat(beats);
    const duration = frames(beat(beats + length) - at[name]), speed = (to - from) / duration;
    segments.push({ at: at[name], duration, from, speed, ...options,
      ...(options.badge && { badge: `${Number(speed.toFixed(1))}× speed` }) });
    beats += length;
  };
  const hook = Math.max(m.linksGreen + 0.1, m.greenEnd - 5.2);
  show("hook", 8, hook, Math.min(hook + 3.8, m.greenEnd), { hidePointer: true });
  show("open", 3, m.open + 0.1, m.open + 1.45);
  show("pick", 3, m.listed + 0.2, m.listed + 1.8);
  show("canvas", 2, m.canvas + 0.1, m.canvas + 1.1);
  show("link", 8, m.link + 0.2, m.linked);
  show("linked", 4, m.linked, m.linked + 1.95);
  show("deploy", 4, m.deployClick - 1.1, m.deployClick + 0.7);
  show("progress", 7, m.deployClick + 0.7, m.deployDone + 0.35, { badge: true });
  show("wait", 1, Math.max(m.green + 0.3, m.linksGreen - BEAT), m.linksGreen);
  if (beats !== DROP) throw new Error(`The links turn green on beat ${beats}, not on the drop (${DROP})`);
  show("up", 6, m.linksGreen, Math.min(m.linksGreen + 2.9, m.greenEnd));
  show("shell", 6, m.shell, m.shell + 2.8);
  show("terminal", 8, m.term - 0.6, m.shellEnd - 0.2);
  show("tests", 8, m.tests + 0.1, m.pass);
  show("passed", 4, m.pass, m.pass + 1.95);
  const endAt = beat(beats), duration = frames(endAt + END_CARD), swapAt = beat(4);

  // Center and zoom in CSS pixels of the 720×900 window. ramp 0 is a cut.
  const camera = [
    { at: 0, x: 390, y: 520, zoom: 1, ramp: 0 },
    { at: 0.01, x: 340, y: 430, zoom: 1.04, ramp: 4.4 },
    { at: at.open, x: 200, y: 300, zoom: 1.35, ramp: 0 },
    { at: at.pick + 0.9, x: 360, y: 450, zoom: 1, ramp: 0.8 },
    { at: at.link, x: 390, y: 280, zoom: 1.3, ramp: 0 },
    { at: at.linked + 0.35, x: 300, y: 560, zoom: 1.35, ramp: 0.8 },
    { at: at.deploy, x: 260, y: 250, zoom: 1.3, ramp: 0 },
    { at: at.progress, x: 390, y: 450, zoom: 1.1, ramp: 0.7 },
    { at: at.wait, x: 390, y: 480, zoom: 1.12, ramp: 0.45 },
    { at: at.shell, x: 300, y: 600, zoom: 1.12, ramp: 0.6 },
    { at: at.terminal, x: 300, y: 700, zoom: 1.3, ramp: 0.8 },
    { at: at.tests, x: 460, y: 470, zoom: 1.3, ramp: 0 },
    { at: at.passed - 0.6, x: 480, y: 640, zoom: 1.3, ramp: 0.9 },
  ];
  const captions = [
    { at: 0, html: "You know netlab-ui<br><b>as an app</b>" },
    { at: swapAt, html: "Now it’s in<br><b>VS Code too</b>" },
    { at: at.open, html: "Open the sidebar,<br><b>pick a lab</b>" },
    { at: at.link, html: "Draw a link…" },
    { at: at.linked + 0.1, html: "…and the <b>YAML</b><br><b>updates itself</b>" },
    { at: at.deploy, html: "Hit <b>Deploy</b>" },
    { at: at.progress + 0.4, html: "Containers boot,<br><b>OSPF + BGP</b> configured" },
    { at: at.wait, html: "And…" },
    { at: at.up, html: "<b>Lab is up</b>" },
    { at: at.shell, html: "Need a <b>shell</b>?" },
    { at: at.terminal, html: "It opens in<br><b>your terminal</b>" },
    { at: at.tests, html: "Run your <b>tests</b>" },
    { at: at.passed, html: "<b>All green ✓</b>" },
  ];
  return {
    duration, endAt, swapAt, segments, camera, captions,
    highlight: { ...highlight, at: at.linked + 1.1, until: at.deploy },
  };
}
