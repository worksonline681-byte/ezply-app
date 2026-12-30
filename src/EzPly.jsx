import { useState, useEffect, useRef } from "react";
import { App as CapApp } from "@capacitor/app";
import * as native from "./services/nativeBridge";
import { Home, Film, Music, User, FolderOpen, X, Captions, Download, Search, Maximize, PictureInPicture2 } from "lucide-react";

const GRAD = "linear-gradient(135deg,#FF4D5A,#8B5CF6,#2563EB)";
const THEMES = {
  Obsidian: { bg: "#090C15", card: "#131826", text: "#fff", line: "rgba(255,255,255,.08)", g: "linear-gradient(135deg,#FF4D5A,#7C3AED,#2563EB)" },
  Daylight: { bg: "#F8FAFC", card: "#fff", text: "#0F172A", line: "#E2E8F0", g: GRAD },
  Emerald: { bg: "#06120E", card: "#0D1F18", text: "#fff", line: "rgba(16,185,129,.14)", g: "linear-gradient(135deg,#10B981,#059669,#0D9488)" },
  AMOLED: { bg: "#000", card: "#0D0D12", text: "#fff", line: "#1c1c26", g: "linear-gradient(135deg,#8B5CF6,#06B6D4)" },
};
// Persists in your app/browser; falls back to memory where storage is blocked.
const mem = {};
const store = {
  get(k, d) { try { const v = window.localStorage.getItem("ez_" + k); return v ? JSON.parse(v) : d; } catch { return mem[k] ?? d; } },
  set(k, v) { mem[k] = v; try { window.localStorage.setItem("ez_" + k, JSON.stringify(v)); } catch {} },
};
const clean = (s) => String(s).replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200);
const fmt = (s = 0) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600); return (h ? h + ":" : "") + String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, "0") + ":" + String(s % 60).padStart(2, "0"); };
const size = (b) => b > 1e9 ? (b / 1e9).toFixed(1) + " GB" : (b / 1e6).toFixed(1) + " MB";

const Logo = ({ s = 40 }) => (
  <svg width={s} height={s} viewBox="0 0 100 100" aria-label="EzPly">
    <defs><linearGradient id="ezg" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#FF4D5A" /><stop offset=".5" stopColor="#8B5CF6" /><stop offset="1" stopColor="#2563EB" /></linearGradient></defs>
    <rect width="100" height="100" rx="28" fill="url(#ezg)" />
    <path d="M0 62Q28 42 52 62T100 56V72Q100 100 72 100H28Q0 100 0 72Z" fill="#fff" opacity=".13" />
    <path d="M0 76Q30 60 58 78T100 72Q100 100 72 100H28Q0 100 0 76Z" fill="#fff" opacity=".13" />
    <path d="M37 30L73 50L37 70Z" fill="#fff" stroke="#fff" strokeWidth="9" strokeLinejoin="round" />
  </svg>
);

// Obfuscation only: anyone with the app can recover this key.
const defaultKey = () => [...atob("TVlBdXJGYUBieFseaBlfZntsG09BHUYbfW1OU0gZbHNCbn9tQF5da01uR0cZX3AZSx9rTBxCQWk=")].map((c) => String.fromCharCode(c.charCodeAt(0) ^ 42)).join("");
const download = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); };
const hash = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function demoMedia() {
  const tone = (name, hz) => Object.assign(new File([wav(Float32Array.from({ length: 16000 * 12 }, (_, i) => 0.2 * Math.sin((2 * Math.PI * hz * (1 + (Math.floor(i / 8000) % 4) / 4) * i) / 16000)))], name), { folder: "Music" });
  const clip = (name, folder, hue) => new Promise((done) => {
    const cv = Object.assign(document.createElement("canvas"), { width: 640, height: 360 }), x = cv.getContext("2d"), parts = [];
    let n = 0;
    const draw = () => { x.fillStyle = `hsl(${hue + n},60%,35%)`; x.fillRect(0, 0, 640, 360); x.fillStyle = "#fff"; x.font = "32px sans-serif"; x.fillText(folder + " sample", 40, 60); x.beginPath(); x.arc(40 + ((n * 8) % 560), 220, 30, 0, 7); x.fill(); n++; };
    draw();
    const timer = setInterval(draw, 50), r = new MediaRecorder(cv.captureStream(20));
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = () => { clearInterval(timer); done(Object.assign(new File(parts, name), { folder })); };
    r.start(); setTimeout(() => r.stop(), 8000);
  });
  return [tone("Morning Tone.wav", 220), tone("Night Tone.wav", 165), ...(await Promise.all([clip("Beach.webm", "Movies", 200), clip("Street.webm", "Camera", 20), clip("Greeting.webm", "WhatsApp Video", 120), clip("Lecture.webm", "Telegram", 260), clip("Trailer.webm", "Download", 320)]))];
}

