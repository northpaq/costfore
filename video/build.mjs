// Assembles the demo video from video/out/frames (record.mjs), the narration, the Kiro scenes and a music bed.
//   node video/build.mjs
// Inputs it prefers when present:
//   video/voice/scene-NN.{wav,m4a,aiff,mp3}   your narration (clean-voice.mjs), else the draft macOS voice
//   video/kiro/scene-08.{mov,mp4}, scene-09.*  your own screen recordings of Kiro
//   video/out/kiro/scene-08.mp4, scene-09.mp4  else the rendered Kiro scenes (kiro-scenes.mjs), else a placeholder card
//   video/music/bed.mp3                        music bed from the YouTube Audio Library (skipped if missing)
// Scenes crossfade (0.4 s); the music loops under the voice and ducks while you speak; the mix ends at −14 LUFS.
// Output: video/out/haunting-report-demo.mp4 and .srt (captions for YouTube).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const ROOT = new URL("./", import.meta.url).pathname;
const OUT = `${ROOT}out/`;
const CLIPS = `${OUT}clips/`;
mkdirSync(CLIPS, { recursive: true });
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const narration = JSON.parse(readFileSync(`${ROOT}narration.json`, "utf8"));
const { frames, marks } = JSON.parse(readFileSync(`${OUT}frames.json`, "utf8"));
const pad2 = (n) => String(n).padStart(2, "0");
const ff = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
const find = (dir, base, exts) => exts.map((e) => `${ROOT}${dir}/${base}.${e}`).find((f) => existsSync(f));
const V = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30"];
const A = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];
const TAIL = 0.5; // seconds of quiet after each scene's narration
const LEAD = 0.4; // each voice starts this far into its scene, so the crossfade only overlaps silence
const XF = 0.4; // crossfade between scenes
const MUSIC = process.env.MUSIC || ["mp3", "m4a", "wav"].map((e) => `${ROOT}music/bed.${e}`).find((f) => existsSync(f));

/** A silent clip of the recorded frames between two marks. */
function framesClip(n, start, end, file) {
  const inScene = frames.filter((f) => f.t >= start && f.t < end);
  const before = [...frames].reverse().find((f) => f.t < start);
  const seq = before ? [{ ...before, t: start }, ...inScene] : inScene;
  const lines = ["ffconcat version 1.0"];
  seq.forEach((f, i) => {
    const next = i + 1 < seq.length ? seq[i + 1].t : end;
    lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.t).toFixed(3)}`);
  });
  lines.push(`file '${seq[seq.length - 1].file}'`);
  const list = `${CLIPS}frames-${pad2(n)}.txt`;
  writeFileSync(list, lines.join("\n") + "\n");
  ff(["-f", "concat", "-safe", "0", "-i", list, "-vf", "scale=1920:1080:flags=lanczos", ...V, file]);
}

/** Placeholder card for a scene you record in Kiro. */
function slate(n, file, seconds) {
  const s = narration.find((x) => x.n === n);
  const html = `${CLIPS}slate-${pad2(n)}.html`;
  writeFileSync(
    html,
    `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Fell;src:url("file://${ROOT}../node_modules/@fontsource/im-fell-english/files/im-fell-english-latin-400-normal.woff2")}
