// Records the app scenes of the demo (docs/DEMO_SCRIPT.md, scenes 1–7 and 10) from the live site, as 1920×1080 frames.
// Drives Chrome through the DevTools protocol, draws a visible cursor, and paces each scene to its narration.
// Usage: node video/record.mjs   (warm the cache first: see docs/DEMO_SCRIPT.md)
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";

const SITE = process.env.SITE ?? "https://perky-mediumvioletred-giraffe-73.hostingersite.com";
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const OUT = new URL("./out/", import.meta.url).pathname;
const FRAMES = `${OUT}frames/`;
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });

const narration = JSON.parse(readFileSync(new URL("./narration.json", import.meta.url), "utf8"));
// Scene length follows your narration (video/voice/scene-NN.*, from clean-voice.mjs), else the draft macOS voice.
const VOICE = new URL("./voice/", import.meta.url).pathname;
const voiceFile = (n) => {
  const nn = String(n).padStart(2, "0");
  return ["wav", "m4a", "aiff", "mp3"].map((e) => `${VOICE}scene-${nn}.${e}`).find((f) => existsSync(f)) ?? `${OUT}audio/scene-${nn}.aiff`;
};
const lens = new Map();
const audioLen = (n) => {
  if (!lens.has(n)) lens.set(n, Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", voiceFile(n)]).toString()));
  return lens.get(n);
};

// ---------- Chrome ----------
const chrome = spawn(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=9340", "--user-data-dir=/tmp/chrome-video", "--window-size=1920,1080", "about:blank"], { stdio: "ignore" });
let tab;
for (let i = 0; i < 40 && !tab; i++) {
  await sleep(500);
  try { tab = (await (await fetch("http://127.0.0.1:9340/json")).json()).find((t) => t.type === "page"); } catch {}
}
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const frames = []; // { file, t }
ws.onmessage = async (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d.error); pending.delete(d.id); return; }
  if (d.method === "Page.screencastFrame") {
    const file = `${FRAMES}${String(frames.length).padStart(6, "0")}.jpg`;
    writeFileSync(file, Buffer.from(d.params.data, "base64"));
    frames.push({ file, t: Date.now() / 1000 });
    send("Page.screencastFrameAck", { sessionId: d.params.sessionId });
  }
};
function send(method, params = {}) { return new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }); }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
const js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;

// 1600×900 CSS pixels at 1.2× → 1920×1080 frames, so text reads like a 120% browser zoom.
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1.2, mobile: false });
await send("Page.enable");
// The demo cursor and smooth anchor scrolling, on every page.
await send("Page.addScriptToEvaluateOnNewDocument", {
  source: `addEventListener("DOMContentLoaded", () => {
    const s = document.createElement("style");
    s.textContent = "#democursor{position:fixed;z-index:99999;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:2px solid #e3a34a;background:rgba(227,163,74,.18);box-shadow:0 0 0 4px rgba(29,20,36,.55);pointer-events:none;transition:transform .55s cubic-bezier(.3,.7,.2,1)}#democursor.click{animation:dc .35s ease-out}@keyframes dc{50%{box-shadow:0 0 0 14px rgba(227,163,74,.25)}}";
    document.head.appendChild(s);
    const c = document.createElement("div"); c.id = "democursor";
    const p = JSON.parse(sessionStorage.getItem("dc") || "[800,450]");
    c.style.transform = "translate(" + p[0] + "px," + p[1] + "px)";
    document.body.appendChild(c);
  });`,
});