// Syllable-weighted word timing for .srt/.vtt files
function parseSubs(src) {
  const t = (x) => x.replace(",", ".").split(":").reduce((a, v) => a * 60 + parseFloat(v), 0);
  return src.replace(/\r/g, "").split(/\n\n+/).flatMap((block) => {
    const lines = block.split("\n"), i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) return [];
    const [a, b] = lines[i].split("-->").map((x) => t(x.trim().split(" ")[0]));
    const words = clean(lines.slice(i + 1).join(" ")).split(/\s+/).filter(Boolean);
    const w = words.map((x) => Math.max(1, (x.match(/[aeiouy]+/gi) || []).length));
    const total = w.reduce((x, y) => x + y, 0);
    let at = a;
    return words.map((word, k) => { const start = at; at += ((b - a) * w[k]) / total; return { word, start, end: at }; });
  });
}

function wav(samples) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([v], { type: "audio/wav" });
}

// 10-minute chunks of 16 kHz mono WAV are about 19 MB, under Groq's 25 MB cap
async function transcribe(file, key, onStep) {
  if (file.size > 500e6) throw new Error("Files over 500 MB need the native audio extractor.");
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await file.arrayBuffer()).finally(() => ctx.close());
  const out = [], n = Math.ceil(audio.duration / 600);
  for (let i = 0; i < n; i++) {
    onStep(`Transcribing part ${i + 1} of ${n}`);
    const len = Math.min(600, audio.duration - i * 600);
    const off = new OfflineAudioContext(1, Math.ceil(len * 16000), 16000);
    const src = off.createBufferSource();
    src.buffer = audio; src.connect(off.destination); src.start(0, i * 600, len);
    const body = new FormData();
    body.append("file", wav((await off.startRendering()).getChannelData(0)), "a.wav");
    body.append("model", "whisper-large-v3");
    body.append("response_format", "verbose_json");
    body.append("timestamp_granularities[]", "word");
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + key }, body });
    if (!r.ok) throw Object.assign(new Error("Transcription failed (" + r.status + ")."), { status: r.status });
    ((await r.json()).words || []).forEach((w) => out.push({ word: clean(w.word), start: w.start + i * 600, end: w.end + i * 600 }));
  }
  return out;
}

// Android Back closes whatever was opened most recently
const backStack = [];
function useBack(active, close) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    if (!active) return;
    const run = () => ref.current();
    backStack.push(run);
    return () => { backStack.splice(backStack.indexOf(run), 1); };
  }, [active]);
}

