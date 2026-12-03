// Cleans your narration: video/voice/raw/scene-NN.{m4a,wav,mp3,aiff} → video/voice/scene-NN.wav
//   node video/clean-voice.mjs        every scene that has a raw take
//   node video/clean-voice.mjs 3      just scene 3
// Trims leading/trailing silence (keeps 0.15 s), cuts rumble below 80 Hz, light noise reduction,
// de-essing, gentle compression, then loudness-matches every scene (two-pass loudnorm to −16 LUFS).
// NR=0 skips the noise reduction (for synthetic voices, which have no room noise).
// Prints each scene's length and the total; warns past 2:50 (the video adds ~1 s per scene).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const ROOT = new URL("./", import.meta.url).pathname;
const RAW = process.env.RAW ?? `${ROOT}voice/raw/`;
const OUT = process.env.OUT ?? `${ROOT}voice/`;
mkdirSync(OUT, { recursive: true });
const narration = JSON.parse(readFileSync(`${ROOT}narration.json`, "utf8"));
const pad2 = (n) => String(n).padStart(2, "0");
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

// Silence threshold −45 dB: below room tone of a typical home mic, above breaths that matter.
const trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15,areverse";
const shape = (process.env.NR === "0" ? "highpass=f=80," : "highpass=f=80,afftdn=nr=10:nf=-50:tn=1,") + "deesser=i=0.4:m=0.5:f=0.5,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=2";

const LN = "I=-16:TP=-1.5:LRA=7";

const only = process.argv[2] ? Number(process.argv[2]) : null;
let total = 0, done = 0;
for (const s of narration) {
  if (only != null && s.n !== only) continue;
  const src = ["m4a", "wav", "mp3", "aiff"].map((e) => `${RAW}scene-${pad2(s.n)}.${e}`).find(existsSync);
  const out = `${OUT}scene-${pad2(s.n)}.wav`;
  if (!src) { console.log(`scene ${pad2(s.n)}  missing ${RAW.replace(ROOT, "video/")}scene-${pad2(s.n)}.m4a`); continue; }
  const pre = `${trim},${shape}`;
  // Pass 1: measure, pass 2: apply linear loudnorm so the voice isn't pumped.
  const log = spawnSync("ffmpeg", ["-hide_banner", "-i", src, "-af", `${pre},loudnorm=${LN}:print_format=json`, "-f", "null", "-"]).stderr.toString();
  const m = JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1));
  const ln = `loudnorm=${LN}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-af", `${pre},${ln}`, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s24le", out]);
  const d = dur(out);
  total += d; done++;
  console.log(`scene ${pad2(s.n)}  ${d.toFixed(1).padStart(5)} s  (raw ${dur(src).toFixed(1)} s)  ${out.replace(ROOT, "video/")}`);
}
if (only == null) {
  console.log(`\n${done} of ${narration.length} scenes, narration total ${mmss(total)} (${total.toFixed(1)} s)`);
  if (total > 170) console.log("WARNING: over 2:50 of narration. The video adds ~1 s per scene, so it may run past 3:00. Read a little faster or re-record the long scenes.");
}
