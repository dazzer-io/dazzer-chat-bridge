// Local speech-to-text for WhatsApp voice notes. Runs entirely on this machine:
// ffmpeg converts the note, whisper.cpp transcribes it, the audio is deleted.
// The audio is never uploaded anywhere. The transcript is text like any other
// message: the person's AI reads it, with numbers removed, when it reads the chat.
//
// Serial by design: a history replay after a relink can deliver hundreds of
// notes at once, and one whisper process per note would overload the Mac. One
// at a time, oldest first.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { log } from './wa-common.js';

// Homebrew lives in /opt/homebrew on Apple silicon and /usr/local on Intel Macs;
// install.sh checks the same places, so "ready" there means ready here.
const BREW_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];
export function findTool(name, dirs = [...BREW_DIRS, ...String(process.env.PATH || '').split(':')]) {
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d, name);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return path.join(BREW_DIRS[0], name);   // where it would be; reported as missing
}
const WHISPER = process.env.WA_WHISPER_BIN || findTool('whisper-cli');
const MODEL = process.env.WA_WHISPER_MODEL || path.join(os.homedir(), '.cache/whisper/ggml-large-v3-turbo.bin');
const FFMPEG = process.env.WA_FFMPEG_BIN || findTool('ffmpeg');
const PROC_TIMEOUT_MS = 10 * 60 * 1000;

export function transcriberReady() {
  return fs.existsSync(WHISPER) && fs.existsSync(MODEL) && fs.existsSync(FFMPEG);
}
export function transcriberState() {
  return { whisper: fs.existsSync(WHISPER), model: fs.existsSync(MODEL), ffmpeg: fs.existsSync(FFMPEG), modelPath: MODEL };
}

function run(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: PROC_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${path.basename(bin)}: ${err.message} ${String(stderr).slice(-300)}`));
      resolve(stdout);
    });
  });
}

// One at a time. Each call chains onto the previous, so the collector can fire
// and forget while whisper still only ever runs once.
let chain = Promise.resolve();
export function queueTranscription(buf, tag) {
  const job = chain.then(() => transcribeNow(buf, tag), () => transcribeNow(buf, tag));
  chain = job.catch(() => {});
  return job;
}

async function transcribeNow(buf, tag) {
  if (!transcriberReady()) {
    const s = transcriberState();
    throw new Error(`transcriber not ready (whisper:${s.whisper} model:${s.model} ffmpeg:${s.ffmpeg})`);
  }
  // A private folder made fresh for this note (only this user can open it), so
  // no other account on the Mac can read the audio or plant a file in its place.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazzer-voice-'));
  const base = path.join(dir, 'note');
  const src = `${base}.src`;
  const wav = `${base}.wav`;
  const outPrefix = base;
  const txt = `${base}.txt`;
  try {
    fs.writeFileSync(src, buf, { mode: 0o600 });
    // WhatsApp voice notes are opus in ogg; whisper wants 16 kHz mono PCM.
    await run(FFMPEG, ['-nostdin', '-y', '-loglevel', 'error', '-protocol_whitelist', 'file', '-i', src, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
    await run(WHISPER, [
      '-m', MODEL, '-f', wav,
      '-l', 'auto',          // chats often mix languages
      '-otxt', '-of', outPrefix,
      '-nt', '-np',
      '-t', String(Math.max(2, Math.min(8, os.cpus().length - 2))),
    ]);
    const text = fs.readFileSync(txt, 'utf8').replace(/\s+/g, ' ').trim();
    if (!text) throw new Error('empty transcript');
    return text;
  } finally {
    // The audio never persists past the transcription attempt.
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function fmtSecs(s) {
  const n = Math.max(0, Math.round(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

export { log };
