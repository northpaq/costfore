// Renders scenes 8 and 9 (Built with Kiro) as animated 1920×1080 clips in the app's own look,
// from the real repo: the .kiro tree, the building-linker spec, the deployment steering doc,
// `npm test`, and `npx tsx apps/mcp/scripts/smoke.ts` against the live site.
//   node video/kiro-scenes.mjs            (REFRESH=1 re-runs npm test and the smoke script)
// Timed to the scene 8/9 narration (video/voice/scene-NN.*, else out/audio/scene-NN.aiff).
// Output: video/out/kiro/scene-08.mp4, scene-09.mp4. build.mjs prefers video/kiro/ (your own Kiro recordings).
// Each frame is drawn by the page's render(t) and captured over the DevTools protocol, so no frame is dropped.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";

const ROOT = new URL("./", import.meta.url).pathname;
const REPO = new URL("../", import.meta.url).pathname;
const OUT = `${ROOT}out/kiro/`;
mkdirSync(OUT, { recursive: true });
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FPS = 30;
const LEAD = 0.4; // build.mjs starts each voice 0.4 s into its scene (under the crossfade)
const TAIL = 0.6;
const pad2 = (n) => String(n).padStart(2, "0");
const narration = JSON.parse(readFileSync(`${ROOT}narration.json`, "utf8"));
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
const voiceFile = (n) => ["wav", "m4a", "aiff", "mp3"].map((e) => `${ROOT}voice/scene-${pad2(n)}.${e}`).find(existsSync) ?? `${ROOT}out/audio/scene-${pad2(n)}.aiff`;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------- real data ----------
const DATA = `${OUT}data.json`;
let data = existsSync(DATA) && !process.env.REFRESH ? JSON.parse(readFileSync(DATA, "utf8")) : null;
if (!data) {
  console.log("running npm test and the MCP smoke script against the live site…");
  const test = spawnSync("npm", ["test"], { cwd: REPO, encoding: "utf8" });
  const workspaces = [];
  for (const block of test.stdout.split(/\n> (?=@haunting\/)/).slice(1)) {
    const name = block.match(/^(@haunting\/[\w-]+)/)[1];
    const files = block.match(/Test Files\s+(\d+) passed/)?.[1];
    const t = block.match(/Tests\s+(\d+) passed(?: \| (\d+) skipped)?/);
    workspaces.push({ name, files: Number(files), passed: Number(t[1]), skipped: Number(t[2] ?? 0) });
  }
  if (test.status !== 0) throw new Error("npm test failed; not rendering a test card from a failing run");
  const props = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = `${d}/${f}`; if (f === "node_modules" || f.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.test\.ts$/.test(f)) { const c = (readFileSync(p, "utf8").match(/fc\.assert/g) ?? []).length; if (c) props.push({ file: p.replace(REPO, ""), count: c }); } } };
  walk(`${REPO}packages`); walk(`${REPO}apps`);
  const smoke = spawnSync("npx", ["tsx", "apps/mcp/scripts/smoke.ts"], { cwd: REPO, encoding: "utf8", timeout: 180000 });
  if (smoke.status !== 0) throw new Error(`smoke.ts failed:\n${smoke.stdout}\n${smoke.stderr}`);
  const calls = {};
  for (const line of smoke.stdout.split("\n")) {
    const m = line.match(/^(\S+)(?: \(([^)]*)\))?\s+isError=(\w+) -> (.*)$/);
    if (m) calls[m[2] && !/^\d/.test(m[2]) ? `${m[1]} (${m[2]})` : m[1]] = { took: /^\d/.test(m[2] ?? "") ? m[2] : null, isError: m[3] === "true", result: JSON.parse(m[4]) };
  }
  const tools = smoke.stdout.match(/^tools: (.*)$/m)?.[1];
  data = { at: new Date().toISOString(), workspaces, props, smoke: { tools, calls, raw: smoke.stdout } };
  writeFileSync(DATA, JSON.stringify(data, null, 1));
}
const report = data.smoke.calls.building_report;
if (!report || report.result.rank == null) throw new Error("building_report came back without a rank (the live site's ranking may be warming up). Re-run with REFRESH=1.");

