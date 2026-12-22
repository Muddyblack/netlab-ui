// The edit: which parts of the recording are shown, for how long, and what the
// captions, camera and voice do meanwhile. Pure, so it can be changed and
// re-rendered (short.sh --edit) without recording again.

export const FPS = 30;
const frames = (seconds) => Math.round(seconds * FPS) / FPS;

/** `recording`: what record.mjs saved. Times in `marks` are seconds into the recording. */
export function timeline({ marks: m, highlight }) {
  const segments = [], at = {};
  let now = 0;
  const show = (name, from, to, { speed = 1, ...rest } = {}) => {
    const duration = frames((to - from) / speed);
    at[name] = now;
    segments.push({ at: now, duration, from, speed, ...rest });
    now = frames(now + duration);
  };
  show("hook", m.greenEnd - 5.2, m.greenEnd - 0.6, { hidePointer: true });
  show("open", m.open + 0.1, m.open + 1.45);
  show("pick", m.listed + 0.2, m.listed + 1.8);
  show("canvas", m.canvas - 0.1, m.canvas + 1.2);
  show("link", m.link + 0.2, m.linked + 2.3, { speed: 1.05 });
  show("deploy", m.deployClick - 0.9, m.deployClick + 0.7);
  show("progress", m.deployClick + 0.7, m.deployDone + 0.5, { speed: 2.5, badge: "2.5× speed" });
  show("up", m.green + 1.3, m.green + 4);
  show("shell", m.shell, m.shell + 2.5);
  show("terminal", m.term - 0.6, m.shellEnd - 0.2, { speed: 1.12 });
  show("tests", m.tests + 0.1, m.pass + 2.4, { speed: 1.12 });
  const endAt = now, duration = frames(endAt + 6);
  const swapAt = 2.05;
  const linkedAt = at.link + (m.linked - m.link - 0.2) / 1.05;
  const passAt = at.tests + (m.pass - m.tests) / 1.12;

  // Center and zoom in CSS pixels of the 720×900 window. ramp 0 is a cut.
  const camera = [
    { at: 0, x: 390, y: 520, zoom: 1, ramp: 0 },
    { at: 0.01, x: 340, y: 430, zoom: 1.04, ramp: 4.4 },
    { at: at.open, x: 200, y: 300, zoom: 1.35, ramp: 0 },
    { at: at.pick + 0.9, x: 360, y: 450, zoom: 1, ramp: 0.8 },
    { at: at.link, x: 390, y: 280, zoom: 1.3, ramp: 0 },
    { at: linkedAt + 0.35, x: 300, y: 560, zoom: 1.35, ramp: 0.8 },
    { at: at.deploy, x: 260, y: 250, zoom: 1.3, ramp: 0 },
    { at: at.progress, x: 390, y: 450, zoom: 1.1, ramp: 0.7 },
    { at: at.up, x: 390, y: 480, zoom: 1.12, ramp: 0.6 },
    { at: at.shell, x: 300, y: 600, zoom: 1.12, ramp: 0.6 },
    { at: at.terminal, x: 300, y: 700, zoom: 1.3, ramp: 0.8 },
    { at: at.tests, x: 460, y: 470, zoom: 1.3, ramp: 0 },
    { at: at.tests + 2.6, x: 480, y: 640, zoom: 1.3, ramp: 0.9 },
  ];
  const captions = [
    { at: 0, html: "You know netlab-ui<br><b>as an app</b>" },
    { at: swapAt, html: "Now it’s in<br><b>VS Code too</b>" },
    { at: at.open, html: "Open the sidebar,<br><b>pick a lab</b>" },
    { at: at.link, html: "Draw a link…" },
    { at: linkedAt + 0.1, html: "…and the <b>YAML</b><br><b>updates itself</b>" },
    { at: at.deploy, html: "Hit <b>Deploy</b>" },
    { at: at.progress + 0.4, html: "Containers boot,<br><b>OSPF + BGP</b> configured" },
    { at: at.up, html: "<b>Lab is up</b>" },
    { at: at.shell, html: "Need a <b>shell</b>?" },
    { at: at.terminal, html: "It opens in<br><b>your terminal</b>" },
    { at: at.tests, html: "Run your <b>tests</b>" },
    { at: passAt, html: "<b>All green ✓</b>" },
  ];
  const voice = [
    { at: 0.15, text: "You know netlab-ui as an app." },
    { at: swapAt + 0.05, text: "Now, it's in VS Code too." },
    { at: at.open + 0.05, text: "Open the sidebar, and pick a lab." },
    { at: at.link + 0.1, text: "It's a live canvas. Draw a link, and the YAML updates itself." },
    { at: at.deploy + 0.1, text: "Hit deploy. The containers boot, and OSPF and BGP get configured for you." },
    { at: at.shell + 0.1, text: "Need a shell? It opens in your VS Code terminal." },
    { at: at.tests + 0.2, text: "Then run your tests. All green." },
    { at: endAt + 0.3, text: "Install the extension, and the backend with pip X. Free, and open source." },
  ];
  voice.forEach((line, i) => { line.fit = (voice[i + 1]?.at ?? duration) - line.at - 0.15; });
  return {
    duration, endAt, swapAt, segments, camera, captions, voice,
    highlight: { ...highlight, at: linkedAt + 1.1, until: at.deploy },
  };
}
