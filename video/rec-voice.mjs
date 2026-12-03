// Recording prompter for the demo narration.
//   node video/rec-voice.mjs        go through every scene
//   node video/rec-voice.mjs 3      just scene 3
// Shows the line, counts down 3-2-1, records the default mic (ffmpeg avfoundation) until you press Enter,
// and saves video/voice/raw/scene-NN-takeK.m4a. Keep the take you like as video/voice/raw/scene-NN.m4a
// (press k after a take), then run: node video/clean-voice.mjs
// Another mic: MIC=":1" node video/rec-voice.mjs   (list: ffmpeg -f avfoundation -list_devices true -i "")
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const ROOT = new URL("./", import.meta.url).pathname;
const RAW = `${ROOT}voice/raw/`;
mkdirSync(RAW, { recursive: true });
const MIC = process.env.MIC ?? ":default";
const narration = JSON.parse(readFileSync(`${ROOT}narration.json`, "utf8"));
const pad2 = (n) => String(n).padStart(2, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, r));
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
const B = "\x1b[1m", D = "\x1b[2m", Y = "\x1b[33m", R = "\x1b[31m", X = "\x1b[0m";

/** The line, wrapped to the terminal, one sentence per paragraph so it's easy to breathe between them. */
function show(s) {
  const width = Math.min(process.stdout.columns || 80, 90) - 4;
  console.clear();
  console.log(`${D}Scene ${s.n} of ${narration.length}: ${s.title}${X}\n`);
  for (const sentence of s.say.match(/[^.!?]+[.!?]+/g) ?? [s.say]) {
    let line = "";
    for (const w of sentence.trim().split(" ")) {
      if (line && (line + " " + w).length > width) { console.log(`  ${B}${line}${X}`); line = w; }
      else line = line ? `${line} ${w}` : w;
    }
    console.log(`  ${B}${line}${X}\n`);
  }
}

function record(file) {
  const ff = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "avfoundation", "-i", MIC, "-ac", "1", "-ar", "48000", "-c:a", "aac", "-b:a", "256k", file], { stdio: ["pipe", "inherit", "inherit"] });
  return { done: new Promise((r) => ff.on("exit", r)), stop: () => ff.stdin.write("q") };
}

async function take(s) {
  let k = 1;
  while (existsSync(`${RAW}scene-${pad2(s.n)}-take${k}.m4a`)) k++;
  const file = `${RAW}scene-${pad2(s.n)}-take${k}.m4a`;
  show(s);
  for (const c of ["3", "2", "1"]) { process.stdout.write(`${Y}${c}… ${X}`); await sleep(800); }
  const rec = record(file);
  await sleep(250);
  process.stdout.write(`${R}● recording take ${k}${X}  press Enter when you've finished the line `);
  await ask("");
  await sleep(400); // keep the tail of the last word
  rec.stop();
  await rec.done;
  if (!existsSync(file)) { console.log(`${R}Nothing recorded. Allow the terminal to use the microphone (System Settings → Privacy & Security → Microphone).${X}`); return null; }
  console.log(`${D}saved ${file.replace(ROOT, "video/")} (${dur(file).toFixed(1)} s)${X}`);
  return file;
}

async function scene(s) {
  for (;;) {
    const file = await take(s);
    for (;;) {
      const a = (await ask(`[p]lay  [k]eep as scene-${pad2(s.n)}.m4a  [r]etake  [n]ext scene  [q]uit: `)).trim().toLowerCase();
      if (a === "p" && file) execFileSync("afplay", [file], { stdio: "inherit" });
      else if (a === "k" && file) { copyFileSync(file, `${RAW}scene-${pad2(s.n)}.m4a`); console.log(`kept as video/voice/raw/scene-${pad2(s.n)}.m4a`); return true; }
      else if (a === "r") break;
      else if (a === "n") return true;
      else if (a === "q") return false;
    }
  }
}

const only = process.argv[2] ? Number(process.argv[2]) : null;
for (const s of narration.filter((x) => only == null || x.n === only)) if (!(await scene(s))) break;
rl.close();
console.log("\nNext: node video/clean-voice.mjs");