// ---------- shared page ----------
const font = (f) => `file://${REPO}node_modules/@fontsource/${f}`;
const CSS = `
@font-face{font-family:Fell;src:url("${font("im-fell-english/files/im-fell-english-latin-400-normal.woff2")}")}
@font-face{font-family:Fell;font-style:italic;src:url("${font("im-fell-english/files/im-fell-english-latin-400-italic.woff2")}")}
@font-face{font-family:Atk;src:url("${font("atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2")}")}
@font-face{font-family:Atk;font-weight:700;src:url("${font("atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff2")}")}
:root{--plum:#1d1424;--deep:#150e1a;--line:#3a2c44;--bone:#eee4d3;--ash:#ab9fb3;--gold:#e3a34a;--blood:#e86677;--moss:#8fc49a}
*{box-sizing:border-box}
html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:var(--plum);color:var(--bone);font-family:Atk}
body{background:radial-gradient(1400px 900px at 70% -10%,#2b1d35 0,var(--plum) 60%)}
.mono{font-family:"SF Mono",Menlo,monospace}
.kicker{position:absolute;left:110px;top:58px;font-size:26px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold)}
.kicker span{color:var(--ash);letter-spacing:.06em;text-transform:none;margin-left:18px}
.win{position:absolute;left:110px;right:110px;top:120px;bottom:90px;background:var(--deep);border:1px solid var(--line);border-radius:18px;overflow:hidden;box-shadow:0 40px 120px rgba(0,0,0,.45)}
.bar{height:52px;border-bottom:1px solid var(--line);display:flex;align-items:center;padding:0 22px;gap:10px;color:var(--ash);font-size:21px}
.dot{width:14px;height:14px;border-radius:50%;background:#3a2c44}
.bar .t{margin-left:18px}
.foot{position:absolute;left:110px;right:110px;bottom:34px;font-size:20px;color:var(--ash);opacity:.8}
.foot b{color:var(--bone);font-weight:400}
mark{color:inherit;background:linear-gradient(90deg,rgba(227,163,74,.30) var(--p,0%),transparent var(--p,0%));border-radius:3px}
[data-in]{opacity:0}
`;
// render(t): every [data-in] fades/slides in at t, [data-out] fades out; [data-type] types its text; mark[data-sweep] sweeps.
const RUNTIME = `(() => {
const clamp=(x)=>Math.max(0,Math.min(1,x)), ease=(x)=>1-Math.pow(1-clamp(x),3);
const els=[...document.querySelectorAll('[data-in]')], types=[...document.querySelectorAll('[data-type]')], marks=[...document.querySelectorAll('mark[data-sweep]')];
types.forEach(e=>{e.dataset.full=e.textContent;});
const scrollers=[...document.querySelectorAll('[data-scroll]')];
window.render=(t)=>{
  for(const e of els){const a=+e.dataset.in,b=e.dataset.out?+e.dataset.out:1e9,d=+(e.dataset.fade||.45);
    const k=ease((t-a)/d)*(1-ease((t-b)/d)); e.style.opacity=k; e.style.transform='translateY('+((1-ease((t-a)/d))*(+(e.dataset.dy??14)))+'px)';
    e.style.visibility=k<=0.001?'hidden':'visible';}
  for(const e of types){const a=+e.dataset.type,cps=+(e.dataset.cps||38),n=Math.max(0,Math.floor((t-a)*cps));e.textContent=e.dataset.full.slice(0,n);e.classList.toggle('caret',n<e.dataset.full.length&&t>=a);}
  for(const m of marks){const [a,d]=m.dataset.sweep.split(',').map(Number);m.style.setProperty('--p',(ease((t-a)/d)*100).toFixed(1)+'%');}
  for(const s of scrollers){ // keys: "t:px,t:px" eased between stops
    const stops=s.dataset.scroll.split(',').map(x=>x.split(':').map(Number)); let y=stops[0][1];
    for(let i=1;i<stops.length;i++){const [t0,y0]=stops[i-1],[t1,y1]=stops[i]; if(t>=t0) y=y0+(y1-y0)*ease((t-t0)/Math.max(.01,t1-t0));}
    s.style.transform='translateY('+(-y)+'px)';}
};
})();
`;

/** Time (in clip seconds) at which the narration reaches a phrase, by character position. */
function anchors(n, len) {
  const say = narration.find((x) => x.n === n).say;
  return (phrase) => {
    const i = say.indexOf(phrase);
    if (i < 0) throw new Error(`scene ${n}: phrase not in narration: ${phrase}`);
    return LEAD + (i / say.length) * len;
  };
}