async function go(url) {
  await send("Page.navigate", { url: url.startsWith("http") ? url : SITE + url });
  await waitFor("document.readyState === 'complete'");
  await sleep(300);
}
async function waitFor(cond, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(`!!(${cond})`)) return true; await sleep(150); }
  console.warn("timed out waiting for", cond);
  return false;
}
/** Glide the cursor to an element's center; optionally click it with a real mouse event. */
async function point(selector, { click = false, dwell = 350 } = {}) {
  const box = await js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 60), r.top + r.height / 2]; })()`);
  if (!box) { console.warn("missing", selector); return; }
  await js(`(() => { const c = document.getElementById("democursor"); if (c) c.style.transform = "translate(${box[0]}px,${box[1]}px)"; sessionStorage.setItem("dc", "[${box[0]},${box[1]}]"); })()`);
  await sleep(650);
  if (click) {
    await js(`document.getElementById("democursor")?.classList.add("click")`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: box[0], y: box[1], button: "left", clickCount: 1 });
  }
  await sleep(dwell);
}
async function scrollToEl(selector, offset = 24) {
  await js(`window.scrollTo({ top: document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top + scrollY - ${offset}, behavior: "smooth" })`);
  await sleep(1100);
}
async function scrollBy(px, ms = 1200) { await js(`window.scrollBy({ top: ${px}, behavior: "smooth" })`); await sleep(ms); }
async function type(text, delay = 55) { for (const ch of text) { await send("Input.insertText", { text: ch }); await sleep(delay); } }
const replayPlanchette = () => js(`(() => { const p = document.querySelector(".board .planchette"); if (!p) return; p.style.animation = "none"; p.getBoundingClientRect(); p.style.animation = ""; })()`);

// ---------- scenes ----------
const marks = [];
async function scene(n, fn) {
  const start = Date.now();
  marks.push({ n, t: start / 1000 });
  await fn();
  const target = (audioLen(n) + 0.7) * 1000;
  const left = target - (Date.now() - start);
  if (left > 0) await sleep(left);
  console.log(`scene ${n}: ${((Date.now() - start) / 1000).toFixed(1)} s (narration ${audioLen(n).toFixed(1)} s, ${voiceFile(n).includes("/voice/") ? "your voice" : "draft macOS voice"})`);
}

await go("/");
await send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
await sleep(800);

await scene(1, async () => {
  await sleep(5500);
  await scrollBy(560, 2500);
  await sleep(3500);
  await js(`window.scrollTo({ top: 0, behavior: "smooth" })`);
  await sleep(1500);
});

await scene(2, async () => {
  await point(".search input", { click: true, dwell: 200 });
  await type("1248 St Marks Ave, Brooklyn");
  await point(".search button", { click: true, dwell: 100 });
  await waitFor("location.pathname.startsWith('/building/') && document.querySelector('.board')");
  await sleep(600);
});

await scene(3, async () => {
  await scrollToEl("#section-ranking", 8);
  await replayPlanchette();
  await sleep(3200);
  await point(".rank-line", { dwell: 2500 });
  await scrollBy(300, 1500);
  await point(".figures li.c", { dwell: 2200 });
});

await scene(4, async () => {
  await waitFor("document.querySelector('#section-reading li')");
  await scrollToEl("#section-reading", 20);
  await sleep(4200);
  await point("#section-reading li:nth-child(2) .cite a", { click: true, dwell: 1500 });
});

await scene(5, async () => {
  await waitFor("document.querySelector('#section-violations .figures')");
  await scrollToEl("#section-violations", 20);
  await point("#section-violations .figures li.c", { dwell: 2600 });
  await point("#section-violations .more", { click: true, dwell: 600 });
  await scrollBy(520, 1800);
  await scrollBy(520, 1800);
  await scrollToEl("#section-complaints", 20);
  await point("#section-complaints .tally li:first-child", { dwell: 1500 });
});

await scene(6, async () => {
  await js(`window.scrollTo({ top: 0, behavior: "smooth" })`);
  await sleep(900);
  await scrollToEl("#section-ranking", 8);
  await point(".rank-line a", { click: true, dwell: 100 });
  await waitFor("location.pathname.startsWith('/neighborhood/') && document.querySelector('.ledger')");
  await sleep(1600);
  await point(".ledger tbody tr:first-child .addr a", { click: true, dwell: 100 });
  await waitFor("location.pathname.startsWith('/building/') && document.querySelector('.board')");
  await scrollToEl("#section-ranking", 8);
  await replayPlanchette();
  await sleep(1400);
});

await scene(7, async () => {
  await go("/");
  await point(".examples li:nth-child(2) a", { click: true, dwell: 100 });
  await waitFor("location.pathname.startsWith('/building/1015500031')");
  await waitFor("document.querySelector('.notice')");
  await scrollToEl(".notice", 120);
  await point(".notice b", { dwell: 1000 });
});

await scene(10, async () => {
  await go("/");
  await point(".brand", { dwell: 1200 });
});

marks.push({ n: "end", t: Date.now() / 1000 });
await send("Page.stopScreencast");
await sleep(400);
writeFileSync(`${OUT}frames.json`, JSON.stringify({ frames, marks }));
console.log(`${frames.length} frames`);
ws.close();
chrome.kill();