function Player({ item, apiKey, setApiKey, onClose }) {
  const v = useRef(), box = useRef(), g = useRef(null), tap = useRef({ t: 0 }), audio = useRef(null);
  const [words, setWords] = useState(() => store.get("sub_" + item.id, []));
  const [idx, setIdx] = useState(-1);
  const [hud, setHud] = useState("");
  const [busy, setBusy] = useState("");
  const [askKey, setAskKey] = useState(false);
  const [bright, setBright] = useState(1);
  const [vol, setVol] = useState(1);
  const [warm, setWarm] = useState(0);
  const [sub, setSub] = useState(() => store.get("style", { y: 80, size: 20, color: "#FFD60A", bg: 0.6, offset: 0 }));
  const [edit, setEdit] = useState(false);
  const [fit, setFit] = useState("contain");
  const [zoom, setZoom] = useState(1);
  const [lock, setLock] = useState(false);
  const [peek, setPeek] = useState(false);
  const [ab, setAb] = useState([]);
  const [sleep, setSleep] = useState(0);
  const hold = useRef();
  useBack(edit, () => setEdit(false));
  useBack(askKey, () => setAskKey(false));
  useBack(lock, () => reveal()); // a locked screen swallows Back
  useEffect(() => { if (!sleep) return; const t = setTimeout(() => v.current.pause(), sleep * 60000); return () => clearTimeout(t); }, [sleep]);
  const reveal = () => { setPeek(true); clearTimeout(hold.peek); hold.peek = setTimeout(() => setPeek(false), 3000); };
  const shot = () => { const cv = Object.assign(document.createElement("canvas"), { width: v.current.videoWidth, height: v.current.videoHeight }); cv.getContext("2d").drawImage(v.current, 0, 0); cv.toBlob((b) => b && download(b, "ezply-shot.png")); };
  const exportAs = (type) => {
    if (type === "json") return download(new Blob([JSON.stringify(words)]), item.name + ".json");
    const ts = (t) => new Date(Math.max(0, t + sub.offset) * 1000).toISOString().slice(11, 23);
    let out = "WEBVTT\n\n";
    for (let i = 0; i < words.length; i += 7) { const c = words.slice(i, i + 7); out += `${ts(c[0].start)} --> ${ts(c[c.length - 1].end)}\n${c.map((w) => w.word).join(" ")}\n\n`; }
    download(new Blob([out]), item.name + ".vtt");
  };
  const flash = (m) => { setHud(m); clearTimeout(flash.t); flash.t = setTimeout(() => setHud(""), 900); };
  const style = (p) => setSub((s) => { const n = { ...s, ...p }; store.set("style", n); return n; });
  const saveWords = (w) => { setWords(w); store.set("sub_" + item.id, w); };
  const seek = (d) => { v.current.currentTime += d; flash((d > 0 ? "+" : "") + Math.round(d) + "s"); };
  const save = () => v.current && v.current.currentTime > 1 && store.set("pos_" + item.id, { t: v.current.currentTime, d: v.current.duration, at: Date.now() });
  const toggle = () => (v.current.paused ? v.current.play() : v.current.pause());
  const volume = (x) => {
    x = Math.max(0, Math.min(2, x)); setVol(x);
    if (x > 1 && !audio.current) {
      const ctx = new AudioContext(), gain = ctx.createGain();
      ctx.createMediaElementSource(v.current).connect(gain).connect(ctx.destination);
      audio.current = { ctx, gain };
    }
    if (audio.current) { audio.current.gain.gain.value = Math.max(1, x); audio.current.ctx.resume(); }
    v.current.volume = Math.min(1, x);
    flash("Volume " + Math.round(x * 100) + "%");
  };

  useEffect(() => {
    let raf;
    const loop = () => {
      const t = (v.current?.currentTime || 0) - sub.offset;
      setIdx(words.findIndex((w, i) => t >= w.start && t < (words[i + 1]?.start ?? w.end + 0.5)));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [words, sub.offset]);

  useEffect(() => {
    const key = (e) => {
      if (lock || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const map = { " ": toggle, ArrowLeft: () => seek(-10), ArrowRight: () => seek(10), ArrowUp: () => volume(vol + 0.1), ArrowDown: () => volume(vol - 0.1), f: () => box.current.requestFullscreen?.(), m: () => (v.current.muted = !v.current.muted), Escape: onClose };
      if (map[e.key]) { e.preventDefault(); map[e.key](); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => () => { audio.current?.ctx.close(); }, []);

  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); g.current = { x: e.clientX, y: e.clientY, t: v.current.currentTime, vol, bright, mode: null }; };
  const move = (e) => {
    const s = g.current; if (!s) return;
    const r = box.current.getBoundingClientRect(), dx = e.clientX - s.x, dy = s.y - e.clientY;
    if (!s.mode && Math.hypot(dx, dy) > 15) s.mode = Math.abs(dx) > Math.abs(dy) ? "seek" : s.x < r.left + r.width / 2 ? "bright" : "vol";
    if (s.mode === "seek") { const d = (dx / r.width) * 90; v.current.currentTime = s.t + d; flash(`${fmt(s.t + d)} (${d > 0 ? "+" : "−"}${fmt(Math.abs(d))})`); }
    if (s.mode === "vol") volume(s.vol + dy / 150);
    if (s.mode === "bright") { const b = Math.max(0.2, Math.min(1, s.bright + dy / 250)); setBright(b); flash("Brightness " + Math.round(b * 100) + "%"); }
  };
  const up = (e) => {
    const s = g.current; g.current = null;
    if (!s || s.mode) return;
    const r = box.current.getBoundingClientRect();
    if (Date.now() - tap.current.t < 280) { clearTimeout(tap.current.id); tap.current.t = 0; seek(e.clientX < r.left + r.width / 2 ? -10 : 10); }
    else tap.current = { t: Date.now(), id: setTimeout(toggle, 280) };
  };

  const run = async (key = apiKey || defaultKey()) => {
    if (!key) return setAskKey(true);
    try { setBusy("Extracting audio"); saveWords(await transcribe(item.file.arrayBuffer ? item.file : await (await fetch(item.url)).blob(), key, setBusy)); setBusy(""); }
    catch (err) { setBusy(""); if (err.status === 401 || err.status === 429) setAskKey(true); else flash(err.message); }
  };
  const exportSrt = () => {
    const ts = (s) => new Date(Math.max(0, s + sub.offset) * 1000).toISOString().slice(11, 23).replace(".", ",");
    let out = "";
    for (let i = 0, n = 1; i < words.length; i += 7, n++) { const c = words.slice(i, i + 7); out += `${n}\n${ts(c[0].start)} --> ${ts(c[c.length - 1].end)}\n${c.map((w) => w.word).join(" ")}\n\n`; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([out])); a.download = item.name.replace(/\.\w+$/, "") + ".srt"; a.click();
  };
  const first = Math.floor(idx / 7) * 7;
  const btn = "px-3 py-2 rounded-lg bg-gray-800 text-sm";

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-black text-white overflow-y-auto" style={{ paddingTop: "var(--safe-area-inset-top, env(safe-area-inset-top))" }}>
      <div className="flex items-center gap-3 p-3"><button onClick={onClose} aria-label="Close"><X /></button><span className="truncate">{item.name}</span></div>
      <div ref={box} className="relative bg-black flex-shrink-0 select-none overflow-hidden" style={{ height: "55vh", touchAction: "none" }} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        <video ref={v} src={item.url} autoPlay playsInline className="w-full h-full" style={{ filter: `brightness(${bright})`, objectFit: fit, transform: `scale(${zoom})` }}
          onLoadedMetadata={() => { const p = store.get("pos_" + item.id); if (p && p.t < p.d - 5) v.current.currentTime = p.t; }}
          onTimeUpdate={() => { if (ab.length === 2 && v.current.currentTime >= ab[1]) v.current.currentTime = ab[0]; if (Date.now() - (save.last || 0) > 3000) { save.last = Date.now(); save(); } }} onPause={save}
          onError={() => flash("This format can't play in the web engine.")} />
        <div className="absolute inset-0 pointer-events-none" style={{ background: "#ff9500", opacity: warm * 0.4 }} />
        {idx >= 0 && (
          <div className="absolute left-2 right-2 text-center cursor-move" style={{ top: sub.y + "%", transform: "translateY(-50%)" }}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerUp={(e) => e.stopPropagation()}
            onPointerMove={(e) => { e.stopPropagation(); if (e.buttons && !sub.fixed) { const r = box.current.getBoundingClientRect(); style({ y: Math.max(8, Math.min(92, ((e.clientY - r.top) / r.height) * 100)) }); } }}>
            <span className="inline-block px-3 py-1 rounded-lg font-bold" style={{ fontSize: sub.size, background: `rgba(0,0,0,${sub.bg})` }}>
              {words.slice(first, first + 7).map((w, i) => <span key={first + i} style={{ color: first + i === idx ? sub.color : "#fff" }}>{w.word} </span>)}
            </span>
          </div>
        )}
        {(hud || busy) && <div className="absolute top-3 left-1/2 transform -translate-x-1/2 px-4 py-2 rounded-full bg-black bg-opacity-70 text-sm whitespace-nowrap pointer-events-none">{busy || hud}</div>}
      </div>
      <input type="range" aria-label="Seek" className="w-full" min="0" max="1000" defaultValue="0" onChange={(e) => { if (isFinite(v.current.duration)) v.current.currentTime = (e.target.value / 1000) * v.current.duration; }} />
      <div className="flex flex-wrap gap-2 p-3 items-center">
        <button className={btn} onClick={toggle}>Play / pause</button>
        <select className={btn} aria-label="Speed" onChange={(e) => (v.current.playbackRate = +e.target.value)} defaultValue="1">{[0.25, 0.5, 1, 1.25, 1.5, 2, 3, 4].map((x) => <option key={x} value={x}>{x}x</option>)}</select>
        <button className={btn} aria-label="Fullscreen" onClick={() => box.current.requestFullscreen?.()}><Maximize size={18} /></button>
        <button className={btn} aria-label="Picture in picture" onClick={() => v.current.requestPictureInPicture?.().catch(() => flash("PiP isn't available."))}><PictureInPicture2 size={18} /></button>
        <button className={btn} onClick={() => setFit({ contain: "cover", cover: "fill", fill: "none", none: "contain" }[fit])}>Aspect: {{ contain: "Fit", cover: "Crop", fill: "Stretch", none: "100%" }[fit]}</button>
        <label className="text-xs">Zoom <input type="range" min="1" max="4" step="0.1" value={zoom} onChange={(e) => setZoom(+e.target.value)} /></label>
        <button className={btn} onClick={() => setAb(ab.length === 2 ? [] : [...ab, v.current.currentTime])}>{["Set A", "Set B", "Clear A-B"][ab.length]}</button>
        <select className={btn} aria-label="Sleep timer" value={sleep} onChange={(e) => setSleep(+e.target.value)}>{[0, 15, 30, 60].map((m) => <option key={m} value={m}>{m ? `Sleep ${m}m` : "Sleep off"}</option>)}</select>
        <button className={btn} onClick={shot}>Screenshot</button>
        <button className={btn} onClick={() => { setLock(true); reveal(); }}>Lock screen</button>
        <label className="text-xs">Night <input type="range" min="0" max="0.8" step="0.05" value={warm} onChange={(e) => setWarm(+e.target.value)} /></label>
      </div>
      <div className="flex flex-wrap gap-2 p-3 items-center border-t border-gray-800">
        <button className={btn} disabled={!!busy} onClick={() => run()}><Captions size={16} className="inline mr-1" />Generate subtitles</button>
        <label className={btn}>Import .srt/.vtt<input type="file" accept=".srt,.vtt" hidden onChange={async (e) => e.target.files[0] && saveWords(parseSubs(await e.target.files[0].text()))} /></label>
        <button className={btn} onClick={() => style({ size: sub.size - 2 })}>A−</button><button className={btn} onClick={() => style({ size: sub.size + 2 })}>A+</button>
        <button className={btn} onClick={() => style({ offset: sub.offset - 0.1 })}>−0.1s</button><button className={btn} onClick={() => style({ offset: sub.offset + 0.1 })}>+0.1s</button>
        <input type="color" aria-label="Highlight color" value={sub.color} onChange={(e) => style({ color: e.target.value })} />
        <label className="text-xs">Background <input type="range" min="0" max="1" step="0.1" value={sub.bg} onChange={(e) => style({ bg: +e.target.value })} /></label>
        <button className={btn} onClick={() => style({ y: Math.max(8, sub.y - 3) })}>Up</button><button className={btn} onClick={() => style({ y: Math.min(92, sub.y + 3) })}>Down</button>
        <button className={btn} onClick={() => style({ fixed: !sub.fixed })}>{sub.fixed ? "Unlock position" : "Lock position"}</button>
        {words.length > 0 && <><button className={btn} onClick={() => exportAs("vtt")}>Export .vtt</button><button className={btn} onClick={() => exportAs("json")}>Export .json</button><button className={btn} onClick={() => setEdit(!edit)}>{edit ? "Done editing" : "Edit words"}</button><button className={btn} onClick={exportSrt}><Download size={16} className="inline" /> Export .srt</button></>}
        {edit && <div className="w-full flex flex-wrap gap-1">{words.map((w, i) => <input key={i} className="bg-gray-900 rounded px-1 w-24" value={w.word} onChange={(e) => saveWords(words.map((x, k) => (k === i ? { ...x, word: clean(e.target.value) } : x)))} />)}</div>}
      </div>
      {lock && (
        <div className="fixed inset-0 z-30 flex items-center justify-center select-none" style={{ touchAction: "none" }} onClick={reveal}>
          {peek && <button className="px-5 py-3 rounded-full bg-black text-white" onPointerDown={() => (hold.current = setTimeout(() => setLock(false), 1500))} onPointerUp={() => clearTimeout(hold.current)} onPointerLeave={() => clearTimeout(hold.current)}>Hold to unlock</button>}
        </div>
      )}
      {askKey && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black bg-opacity-80 p-6">
          <form className="bg-gray-900 p-5 rounded-2xl w-full max-w-sm" onSubmit={(e) => { e.preventDefault(); const k = e.target.k.value.trim(); setApiKey(k); setAskKey(false); run(k); }}>
            <p className="mb-3">Free server busy! Paste your free Groq API key. Your video's audio is sent to Groq to create subtitles.</p>
            <a className="underline text-sm" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Get a key from Groq</a>
            <input name="k" type="password" required className="w-full my-3 p-2 rounded bg-black" />
            <button className={btn}>Use this key</button> <button type="button" className={btn} onClick={() => setAskKey(false)}>Cancel</button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function EzPly() {
  const [splash, setSplash] = useState(true);
  const [theme, setTheme] = useState(() => store.get("theme", "Obsidian"));
  const [tab, setTab] = useState("Home");
  const [files, setFiles] = useState([]);
  const [playing, setPlaying] = useState(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("name");
  const [apiKey, setApiKey] = useState(""); // memory only; never stored or logged
  const c = THEMES[theme] || THEMES.Obsidian;
  const [dlg, setDlg] = useState(null);
  const [vault, setVault] = useState(() => store.get("vault", []));
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [, redraw] = useState(0);
  useEffect(() => { const h = () => document.hidden && setOpen(false); document.addEventListener("visibilitychange", h); return () => document.removeEventListener("visibilitychange", h); }, []);
  const hide = (id, on) => { const n = on ? [...vault, id] : vault.filter((x) => x !== id); setVault(n); store.set("vault", n); };
  const unlock = () => {
    const saved = store.get("pin");
    setDlg({ title: saved ? "Enter vault PIN" : "Create a vault PIN (4+ characters)", type: "password", ok: async (pin) => {
      const salt = saved?.salt || crypto.randomUUID(), h = await hash(salt + pin);
      if (saved ? h !== saved.h : pin.length < 4) return setDlg((d) => ({ ...d, title: saved ? "Wrong PIN. Try again" : "Use 4 or more characters" }));
      store.set("pin", { salt, h }); setOpen(true); setDlg(null);
    } });
  };
  const action = (f, a) => {
    if (a === "Rename") setDlg({ title: "Rename", value: f.name, ok: async (n) => {
      if (!clean(n)) return setDlg(null);
      try {
        if (f.native) { await native.rename(f, clean(n)); add(await native.findAll(), true); }
        else setFiles((x) => x.map((i) => (i.id === f.id ? { ...i, name: clean(n) } : i)));
        setDlg(null);
      } catch (e) { setDlg({ title: e.message }); }
    } });
    if (a === "Info") setDlg({ title: `${f.name}: ${size(f.file.size)}, folder ${f.folder}, type ${f.file.type || "unknown"}` });
    if (a === "Remove") setDlg({ title: f.native ? `Permanently delete ${f.name} from this device?` : `Remove ${f.name} from the library? The file stays on your device.`, ok: async () => {
      try { if (f.native) await native.remove(f); setFiles((x) => x.filter((i) => i.id !== f.id)); setDlg(null); } catch (e) { setDlg({ title: e.message }); }
    } });
    if (a === "Vault") hide(f.id, !vault.includes(f.id));
  };
  useEffect(() => { const t = setTimeout(() => setSplash(false), 2000); return () => clearTimeout(t); }, []);

  const findAll = async () => {
    try { add(await native.findAll(), true); } catch (e) { setDlg({ title: e.message }); }
  };
  const add = (list, scanned) => setFiles((old) => {
    if (scanned) return list.map((f) => ({ ...f, name: clean(f.name), folder: clean(f.folder) }));
    const next = [...list].filter((f) => /\.(mp4|mkv|avi|mov|flv|webm|mp3|m4a|wav|aac|ogg|flac)$/i.test(f.name)).map((f) => ({
      id: f.name + f.size, name: clean(f.name), file: f, url: URL.createObjectURL(f), audio: /\.(mp3|m4a|wav|aac|ogg|flac)$/i.test(f.name),
      folder: clean(f.folder || f.webkitRelativePath?.split("/").slice(-2, -1)[0] || "Imported"),
    }));
    return [...old, ...next.filter((n) => !old.some((o) => o.id === n.id))];
  });

  useBack(tab !== "Home", () => setTab("Home"));
  useBack(open && tab === "Me", () => setOpen(false));
  useBack(!!playing, () => setPlaying(null));
  useBack(!!dlg, () => setDlg(null));
  useEffect(() => {
    if (!native.isAndroid) return;
    const sub = CapApp.addListener("backButton", () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (backStack.length) backStack[backStack.length - 1]();
      else CapApp.exitApp();
    });
    return () => { sub.then((h) => h.remove()); };
  }, []);

  if (splash) return (
    <div className="h-screen flex flex-col items-center justify-center text-white" style={{ background: "#090C15" }}>
      <div className="animate-pulse"><Logo s={112} /></div>
      <h1 className="text-5xl font-extrabold mt-4">ez<span style={{ color: "#8B5CF6" }}>ply</span></h1>
      <p className="tracking-widest text-xs mt-1">VIDEO PLAYER</p><p className="text-xs opacity-50 mt-8">v1.0.0</p>
    </div>
  );

  const shown = files.filter((f) => !vault.includes(f.id));
  const list = shown.filter((f) => (tab === "Music" ? f.audio : !f.audio) && f.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => sort === "size" ? b.file.size - a.file.size : sort === "date" ? b.file.lastModified - a.file.lastModified : a.name.localeCompare(b.name));
  const resume = shown.map((f) => ({ ...f, p: store.get("pos_" + f.id) })).filter((f) => f.p && f.p.t < f.p.d - 5).sort((a, b) => b.p.at - a.p.at);
  const card = { background: c.card, border: "1px solid " + c.line };
  const Row = (f) => (
    <div key={f.id} className="flex items-center gap-2 p-2 mb-2 rounded-xl" style={card}>
      <button onClick={() => setPlaying(f)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
        {f.audio || f.native ? (f.audio ? <Music className="w-20 flex-shrink-0" /> : <Film className="w-20 flex-shrink-0" />) : <video src={f.url + "#t=1"} preload="metadata" muted className="w-20 h-12 object-cover rounded-lg flex-shrink-0 bg-black" />}
        <span className="min-w-0"><span className="block truncate">{f.name}</span><span className="text-xs opacity-60">{f.folder}, {size(f.file.size)}{f.p && `, resume at ${fmt(f.p.t)}`}</span></span>
      </button>
      <select aria-label={"Actions for " + f.name} value="" onChange={(e) => action(f, e.target.value)} className="w-8 bg-transparent">
        <option value="" disabled>⋮</option><option value="Rename">Rename</option><option value="Info">File info</option><option value="Vault">{vault.includes(f.id) ? "Remove from vault" : "Move to vault"}</option><option value="Remove">Remove</option>
      </select>
    </div>
  );
  const pick = (label, folder) => (
    <label className="block text-center p-3 rounded-xl text-white font-semibold cursor-pointer mb-2" style={{ background: c.g }}>
      <FolderOpen size={18} className="inline mr-2" />{label}
      <input type="file" hidden multiple {...(folder ? { webkitdirectory: "" } : { accept: "video/*,audio/*,.mkv,.flv" })} onChange={(e) => add(e.target.files)} />
    </label>
  );

  return (
    <div className="min-h-screen pb-24" style={{ background: c.bg, color: c.text, paddingTop: "var(--safe-area-inset-top, env(safe-area-inset-top))" }}>
      <header className="flex items-center gap-2 p-4"><Logo s={34} /><b className="text-2xl">ez<span style={{ color: "#8B5CF6" }}>ply</span></b></header>
      <main className="px-4 max-w-2xl mx-auto">
        {tab === "Home" && <>
          {native.isAndroid ? <button onClick={findAll} className="w-full p-3 mb-2 rounded-xl text-white font-semibold" style={{ background: c.g }}>Find all</button> : pick("Find all", true)}{pick("Choose files")}
          <button disabled={loading} className="w-full p-3 rounded-xl" style={card} onClick={async () => { setLoading(true); try { add(await demoMedia()); } catch { setDlg({ title: "This browser can't create sample media. Choose your own files." }); } setLoading(false); }}>{loading ? "Creating samples (8 seconds)" : "Load sample media"}</button>
          <h2 className="font-bold mt-4 mb-2">Continue watching</h2>
          {resume.length ? resume.slice(0, 5).map(Row) : <p className="opacity-60 text-sm">Add media and play something. It will show up here.</p>}
          {files.length > 0 && <><h2 className="font-bold mt-4 mb-2">Folders</h2>{[...new Set(files.map((f) => f.folder))].map((d) => { const x = files.filter((f) => f.folder === d); return <div key={d} className="p-3 mb-2 rounded-xl" style={card}>{d}: {x.length} items, {size(x.reduce((s, f) => s + f.file.size, 0))}</div>; })}</>}
        </>}
        {(tab === "Videos" || tab === "Music") && <>
          <div className="flex gap-2 mb-3">
            <div className="flex-1 flex items-center gap-2 px-3 rounded-xl" style={card}><Search size={16} /><input aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="bg-transparent w-full py-2 outline-none" /></div>
            <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-xl px-2" style={card}><option value="name">Name</option><option value="date">Date</option><option value="size">Size</option></select>
          </div>
          {list.length ? list.map((f) => Row({ ...f, p: store.get("pos_" + f.id) })) : <p className="opacity-60">Nothing here yet. Add files from Home.</p>}
        </>}
        {tab === "Me" && <>
          <button className="w-full p-3 mb-2 rounded-xl" style={card} onClick={() => (open ? setOpen(false) : unlock())}>{open ? "Lock Private Vault" : "Open Private Vault"}</button>
          {open && files.filter((f) => vault.includes(f.id)).map(Row)}
          <h2 className="font-bold my-2">Watch history</h2>
          {shown.filter((f) => store.get("pos_" + f.id)).map((f) => <div key={f.id} className="flex justify-between gap-2 p-2 text-sm"><span className="truncate">{f.name}</span><button onClick={() => { store.set("pos_" + f.id, null); redraw((n) => n + 1); }}>Clear</button></div>)}
          <h2 className="font-bold my-2">Theme</h2>
          <div className="grid grid-cols-2 gap-2">{Object.keys(THEMES).map((n) => <button key={n} onClick={() => { setTheme(n); store.set("theme", n); }} className="p-3 rounded-xl" style={{ ...card, outline: n === theme ? "2px solid #8B5CF6" : "none" }}>{n}</button>)}</div>
          <div className="p-4 mt-4 rounded-xl text-sm" style={card}><b>About EzPly v1.0.0</b><p>Developed by Digonto</p><p className="mt-2 opacity-70">No analytics or trackers. Your media stays on this device, except that generating AI subtitles sends the audio to Groq.</p></div>
        </>}
      </main>
      <nav className="fixed bottom-0 left-0 right-0 flex justify-around pt-2" style={{ ...card, paddingBottom: "calc(8px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom)))" }}>
        {[["Home", Home], ["Videos", Film], ["Music", Music], ["Me", User]].map(([n, I]) => <button key={n} onClick={() => setTab(n)} className="flex flex-col items-center text-xs" style={{ color: n === tab ? "#8B5CF6" : c.text }}><I size={22} />{n}</button>)}
      </nav>
      {dlg && (
        <form key={dlg.title} className="fixed inset-0 z-30 flex items-center justify-center p-6 bg-black bg-opacity-70" onSubmit={(e) => { e.preventDefault(); dlg.ok ? dlg.ok(e.target.v?.value) : setDlg(null); }}>
          <div className="w-full max-w-sm p-5 rounded-2xl break-words" style={card}>
            <p className="mb-3">{dlg.title}</p>
            {(dlg.type || dlg.value) && <input name="v" autoFocus type={dlg.type || "text"} defaultValue={dlg.value} className="w-full p-2 mb-3 rounded bg-white text-black" />}
            <button className="px-4 py-2 rounded-lg text-white" style={{ background: c.g }}>OK</button> <button type="button" className="px-4 py-2" onClick={() => setDlg(null)}>Cancel</button>
          </div>
        </form>
      )}
      {playing && <Player item={playing} apiKey={apiKey} setApiKey={setApiKey} onClose={() => setPlaying(null)} />}
    </div>
  );
}