/** A markdown source line as an editor line: headings, **bold**, `code`, and highlight targets. */
function mdLine(raw, targets = [], no = "") {
  let s = raw;
  targets.forEach((tg, i) => { if (s.includes(tg.text)) s = s.replace(tg.text, `\u0001${i}\u0002${tg.text}\u0003`); });
  s = esc(s)
    .replace(/`([^`]+)`/g, '<span class="code">$1</span>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<i>$2</i>")
    .replace(/Hostinger/g, '<span class="host">Hostinger</span>')
    .replace(/\u0001(\d+)\u0002/g, (_, i) => `<mark data-sweep="${targets[i].at.toFixed(2)},${targets[i].dur}">`)
    .replace(/\u0003/g, "</mark>");
  const cls = /^#/.test(raw) ? "h" : /^- /.test(raw) ? "li" : "";
  return `<div class="ln ${cls}"><span class="no">${no}</span>${s || "&nbsp;"}</div>`;
}

// ---------- scene 8: specs and steering ----------
function scene8(len) {
  const at = anchors(8, len);
  const tA = at("I built"), tSix = at("Six specs"), tB = at("The specs changed"), tGeo = at("Geosearch reports"), tRule = at("So the rule");
  const tC = at("Steering docs"), tD = at("And about sixty"), END = LEAD + len + TAIL;

  // The real .kiro tree.
  const kiro = `${REPO}.kiro/`;
  const ls = (d) => readdirSync(`${kiro}${d}`).filter((f) => !f.startsWith(".")).sort();
  const specs = ls("specs"), steering = ls("steering").filter((f) => f.endsWith(".md"));
  const tree = [];
  const node = (depth, name, { dim = "", key = "", inAt }) => tree.push({ depth, name, dim, key, inAt });
  node(0, ".kiro/", { inAt: tA + 0.1 });
  node(1, "hooks/", { dim: ls("hooks").join(" "), inAt: tA + 0.3 });
  node(1, "settings/", { dim: ls("settings").join(" "), inAt: tA + 0.45 });
  node(1, "skills/", { dim: ls("skills").join(" "), inAt: tA + 0.6 });
  node(1, "specs/", { inAt: tSix - 0.2 });
  specs.forEach((s, i) => node(2, `${s}/`, { dim: ["requirements", "design", "tasks"].filter((f) => existsSync(`${kiro}specs/${s}/${f}.md`)).join(" · "), key: `spec-${s}`, inAt: tSix + 0.15 + i * 0.28 }));
  node(1, "steering/", { inAt: tSix + 0.2 + specs.length * 0.28 });
  steering.forEach((s, i) => node(2, s, { key: `steer-${s}`, inAt: tSix + 0.35 + specs.length * 0.28 + i * 0.18 }));

  // Highlights in the tree follow the pane being shown.
  const hiSpan = { "spec-building-linker": [tB, tC], "steer-deployment.md": [tC, tD] };
  const treeHtml = tree
    .map((t) => {
      const hi = hiSpan[t.key];
      return `<div class="tn d${t.depth}" data-in="${t.inAt.toFixed(2)}" data-dy="6"><span class="${t.name.endsWith("/") ? "dir" : "file"}">${esc(t.name)}</span>${t.dim ? `<span class="dim">${esc(t.dim)}</span>` : ""}${hi ? `<span class="hi" data-in="${hi[0].toFixed(2)}" data-out="${hi[1].toFixed(2)}" data-dy="0"></span>` : ""}</div>`;
    })
    .join("");

  // Pane A: the counts.
  const counts = (s) => s.map((x) => ls(`specs/${x}`).length);
  const paneA = `<div class="pane" data-in="${(tA + 0.2).toFixed(2)}" data-out="${(tB - 0.25).toFixed(2)}" data-dy="0">
    <div class="big" data-in="${(tA + 0.3).toFixed(2)}">Spec first.</div>
    <div class="stat" data-in="${(tSix + 0.1).toFixed(2)}"><b>${specs.length}</b> specs<span>${counts(specs).every((c) => c === 3) ? "each with requirements, design and tasks" : ""}</span></div>
    <div class="stat" data-in="${(tSix + 1.6).toFixed(2)}"><b>${steering.length}</b> steering docs<span>${steering.map((s) => s.replace(".md", "")).join(" · ")}</span></div>
    <div class="stat" data-in="${(tSix + 2.6).toFixed(2)}"><b>${ls("hooks").length}</b> hook<span>tests run on save</span></div>
  </div>`;

  // Pane B: building-linker/requirements.md around the confidence finding.
  const req = readFileSync(`${kiro}specs/building-linker/requirements.md`, "utf8").split("\n");
  const ci = req.findIndex((l) => l.includes("Confidence is not a usable ranking signal"));
  if (ci < 0) throw new Error("the confidence passage moved out of building-linker/requirements.md");
  const bFrom = Math.max(0, ci - 3), bTo = Math.min(req.length, ci + 7);
  const sent = (re) => req[ci].match(re)?.[0];
  const geoSentence = sent(/Address queries return[^.]*\./);
  const ruleSentence = sent(/So criterion[^.]*\./);
  const targets = [
    { text: "**Confidence is not a usable ranking signal.**", at: tB + 0.6, dur: 1.2 },
    geoSentence && { text: geoSentence, at: tGeo, dur: 2.4 },
    ruleSentence && { text: ruleSentence, at: tRule, dur: 2.8 },
  ].filter(Boolean);
  const paneB = `<div class="pane ed" data-in="${tB.toFixed(2)}" data-out="${(tC - 0.25).toFixed(2)}" data-dy="0">
    <div class="tab">.kiro/specs/building-linker/<b>requirements.md</b></div>
    <div class="code-body"><div class="src">${req.slice(bFrom, bTo).map((l, i) => mdLine(l, targets, bFrom + i + 1)).join("")}</div></div></div>`;

  // Pane C: steering/deployment.md, the Hostinger build-environment section.
  const dep = readFileSync(`${kiro}steering/deployment.md`, "utf8").split("\n");
  const ds = dep.findIndex((l) => /^## Build environment quirks/.test(l));
  const de = dep.findIndex((l, i) => i > ds && /^## /.test(l));
  if (ds < 0) throw new Error("deployment.md has no 'Build environment quirks' section");
  const depLines = dep.slice(ds, de).filter((l, i, a) => !(l === "" && a[i - 1] === ""));
  const glibc = depLines.join("\n").match(/Hostinger's build servers have glibc[^.]*\./)?.[0];
  const stream = depLines.join("\n").match(/\*\*No streaming to browsers\.\*\*/)?.[0];
  const dTargets = [glibc && { text: glibc, at: tC + 0.9, dur: 2.2 }, stream && { text: stream, at: tC + 3.4, dur: 1.0 }].filter(Boolean);
  const paneC = `<div class="pane ed" data-in="${tC.toFixed(2)}" data-out="${(tD - 0.25).toFixed(2)}" data-dy="0">
    <div class="tab">.kiro/steering/<b>deployment.md</b></div>
    <div class="code-body small"><div class="src">${depLines.map((l, i) => mdLine(l, dTargets, ds + i + 1)).join("")}</div></div></div>`;

  // Pane D: npm test, then the property-test card.
  const ws = data.workspaces;
  const passed = ws.reduce((a, w) => a + w.passed, 0), skipped = ws.reduce((a, w) => a + w.skipped, 0), files = ws.reduce((a, w) => a + w.files, 0);
  const props = data.props.reduce((a, p) => a + p.count, 0);
  const groups = [
    ["neighborhood ranking", /ranking/],
    ["address matching", /geosearch|street|identifiers/],
    ["records & dossier", /dossier|socrata/],
    ["AI summary checker", /summary/],
    ["storage & web", /store|apps\/web/],
  ].map(([label, re]) => [label, data.props.filter((p) => re.test(p.file)).reduce((a, p) => a + p.count, 0)]).filter(([, c]) => c);
  const term = ws.map((w, i) => `<div class="tl" data-in="${(tD + 0.25 + i * 0.22).toFixed(2)}" data-dy="4"><span class="ok">✓</span> ${esc(w.name)}<span class="r">${w.files} files · <b>${w.passed} passed</b>${w.skipped ? ` · ${w.skipped} skipped (live DB)` : ""}</span></div>`).join("");
  const gmax = Math.max(...groups.map(([, c]) => c));
  const paneD = `<div class="pane" data-in="${tD.toFixed(2)}" data-dy="0">
    <div class="term"><div class="tl prompt" data-in="${tD.toFixed(2)}" data-dy="0">$ <span data-type="${(tD + 0.05).toFixed(2)}" data-cps="30">npm test</span></div>${term}</div>
    <div class="card" data-in="${(tD + 1.9).toFixed(2)}">
      <div class="cbig"><b>${passed}</b> tests passing<span>${files} files${skipped ? ` · ${skipped} skipped without a live database` : ""}</span></div>
      <div class="cprop"><b>${props}</b> property-based tests <span class="mono">fast-check</span></div>
      ${groups.map(([l, c], i) => `<div class="g" data-in="${(tD + 2.5 + i * 0.25).toFixed(2)}" data-dy="4"><span class="gl">${l}</span><span class="gb" style="width:${Math.round((c / gmax) * 420)}px"></span><span class="gc">${c}</span></div>`).join("")}
    </div></div>`;

  return {
    end: END,
    html: `<style>${CSS}
