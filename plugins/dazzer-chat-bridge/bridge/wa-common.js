// Shared helpers for the read-only WhatsApp bridge: where its data lives, the
// person's settings, a quiet logger (so Baileys' debug firehose can never
// balloon the log), a size-capped log writer we fully own, a status.json
// read/write (the real liveness signal), an alert, and a conservative auth-key
// pruner. Read-only: nothing here sends WhatsApp.
//
// Code and data live apart. The code ships in the plugin and is replaced on
// every update; everything personal (the linked session, the chosen chats, the
// captured messages, the settings) lives in WA_HOME, ~/.dazzer/whatsapp by
// default, so an update can never wipe a link or leak one person's chats into
// another person's copy.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import pino from 'pino';
import { redactNumbers } from './redact.js';

export const HOME = process.env.WA_HOME || path.join(os.homedir(), '.dazzer', 'whatsapp');
fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
export const AUTH_DIR = process.env.WA_AUTH_DIR || path.join(HOME, 'auth');
export const LOG_PATH = path.join(HOME, 'collector.log');
export const STATUS_PATH = path.join(HOME, 'status.json');
export const CONFIG_PATH = path.join(HOME, 'config.json');
export const WHITELIST_PATH = path.join(HOME, 'whitelist.json');
export const CHATS_CACHE_PATH = path.join(HOME, 'chats-cache.json');
export const MSGS_PATH = path.join(HOME, 'msgs.jsonl');
export const GAP_REPORTS_PATH = path.join(HOME, 'gap-reports.jsonl');
// Private id to phone id, learned from messages that carry both (watch.js makeCanon).
export const LID_MAP_PATH = path.join(HOME, 'lid-map.json');
export const CONSENT_PATH = path.join(HOME, 'consent.json');
const LOG_CAP_BYTES = 15 * 1024 * 1024;   // rotate collector.log past 15 MB

// ---- settings ----
// workdays.mode: 'every-day' (capture always), 'weekly' (the listed days only),
// or 'israel' (Sun-Thu minus Israeli office-closed days and their eves).
// alerts.command: optional argv run with the alert text appended, e.g. a Slack
// sender. Without it an alert is a macOS notification plus a log line.
// family: chat names (as sweep.js shows them) whose items wait for the person's yes.
export const DEFAULT_CONFIG = {
  workdays: { mode: 'every-day', days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
  port: 4599,
  alerts: { command: null },
  family: [],
};
export function readConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch {}
  return {
    ...DEFAULT_CONFIG, ...c,
    workdays: { ...DEFAULT_CONFIG.workdays, ...(c.workdays || {}) },
    alerts: { ...DEFAULT_CONFIG.alerts, ...(c.alerts || {}) },
  };
}
export function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
  return next;
}
// Always a whole number in the port range, whatever the environment or config file holds.
const asPort = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : 0; };
export const PORT = asPort(process.env.WA_PORT) || asPort(readConfig().port) || 4599;

// Baileys logger fully silenced: its per-frame debug output grows to gigabytes.
// A silent pino emits nothing, so collector.log has ONE writer (our log() below)
// and can be rotated without a held-fd race. The diagnostic signal that matters
// (connection state and close codes) is recorded by our own log() instead.
export function quietLogger() {
  return pino({ level: 'silent' });
}

// A log file WE own (Baileys no longer writes here), so rotating it is safe:
// there is no other writer holding the inode open.
export function log(line) {
  const stamp = new Date().toISOString();
  // One entry per line: text from the network (an error message, a chat name) cannot start a fake
  // entry or carry terminal control codes into the log.
  line = String(line).replace(/[\u0000-\u001f\u007f]+/g, ' ');
  // Numbers and chat ids never reach the log: an AI reads it when something goes wrong.
  line = redactNumbers(line);
  try {
    let size = 0;
    try { size = fs.statSync(LOG_PATH).size; } catch {}
    if (size > LOG_CAP_BYTES) {
      try { fs.renameSync(LOG_PATH, LOG_PATH + '.1'); } catch {}   // keep one prior generation
    }
    fs.appendFileSync(LOG_PATH, `${stamp} ${line}\n`);
  } catch {}
  // also to stdout for interactive/launchd bootstrap visibility
  try { process.stdout.write(`${stamp} ${line}\n`); } catch {}
}

export function readStatus() {
  try { return JSON.parse(fs.readFileSync(STATUS_PATH, 'utf8')); } catch { return {}; }
}
export function writeStatus(patch) {
  const cur = readStatus();
  const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
  try { fs.writeFileSync(STATUS_PATH, JSON.stringify(next, null, 2)); } catch {}
  return next;
}

// Ops alert. Rate-limited per key so a stuck loop cannot spam. Always a macOS
// notification and a log line; also the configured alerts.command when set.
// Never sends WhatsApp.
const _lastAlert = new Map();
export function alert(key, message, minGapMs = 60 * 60 * 1000) {
  const now = Date.now();
  if (_lastAlert.has(key) && now - _lastAlert.get(key) < minGapMs) return;
  _lastAlert.set(key, now);
  log(`ALERT: ${message}`);
  const note = `display notification ${JSON.stringify(message)} with title "Dazzer Chat Bridge"`;
  // Tests set WA_QUIET_ALERTS so a run does not pop notifications on the developer's Mac.
  if (!process.env.WA_QUIET_ALERTS) execFile('/usr/bin/osascript', ['-e', note], { timeout: 10000 }, () => {});
  const cmd = readConfig().alerts.command;
  if (Array.isArray(cmd) && cmd.length) {
    execFile(cmd[0], [...cmd.slice(1), message], { timeout: 20000 },
      (err) => { if (err) log(`ALERT command failed: ${err.message}`); });
  }
}