@font-face{font-family:Atk;src:url("file://${ROOT}../node_modules/@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2")}
html,body{margin:0;width:1920px;height:1080px;background:#1d1424;color:#eee4d3;font-family:Atk}
.c{position:absolute;left:180px;top:250px;right:180px}
h1{font-family:Fell;font-weight:400;font-size:96px;margin:0 0 30px}
p{font-size:34px;color:#ab9fb3;max-width:1400px;line-height:1.45;margin:0 0 18px}
.tag{display:inline-block;font-size:26px;color:#e3a34a;border:2px solid #e3a34a;padding:8px 18px;margin-bottom:34px}
</style><div class="c"><div class="tag">Placeholder: replace with your Kiro screen recording (video/kiro/scene-${pad2(n)}.mov)</div>
<h1>${s.title}</h1><p>${s.say}</p></div>`,
  );
  const png = `${CLIPS}slate-${pad2(n)}.png`;
  execFileSync(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--window-size=1920,1080", "--virtual-time-budget=3000", `--screenshot=${png}`, `file://${html}`], { stdio: "ignore" });
  ff(["-loop", "1", "-i", png, "-t", seconds.toFixed(3), "-vf", "scale=1920:1080", ...V, file]);
}

/** A user recording, letterboxed to 1920×1080. */
function userClip(src, file) {
  ff(["-i", src, "-an", "-vf", "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#1d1424", ...V, file]);
}

const clips = [];
const lens = [];
const captions = [];
for (const s of narration) {
  const n = s.n;
  const voice = find("voice", `scene-${pad2(n)}`, ["wav", "m4a", "aiff", "mp3"]) ?? `${OUT}audio/scene-${pad2(n)}.aiff`;
  const voiceLen = dur(voice);
  const silent = `${CLIPS}video-${pad2(n)}.mp4`;
  const mark = marks.findIndex((m) => m.n === n);
  const kiro = find("kiro", `scene-${pad2(n)}`, ["mov", "mp4", "m4v"]);
  const rendered = find("out/kiro", `scene-${pad2(n)}`, ["mp4"]);
  let source;
  if (kiro) { userClip(kiro, silent); source = "your Kiro recording"; }
  else if (rendered) { ff(["-i", rendered, "-an", "-vf", "scale=1920:1080", ...V, silent]); source = "rendered Kiro scene"; }
  else if (mark >= 0) { framesClip(n, marks[mark].t, marks[mark + 1].t, silent); source = "app recording"; }
  else { slate(n, silent, LEAD + voiceLen + TAIL); source = "PLACEHOLDER CARD"; }

  const length = Math.max(dur(silent), LEAD + voiceLen + TAIL);
  const clip = `${CLIPS}scene-${pad2(n)}.mp4`;
  const ms = Math.round(LEAD * 1000);
  ff([
    "-i", silent, "-i", voice,
    "-filter_complex", `[0:v]tpad=stop_mode=clone:stop_duration=${(length - dur(silent) + 0.1).toFixed(3)},trim=duration=${length.toFixed(3)},setpts=PTS-STARTPTS[v];[1:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms},apad,atrim=duration=${length.toFixed(3)}[a]`,
    "-map", "[v]", "-map", "[a]", ...V, ...A, clip,
  ]);
  clips.push(clip);
  lens.push(dur(clip));
  console.log(`scene ${pad2(n)} ${length.toFixed(1)} s  video: ${source}  voice: ${voice.includes("/voice/") ? "yours" : "draft macOS voice"}`);
}

// Scene k starts where the previous one begins to fade out.
const starts = lens.map((_, k) => lens.slice(0, k).reduce((a, x) => a + x - XF, 0));
const total = starts[starts.length - 1] + lens[lens.length - 1];
narration.forEach((s, k) => {
  // Captions: one cue per sentence, spread over the narration by length.
  const voice = find("voice", `scene-${pad2(s.n)}`, ["wav", "m4a", "aiff", "mp3"]) ?? `${OUT}audio/scene-${pad2(s.n)}.aiff`;
  const voiceLen = dur(voice);
  const sentences = s.say.match(/[^.!?]+[.!?]+/g) ?? [s.say];
  const chars = sentences.reduce((a, x) => a + x.length, 0);
  let t = starts[k] + LEAD;
  for (const x of sentences) {
    const d = (x.length / chars) * voiceLen;
    captions.push({ from: t, to: t + d, text: x.trim() });
    t += d;
  }
});

// 1. Audio: voices crossfaded, then the ducked music bed under them.
const inputs = clips.flatMap((c) => ["-i", c]);
let g = "";
let last = "[0:a]";
for (let k = 1; k < clips.length; k++) { g += `${last}[${k}:a]acrossfade=d=${XF}:c1=tri:c2=tri[a${k}];`; last = `[a${k}]`; }
const mix = `${CLIPS}mix.wav`;
if (MUSIC) {
  const m = clips.length;
  g += `${last}asplit=2[voice][sc];`;
  g += `[${m}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${total.toFixed(3)},loudnorm=I=-24:TP=-6:LRA=11,`;
  g += `afade=t=in:d=2,afade=t=out:st=${(total - 3).toFixed(3)}:d=3[bed];`;
  g += `[bed][sc]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=450:makeup=1[duck];`;
  g += `[voice][duck]amix=inputs=2:normalize=0:duration=first[out]`;
  ff([...inputs, "-stream_loop", "-1", "-i", MUSIC, "-filter_complex", g, "-map", "[out]", "-c:a", "pcm_s24le", "-ar", "48000", mix]);
} else {
  g += `${last}anull[out]`;
  ff([...inputs, "-filter_complex", g, "-map", "[out]", "-c:a", "pcm_s24le", "-ar", "48000", mix]);
}

// 2. Loudness: measure, then a linear loudnorm to −14 LUFS (YouTube's reference).
const LN = "I=-14:TP=-1.5:LRA=11";
const log = spawnSync("ffmpeg", ["-hide_banner", "-i", mix, "-af", `loudnorm=${LN}:print_format=json`, "-f", "null", "-"]).stderr.toString();
const lm = JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1));
const loud = `loudnorm=${LN}:measured_I=${lm.input_i}:measured_TP=${lm.input_tp}:measured_LRA=${lm.input_lra}:measured_thresh=${lm.input_thresh}:offset=${lm.target_offset}:linear=true`;

// 3. Video: crossfade chain, fade in from and out to the page colour, with the mastered audio.
let vg = "";
let vl = "[0:v]";
for (let k = 1; k < clips.length; k++) { vg += `${vl}[${k}:v]xfade=transition=fade:duration=${XF}:offset=${starts[k].toFixed(3)}[v${k}];`; vl = `[v${k}]`; }
vg += `${vl}fade=t=in:d=0.6:color=0x1d1424,fade=t=out:st=${(total - 1).toFixed(3)}:d=1:color=0x1d1424,format=yuv420p[v];`;
vg += `[${clips.length}:a]${loud},aresample=48000[a]`;
const mp4 = `${OUT}haunting-report-demo.mp4`;
ff([...inputs, "-i", mix, "-filter_complex", vg, "-map", "[v]", "-map", "[a]", ...V, ...A, "-movflags", "+faststart", mp4]);

const ts = (x) => {
  const ms = Math.round(x * 1000);
  return `${pad2(Math.floor(ms / 3600000))}:${pad2(Math.floor(ms / 60000) % 60)}:${pad2(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, "0")}`;
};
writeFileSync(`${OUT}haunting-report-demo.srt`, captions.map((c, i) => `${i + 1}\n${ts(c.from)} --> ${ts(c.to)}\n${c.text}\n`).join("\n"));
console.log(`\nmusic: ${MUSIC ? MUSIC.replace(ROOT, "video/") : "none (add video/music/bed.mp3)"}  loudness in ${lm.input_i} LUFS → −14`);
console.log(`${mp4}  ${dur(mp4).toFixed(1)} s${dur(mp4) > 180 ? "  OVER 3 MINUTES" : ""}`);