.side{position:absolute;left:0;top:52px;bottom:0;width:620px;border-right:1px solid var(--line);padding:26px 0 0 0;font-size:23px}
.tn{position:relative;height:40px;line-height:40px;white-space:nowrap;overflow:hidden;padding-left:30px}
.tn.d1{padding-left:58px}.tn.d2{padding-left:88px}
.dir{color:var(--bone)} .file{color:var(--bone)} .dim{color:var(--ash);opacity:.75;margin-left:14px;font-size:18px}
.tn .hi{position:absolute;inset:2px 0 2px 0;background:rgba(227,163,74,.14);border-left:4px solid var(--gold)}
.main{position:absolute;left:620px;right:0;top:52px;bottom:0}
.pane{position:absolute;inset:0;padding:44px 64px}
.big{font-family:Fell;font-size:120px;line-height:1;margin:30px 0 60px}
.stat{font-size:40px;margin:0 0 34px}.stat b{font-family:Fell;font-weight:400;font-size:64px;color:var(--gold);margin-right:14px}
.stat span{display:block;font-size:26px;color:var(--ash);margin-top:6px}
.ed{padding:0}.tab{height:56px;line-height:56px;padding:0 34px;border-bottom:1px solid var(--line);font-size:22px;color:var(--ash);font-family:"SF Mono",Menlo,monospace}.tab b{color:var(--bone);font-weight:400}
.code-body{position:absolute;top:56px;left:0;right:0;bottom:0;display:flex;padding:26px 50px 0 0;font-family:"SF Mono",Menlo,monospace;font-size:24.5px;line-height:1.62}
.code-body.small{font-size:21px;line-height:1.55}
.src{flex:1;min-width:0}.ln{position:relative;white-space:pre-wrap;color:#d9cfc0;min-height:1.6em;padding-left:96px}.ln .no{position:absolute;left:0;width:72px;text-align:right;color:#5d4d68}.ln.h{color:var(--gold)}
.ln b{color:var(--bone);font-weight:700}.ln i{color:var(--bone)}.code{color:var(--moss)}.host{color:var(--gold)}
.term{font-family:"SF Mono",Menlo,monospace;font-size:23px;line-height:1.8;color:#d9cfc0;margin-bottom:24px}
.tl .ok{color:var(--moss);margin-right:8px}.tl .r{float:right;color:var(--ash)}.tl .r b{color:var(--moss);font-weight:400}.prompt{color:var(--gold)}
.caret::after{content:"▍";color:var(--gold)}
.card{border:1px solid var(--line);background:rgba(255,255,255,.02);border-radius:14px;padding:22px 34px 18px}
.cbig{font-size:36px}.cbig b{font-family:Fell;font-weight:400;font-size:72px;color:var(--moss);margin-right:12px}.cbig span{display:block;font-size:22px;color:var(--ash)}
.cprop{font-size:30px;margin:14px 0 10px}.cprop b{font-family:Fell;font-weight:400;font-size:52px;color:var(--gold);margin-right:10px}.cprop .mono{font-size:20px;color:var(--ash);margin-left:10px}
.g{display:flex;align-items:center;height:34px;font-size:21px}.gl{width:300px;color:var(--ash)}.gb{height:12px;background:var(--gold);border-radius:6px;opacity:.85}.gc{margin-left:14px;color:var(--bone)}
</style>
<div class="kicker" data-in="0.1" data-dy="0">Built with Kiro<span>specs and steering</span></div>
<div class="win" data-in="0" data-dy="10"><div class="bar"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span class="t mono">haunting-report</span></div>
<div class="side">${treeHtml}</div><div class="main">${paneA}${paneB}${paneC}${paneD}</div></div>
<div class="foot" data-in="0.3" data-dy="0">From the repo: <b>.kiro/</b>, <b>building-linker/requirements.md</b>, <b>steering/deployment.md</b>, <b>npm test</b> (${data.at.slice(0, 10)})</div>
<script>${RUNTIME}</script>`,
  };
}

// ---------- scene 9: the MCP server ----------
function scene9(len) {
  const at = anchors(9, len);
  const t0 = at("The app"), tFind = at("find any"), tRead = at("read its record"), tRank = at("rank its"), tKeys = at("No keys"), END = LEAD + len + TAIL;
  const c = data.smoke.calls;
  const fb = c.find_building.result, rep = c.building_report, top = c.neighborhood_most_haunted.result;
  const json = (o) => esc(JSON.stringify(o, null, 1).replace(/\n\s*/g, " "));
  const prompt = "Find 1248 St Marks Ave, Brooklyn. Read its record, and rank its neighbors.";
  const typeAt = t0 + 0.2, typeCps = Math.max(30, prompt.length / Math.max(1.2, tFind - typeAt - 0.6));
  const call = (name, args, inAt, body, took) => `<div class="call" data-in="${inAt.toFixed(2)}">
      <div class="ch"><span class="tool">⚙ ${name}</span><span class="args mono">${json(args)}</span>${took ? `<span class="took">${esc(took)}</span>` : ""}</div>
      <div class="res mono" data-in="${(inAt + 0.45).toFixed(2)}" data-dy="4">${body}</div></div>`;
  const items = [];
  items.push({ at: typeAt, html: `<div class="user" data-in="${(typeAt - 0.15).toFixed(2)}"><span data-type="${typeAt.toFixed(2)}" data-cps="${typeCps.toFixed(1)}">${esc(prompt)}</span></div>` });
  items.push({ at: tFind, html: call("find_building", { address: "1248 St Marks Ave, Brooklyn" }, tFind, `<span class="k">bbl</span> ${fb.bbl} · <span class="k">bin</span> ${fb.bin}<br>${esc(fb.label)}`) });
  const secs = Object.entries(rep.result.sections).map(([k, v]) => `<span class="${v === "ok" ? "okc" : "bad"}">${k}</span>`).join(" ");
  items.push({ at: tRead, html: call("building_report", { bbl: fb.bbl, bin: fb.bin, include_summary: true }, tRead, `<span class="k">rank</span> <b>${rep.result.rank}</b> in its neighborhood · <span class="k">summary</span> ${rep.result.summarySentences} checked sentences<br><span class="k">sections</span> ${secs}`, rep.took) });
  items.push({ at: tRank, html: call("neighborhood_most_haunted", { nta_code: "bk0802", limit: 3 }, tRank, top.map((x) => esc(x).replace(/^(\d+)\./, '<b>$1.</b>')).join("<br>")) });
  const mcp = readFileSync(`${REPO}.kiro/settings/mcp.json`, "utf8");
  const mcpHtml = esc(mcp).replace(/("env": \{\})/, `<mark data-sweep="${(tKeys + 0.2).toFixed(2)},0.8">$1</mark>`);
  items.push({ at: tKeys, html: `<div class="cfg" data-in="${tKeys.toFixed(2)}"><div class="cfgh mono">.kiro/settings/mcp.json</div><pre class="mono">${mcpHtml}</pre><div class="nokeys">No API keys. It reads the live site's public API.</div></div>` });

  return {
    end: END,
    items,
    html: `<style>${CSS}
.chat{position:absolute;left:0;right:0;top:52px;bottom:0;overflow:hidden}
.feed{position:absolute;left:0;right:0;top:0;padding:40px 90px 60px}
.user{margin-left:auto;max-width:1150px;width:fit-content;background:#2b1d35;border:1px solid var(--line);border-radius:22px 22px 6px 22px;padding:22px 30px;font-size:32px;margin-bottom:34px;min-height:84px}
.call{border:1px solid var(--line);border-radius:14px;margin:0 0 22px;overflow:hidden;background:rgba(255,255,255,.015)}
.ch{display:flex;align-items:baseline;gap:20px;padding:16px 24px;border-bottom:1px solid var(--line);font-size:25px}
.tool{color:var(--gold);white-space:nowrap}.args{color:var(--ash);font-size:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}.took{color:var(--moss);font-size:19px;white-space:nowrap}
.res{padding:16px 24px;font-size:22px;line-height:1.65;color:#d9cfc0}.res b{color:var(--bone)}.k{color:var(--ash)}
.okc{color:var(--moss)}.okc::before{content:"✓ "}.bad{color:var(--blood)}
.cfg{display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:0 36px;align-items:center;border:1px solid var(--line);border-radius:14px;padding:18px 26px}
.cfgh{grid-column:1/3;color:var(--ash);font-size:19px;margin-bottom:4px}
.cfg pre{margin:0;font-size:16px;line-height:1.45;color:#d9cfc0;white-space:pre-wrap}
.nokeys{font-family:Fell;font-size:42px;line-height:1.15;color:var(--bone)}
.caret::after{content:"▍";color:var(--gold)}
</style>
<div class="kicker" data-in="0.1" data-dy="0">Built with Kiro<span>its own MCP server</span></div>
<div class="win" data-in="0" data-dy="10"><div class="bar"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span class="t">chat · <span class="mono">haunting-report</span> MCP tools: ${esc(data.smoke.tools ?? "")}</span></div>
<div class="chat"><div class="feed" id="feed">${items.map((i) => i.html).join("")}</div></div></div>
<div class="foot" data-in="0.3" data-dy="0">Tool calls and results: <b>npx tsx apps/mcp/scripts/smoke.ts</b> against the live site (${data.at.slice(0, 10)})</div>
<script>${RUNTIME}</script>`,
  };
}

// ---------- capture ----------
const chrome = spawn(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--remote-debugging-port=9341", "--user-data-dir=/tmp/chrome-kiro-scenes", "--window-size=1920,1080", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tab;
for (let i = 0; i < 40 && !tab; i++) { await sleep(400); try { tab = (await (await fetch("http://127.0.0.1:9341/json")).json()).find((t) => t.type === "page"); } catch {} }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d.error); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await send("Page.enable");

for (const [n, make] of [[8, scene8], [9, scene9]]) {
  const len = dur(voiceFile(n));
  const s = make(len);
  const page = `${OUT}scene-${pad2(n)}.html`;
  writeFileSync(page, `<!doctype html><meta charset="utf-8">${s.html}`);
  await send("Page.navigate", { url: `file://${page}` });
  for (let i = 0; i < 100 && (await js("document.readyState")) !== "complete"; i++) await sleep(100);
  await js("document.fonts.ready.then(() => document.fonts.size)");
  if (s.items) {
    // Scene 9: scroll the chat so the newest message stays in view, eased at each message.
    const stops = await js(`(() => { const f = document.getElementById("feed"), view = f.parentElement.clientHeight;
      const ts = ${JSON.stringify(s.items.map((i) => i.at))}; let last = 0, out = ["0:0"];
      [...f.children].forEach((el, k) => { const need = Math.max(0, el.offsetTop + el.offsetHeight + 40 - view); if (need > last) { out.push((ts[k] - 0.1).toFixed(2) + ":" + last, (ts[k] + 0.7).toFixed(2) + ":" + need); last = need; } });
      f.dataset.scroll = out.join(","); return f.dataset.scroll; })()`);
    console.log(`scene 09 chat scroll stops ${stops}`);
  }
  await js(RUNTIME_RELOAD());
  const dir = `${OUT}frames-${pad2(n)}/`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = Math.ceil(s.end * FPS);
  for (let f = 0; f < frames; f++) {
    await js(`render(${(f / FPS).toFixed(4)})`);
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(`${dir}${String(f).padStart(6, "0")}.jpg`, Buffer.from(shot.data, "base64"));
  }
  const mp4 = `${OUT}scene-${pad2(n)}.mp4`;
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-framerate", String(FPS), "-i", `${dir}%06d.jpg`, "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-r", String(FPS), mp4]);
  rmSync(dir, { recursive: true, force: true });
  console.log(`scene ${pad2(n)}  ${s.end.toFixed(1)} s (narration ${len.toFixed(1)} s, ${voiceFile(n).includes("/voice/") ? "your voice" : "draft macOS voice"})  ${mp4.replace(ROOT, "video/")}`);
}
ws.close();
chrome.kill();

// The runtime collects [data-scroll] elements at load, so re-run it after scene 9 sets its scroll stops.
function RUNTIME_RELOAD() { return RUNTIME; }