// ---- one number per data folder ----
// The chosen chats and captured messages belong to the number that was linked
// when they were made. If a different number is ever linked into the same
// folder (a shared Mac, a test number, a hand-me-down laptop), the new number
// must not inherit the previous person's chat list or messages. The owner is
// recorded at first link; a different number moves the previous person's files
// aside (kept, never read again by the collector) before anything is captured.
export const OWNER_PATH = path.join(HOME, 'owner.json');
// What one person's capture leaves behind. With no owner recorded, these mean someone else's chats.
const DATA_FILES = ['whitelist.json', 'chats-cache.json', 'msgs.jsonl', 'gap-reports.jsonl', 'watermark.json', 'pending-approval.jsonl', 'lid-map.json'];
// Moved aside together on a change of owner. The risk yes goes too: a new number says yes again.
const PERSONAL_FILES = [...DATA_FILES, 'config.json', 'consent.json'];
export function numberOf(jid) { return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, ''); }
export function readOwner() { try { return JSON.parse(fs.readFileSync(OWNER_PATH, 'utf8')).number || null; } catch { return null; } }
// null when the linked number matches the recorded owner (or none is recorded yet).
export function ownerMismatch(meJid) {
  const me = numberOf(meJid), owner = readOwner();
  if (!me || !owner || me === owner) return null;
  return { owner, linked: me };
}
// Someone who linked before owners were recorded: stamp the folder from the session still linked,
// so their chats stay theirs. Run by link.sh before it moves that session aside, and by the
// collector on start. Never overwrites a recorded owner. True when it stamped.
export function stampOwner(meJid) {
  const me = numberOf(meJid);
  if (!me || readOwner()) return false;
  fs.writeFileSync(OWNER_PATH, JSON.stringify({ number: me, since: new Date().toISOString(), stampedFrom: 'the session linked before owners were recorded' }, null, 2), { mode: 0o600 });
  return true;
}
// The person's recorded yes to the account risk, for the number linked now.
export function consentGiven() {
  try { return !!JSON.parse(fs.readFileSync(CONSENT_PATH, 'utf8')).acceptedAt; } catch { return false; }
}
// Called right after a successful link. Returns where a previous owner's files went, if anywhere.
// A different owner, or chats left with no owner recorded (whose they are cannot be known), are
// moved aside. A fresh folder keeps the yes the person gave just before linking.
export function claimOwner(meJid) {
  const me = numberOf(meJid);
  if (!me) return null;
  const owner = readOwner();
  let archived = null;
  const leftovers = PERSONAL_FILES.filter(f => fs.existsSync(path.join(HOME, f)));
  const strangers = owner ? owner !== me : DATA_FILES.some(f => fs.existsSync(path.join(HOME, f)));
  if (strangers && leftovers.length) {
    archived = path.join(HOME, `previous-owner-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.mkdirSync(archived, { recursive: true, mode: 0o700 });
    for (const f of leftovers) fs.renameSync(path.join(HOME, f), path.join(archived, f));
    log(`a different number was linked (or chats were left with no owner); ${leftovers.length} file(s) moved to ${archived}`);
  }
  fs.writeFileSync(OWNER_PATH, JSON.stringify({ number: me, since: new Date().toISOString() }, null, 2), { mode: 0o600 });
  return archived;
}

// Conservative auth pruning. Under a STABLE connection prekeys barely grow; the
// bloat comes from reconnect thrash generating fresh batches. Backstop only: drop pre-key
// files older than 14 days once there are more than 1500, always keeping the
// newest 1000 by id (covers WhatsApp's ~810 server-side set with margin). Never
// touches session/sender-key/app-state files, which decryption needs.
export function pruneAuth() {
  let names;
  try { names = fs.readdirSync(AUTH_DIR); } catch { return { pruned: 0 }; }
  const pre = names.filter(n => /^pre-key-\d+\.json$/.test(n));
  if (pre.length <= 1500) return { pruned: 0, preKeys: pre.length };
  const cutoff = Date.now() - 14 * 86400 * 1000;
  const withId = pre.map(n => ({ n, id: Number(n.match(/(\d+)/)[1]) })).sort((a, b) => a.id - b.id);
  const keepNewest = new Set(withId.slice(-1000).map(x => x.n));   // never drop newest 1000
  let pruned = 0;
  for (const { n } of withId) {
    if (keepNewest.has(n)) continue;
    const p = path.join(AUTH_DIR, n);
    try { if (fs.statSync(p).mtimeMs < cutoff) { fs.unlinkSync(p); pruned++; } } catch {}
  }
  if (pruned) log(`pruned ${pruned} stale pre-key files (had ${pre.length})`);
  return { pruned, preKeys: pre.length };
}
