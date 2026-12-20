// Always-on read-only WhatsApp collector + chat picker for Dazzer. It:
//   - connects with the stored (linked) session and captures whitelisted
//     messages into msgs.jsonl,
//   - RECONNECTS immediately through the post-pair 515 "restart required",
//   - backs off on other closes and TRIPS A WATCHDOG on a reconnect/badSession
//     loop (stops thrashing, raises an alert) instead of spinning to death,
//   - NEVER requests a pairing code (that is link.js's job): a bad half-paired
//     session can no longer be poisoned from here,
//   - exposes a real status (last-captured timestamp and connection state), so a
//     reader can tell "nothing came in" from "nothing was captured",
//   - keeps its own log size-capped and prunes the auth key store.
// Read-only: no send path is imported anywhere.
import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, fetchLatestWaWebVersion, DisconnectReason, downloadMediaMessage } from '@whiskeysockets/baileys';
import http from 'http';
import fs from 'fs';
import { HOME, AUTH_DIR, PORT, WHITELIST_PATH, CHATS_CACHE_PATH, MSGS_PATH, GAP_REPORTS_PATH, quietLogger, log, readStatus, writeStatus, alert, pruneAuth, ownerMismatch, stampOwner, consentGiven, LID_MAP_PATH } from './wa-common.js';
import { workdayVerdict, gateEnabled, dayKey, ensureIsraeliHolidays } from './workdays.js';
import { queueTranscription, transcriberReady, fmtSecs } from './transcribe.js';
import { localOnly, makeToken, tokenOk, acceptLink, prove, NO_SECRET, parseUrl } from './panel.js';
import { makeCanon, silentAlertDue, gapReport, backfillStep, isChosen, nameFromMessage } from './watch.js';

const wlPath = WHITELIST_PATH;
const cachePath = CHATS_CACHE_PATH;
const msgLogPath = MSGS_PATH;

// ---- watchdog / backoff tuning ----
const RECONNECT_WINDOW_MS = 120000;   // look at reconnects over the last 2 min
const RECONNECT_MAX = 12;             // more than this in the window == a loop
const LOOP_COOLDOWN_MS = 300000;      // after a loop trip, wait 5 min before retry
const MAX_BACKOFF_MS = 60000;
const STALE_OPEN_MS = 10 * 60 * 1000; // never reached 'open' this long -> alert

// ---- working-day gate ----
// Each person chooses at setup whether capture pauses on their days off, and
// which days those are (workdays.js). On a day off the socket is CLOSED (never
// logged out, so the link survives) and the collector idles; on the next working
// day it reconnects and WhatsApp delivers what queued while it was away.
// Kill switch: WA_WORKDAY_GATE=off. The setting is read again every minute, so a
// change made with setup.js takes effect without a restart.
const GATE_ON = gateEnabled();
const GATE_TICK_MS = 60 * 1000;
const GAP_REPORT_DELAY_MS = 15 * 60 * 1000;   // let the offline queue drain before judging it

function whitelistSet(){ try { return new Set(JSON.parse(fs.readFileSync(wlPath,'utf8')).chats||[]); } catch { return new Set(); } }
function chosenCanon(){ return new Set([...whitelistSet()].map(id => canon(id))); }
function textOf(m){ const x=m.message||{}; return x.conversation||x.extendedTextMessage?.text||x.imageMessage?.caption||x.videoMessage?.caption||''; }
// Unwrap the envelopes WhatsApp puts around a message (disappearing, view-once)
// so a voice note inside one is still seen as a voice note.
function contentOf(m){
  let x = m.message || {};
  for (let i=0; i<4 && x; i++) {
    const inner = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message || x.viewOnceMessageV2Extension?.message;
    if (!inner) break;
    x = inner;
  }
  return x || {};
}
// A voice note (or any audio attachment). textOf() reads it as an empty string,
// so it is picked up here; otherwise a chat that only sends voice notes would
// read as quiet instead of as a gap.
function voiceOf(m){
  const a = contentOf(m).audioMessage;
  if (!a) return null;
  return { seconds: Number(a.seconds) || 0, ptt: !!a.ptt };
}
const lastKey = new Map(); // chatId -> {key, ts}  (anchor for history backfill)
// One id per chat (watch.js): a chat WhatsApp names by its private @lid id and
// by its phone id is the same chat everywhere below.
const canon = makeCanon(AUTH_DIR, LID_MAP_PATH);
function loadWhitelist() { try { return JSON.parse(fs.readFileSync(wlPath, 'utf8')).chats || []; } catch { return []; } }
function saveWhitelist(ids) {
  fs.writeFileSync(wlPath, JSON.stringify({
    _comment: 'Only these chats are ever read. Managed from the control panel (node collector.js).',
    chats: ids,
  }, null, 2));
}

// ---- chat registry: id -> {name, ts (last-active seconds), group} ----
const chats = new Map();
try { for (const [id, v] of Object.entries(JSON.parse(fs.readFileSync(cachePath,'utf8')))) chats.set(id, v); } catch {}
let flushT = null;
function flush(){ if(flushT) return; flushT=setTimeout(()=>{ flushT=null; try{ fs.writeFileSync(cachePath, JSON.stringify(Object.fromEntries(chats))); }catch{} }, 1500); }
function note(c) {
  const id = c?.id || c?.jid;
  if (!id || id === 'status@broadcast') return;
  const prev = chats.get(id) || {};
  const real = c.name || c.subject || c.notify || c.verifiedName;
  const name = real || prev.name || id;
  const ts = Math.max(Number(c.conversationTimestamp) || 0, prev.ts || 0);
  chats.set(id, { ...prev, name, provisional: real ? false : !!prev.provisional, ts, group: id.endsWith('@g.us') }); flush();
}
function noteMsg(m) {
  const id = m.key?.remoteJid; if (!id || id === 'status@broadcast') return;
  const prev = chats.get(id) || {};
  const ts = Math.max(Number(m.messageTimestamp) || 0, prev.ts || 0);
  // A group is never named after whoever spoke first; a sender's own profile name is provisional.
  const { name, provisional } = nameFromMessage(prev, m);
  chats.set(id, { ...prev, name, provisional, ts, group: id.endsWith('@g.us') }); flush();
}
// Last message seen per chat (text OR voice note), saved or not. `sweep.js --coverage` compares
// it with what msgs.jsonl holds, so a chosen chat that is active but saving
// nothing shows up in that report instead of hiding.
function noteText(id, ts) {
  if (!id || !ts || id === 'status@broadcast') return;
  const prev = chats.get(id) || {};
  if (ts <= (prev.textTs || 0)) return;
  chats.set(id, { ...prev, name: prev.name || id, group: id.endsWith('@g.us'), textTs: ts }); flush();
}

// ---- capture bookkeeping ----
let lastCapturedTs = readStatus().lastCapturedTs || 0;
// Message ids already written. A relink replays history, and transcribing the
// same voice note twice costs real minutes, so a note is claimed by id once.
const seenMids = new Set();
try {
  for (const line of fs.readFileSync(msgLogPath, 'utf8').split('\n')) {
    if (!line) continue;
    try { const r = JSON.parse(line); if (r.mid) seenMids.add(r.mid); } catch {}
  }
} catch {}

// `cap` is when the record was written. The read cursor follows it, not the message's own time,
// because a voice note is written when its transcription ends and a backfill writes old messages.
function writeRecord(rec) {
  rec.cap = Date.now();
  fs.appendFileSync(msgLogPath, JSON.stringify(rec) + '\n');
  if (rec.mid) seenMids.add(rec.mid);
  if (rec.ts > lastCapturedTs) {
    lastCapturedTs = rec.ts;
    writeStatus({ lastCapturedTs: rec.ts, lastCapturedAt: new Date(rec.ts*1000).toISOString() });
  }
}

// ---- voice notes: transcribed on this machine, never uploaded ----
const VOICE_HIST_MAX_AGE_MS = 14 * 86400 * 1000;  // don't re-transcribe an old backlog on a relink
let voiceQueued = 0, voiceOk = 0, voiceFailed = 0;
function voiceStatus(){ writeStatus({ voice: { queued: voiceQueued, transcribed: voiceOk, failed: voiceFailed, ready: transcriberReady() } }); }

// A voice note is captured like any other message: downloaded, transcribed
// locally, written as text. If any of that fails it is STILL written, as a
// placeholder naming its length, so the reader can say a note arrived even when
// it cannot say what was in it. A voice note never vanishes silently again.
function captureVoice(m, rec, v, histFlag) {
  const mid = m.key?.id;
  if (mid && seenMids.has(mid)) return;
  if (mid) seenMids.add(mid);          // claim now: no double-queue inside one run
  const label = v.ptt ? 'voice note' : 'audio';
  const stamp = `${label}, ${fmtSecs(v.seconds)}`;
  const base = { ...rec, kind: 'voice', ptt: v.ptt, secs: v.seconds, mid };
  if (histFlag && Date.now() - rec.ts * 1000 > VOICE_HIST_MAX_AGE_MS) {
    return writeRecord({ ...base, text: `[${stamp}: older than 14 days, not transcribed]`, untranscribed: true });
  }
  voiceQueued++; voiceStatus();
  (async () => {
    try {
      const buf = await downloadMediaMessage(m, 'buffer', {}, { logger: quietLogger(), reuploadRequest: SOCK?.updateMediaMessage });
      const text = await queueTranscription(buf, mid);
      voiceOk++;
      writeRecord({ ...base, text });
      log(`${label} transcribed (${fmtSecs(v.seconds)}, ${text.length} chars)`);
    } catch (e) {
      voiceFailed++;
      writeRecord({ ...base, text: `[${stamp}: could not transcribe]`, untranscribed: true });
      log(`${label} NOT transcribed (${fmtSecs(v.seconds)}): ${e.message}`);
      if (voiceFailed >= 5 && voiceOk === 0) {
        alert('wa-voice', `WhatsApp voice notes are not transcribing (${voiceFailed} in a row). They are being logged as placeholders, so a read says a note arrived but not what was said.`);
      }
    }
    voiceStatus();
  })();
}

// ---- on-demand backfill paging (see /backfill) ----
// The phone answers a history request one page at a time; each page that comes
// back asks for the next, until the requested number of days is covered.
const BACKFILL_PAGE = 50, BACKFILL_MAX_PAGES = 10;
const backfillTargets = new Map(); // raw chat id -> { cutoff (unix s), pages }
function continueBackfill(ms) {
  if (!backfillTargets.size || !SOCK) return;
  const oldest = new Map();
  for (const m of ms) {
    const id = m.key?.remoteJid, ts = Number(m.messageTimestamp) || 0;
    if (!id || !m.key?.id || !backfillTargets.has(id)) continue;
    if (!oldest.has(id) || ts < oldest.get(id).ts) oldest.set(id, { key: m.key, ts });
  }
  for (const [id, o] of oldest) {
    const t = backfillTargets.get(id);
    if (backfillStep(t, o.ts, BACKFILL_MAX_PAGES) === 'done') { backfillTargets.delete(id); log(`backfill done (${t.pages} pages, back to ${new Date(o.ts * 1000).toISOString()})`); continue; }
    SOCK.fetchMessageHistory(BACKFILL_PAGE, o.key, o.ts).catch(e => { backfillTargets.delete(id); log(`backfill paging stopped: ${e.message}`); });
  }
}

function captureMessage(m, histFlag) {
  // Belt and braces: if a socket somehow outlives enterPause(), a day off still
  // writes nothing. The gate's promise is that capture is closed, not that the
  // close call is guaranteed to have landed.
  if (paused) return;
  const id = m.key?.remoteJid; if (!id) return;
  // remoteJidAlt is the SENDER's phone alias (decode-wa-message.js:180). On a
  // message the owner sent, that is their own number, so only trust it on incoming ones.
  // A chat chosen by either of its ids is captured, and messages carrying both teach the link.
  const chosenNow = isChosen(canon, whitelistSet(), m.key);
  const nid = canon(id, m.key?.fromMe ? undefined : m.key?.remoteJidAlt);
  const body = textOf(m);
  const voice = body ? null : voiceOf(m);
  if (!body && !voice) return;
  const ts = Number(m.messageTimestamp) || 0;
  noteText(id, ts);                    // sighting covers voice too
  if (!chosenNow) return;
  const rec = { chat: nid, at: new Date(ts*1000).toISOString(), from: m.key.fromMe ? 'me' : (m.pushName || m.key.participant || id), ts };
  if (histFlag) rec.hist = true;
  if (voice) return captureVoice(m, rec, voice, histFlag);
  // A relink or backfill delivers a message again: write it once.
  const mid = m.key?.id;
  if (mid && seenMids.has(mid)) return;
  writeRecord({ ...rec, mid, text: body });
}

const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
// WhatsApp rejects a stale client version with close 405. A version fetched once
// at boot can go stale overnight, after which every reconnect fails. Prefer the
// live WhatsApp Web version, fall back to Baileys' pinned one, and fetch again on
// every 405 so a long-running collector follows WhatsApp's version bumps.
async function pickVersion() {
  try { const r = await fetchLatestWaWebVersion(); if (r?.version) return r.version; } catch {}
  return (await fetchLatestBaileysVersion()).version;
}
let version = await pickVersion();

let SOCK = null;
let reconnectTimes = [];
let backoffN = 0;
let stopped = false;             // set on loggedOut: needs relink, do not reconnect
let firstOpenSeen = false;
let downSince = 0;               // when the current outage began; 0 while connected
let lastEventAt = Date.now();    // last message event of any kind (silent-while-open watchdog)
let lastMessageAt = 0;           // last message event, never reset by a recycle (the alert reads this)
const bootAt = Date.now();

// Linked = pair-success happened (creds.me AND creds.account). Not
// creds.registered: Baileys sets that only on the pairing-code path and never
// reads it, so a QR-linked session would look unlinked forever.
function linked() { return !!(state.creds?.me?.id && state.creds?.account); }

// ---- the gate itself ----
let paused = false;
let pauseStartTs = Number(readStatus().pauseStartTs) || 0;   // survives a restart mid-pause
let gateDay = null, gateWork = true, gateCheckedAt = 0;
const GATE_CACHE_MS = 5 * 60 * 1000;   // re-ask, so a changed setting or holiday list takes effect same-day
function isWorkdayToday() {
  const key = dayKey();
  if (key === gateDay && Date.now() - gateCheckedAt < GATE_CACHE_MS) return gateWork;
  const v = workdayVerdict();
  if (key !== gateDay) log(`working-day gate: ${v.reason}`);
  gateDay = key; gateWork = v.work; gateCheckedAt = Date.now();
  return v.work;
}

function enterPause() {
  if (paused) return;
  paused = true;
  if (!pauseStartTs) pauseStartTs = Math.floor(Date.now() / 1000);
  writeStatus({ state: 'paused', linked: linked(), pauseStartTs, note: 'day off: connection closed by the working-day gate' });
  log(`day off -> pausing capture (gap starts ${new Date(pauseStartTs*1000).toISOString()})`);
  // end() is async: a rejection here must not become an unhandled crash.
  const dying = SOCK;
  SOCK = null;
  try { Promise.resolve(dying?.end(new Error('working-day gate: day off'))).catch(() => {}); } catch {}
}

function leavePause() {
  if (!paused) return;
  paused = false;
  const from = pauseStartTs, to = Math.floor(Date.now() / 1000);
  pauseStartTs = 0;
  writeStatus({ state: 'connecting', pauseStartTs: 0, note: 'working day: reconnecting and catching up' });
  log(`working day -> resuming capture${from ? ` (catching up on ${new Date(from*1000).toISOString()} -> now)` : ''}`);
  backoffN = 0; reconnectTimes = [];
  connect();
  if (from) setTimeout(() => writeGapReport(from, to), GAP_REPORT_DELAY_MS);
}

function gateTick() {
  if (stopped || !linked()) return;
  if (!gateEnabled()) { leavePause(); return; }   // switched to every day: capture now
  gateCheckedAt = 0;                               // re-read the setting this tick
  if (isWorkdayToday()) leavePause(); else enterPause();
}

// After a day-off gap, was anything actually lost? WhatsApp tells us on reconnect
// when each chat was last active. A chosen chat whose last activity falls inside
// the gap while nothing from it was captured in that window is written down as a
// possible miss instead of being assumed away. Voice notes in the window are
// counted separately: whether audio that old can still be fetched and transcribed
// is the open question this gate was built to answer.
function writeGapReport(from, to) {
  let rows = [];
  try {
    rows = fs.readFileSync(msgLogPath, 'utf8').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch {}
  const report = gapReport({ rows, chosen: [...whitelistSet()], chats, from, to, canon });
  try { fs.appendFileSync(GAP_REPORTS_PATH, JSON.stringify(report) + '\n'); } catch {}
  log(`gap report: ${report.captured_in_gap} messages across ${report.chats_captured} chats caught up; voice notes ${report.voice_transcribed}/${report.voice_notes_in_gap} transcribed; ${report.possible_misses.length} possible miss(es)`);
}

function scheduleReconnect(delay) {
  if (stopped || paused) return;
  setTimeout(connect, delay);
}

function connect() {
  if (stopped || paused) return;
  const now = Date.now();
  reconnectTimes = reconnectTimes.filter(t => now - t < RECONNECT_WINDOW_MS);
  reconnectTimes.push(now);
  if (reconnectTimes.length > RECONNECT_MAX) {
    // Reconnect loop (the badSession/can't-decrypt thrash). Stop, alert, cool down.
    writeStatus({ state: 'loop', note: `reconnect loop: ${reconnectTimes.length} in ${RECONNECT_WINDOW_MS/1000}s` });
    alert('wa-loop', `WhatsApp collector hit a reconnect loop (${reconnectTimes.length}/${RECONNECT_WINDOW_MS/1000}s). Cooling down 5m. It may need a relink.`);
    reconnectTimes = [];
    setTimeout(connect, LOOP_COOLDOWN_MS);
    return;
  }

  writeStatus({ state: 'connecting', linked: linked(), registered: undefined });
  const sock = makeWASocket({
    version, auth: state, logger: quietLogger(),
    markOnlineOnConnect: false, syncFullHistory: false,
  });
  SOCK = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messaging-history.set', ({ chats: cs = [], contacts = [], messages: ms = [] }) => {
    lastEventAt = Date.now();
    if (ms.length) lastMessageAt = Date.now();
    cs.forEach(note); contacts.forEach(note);
    for (const m of ms) captureMessage(m, true);
    continueBackfill(ms);
  });
  sock.ev.on('chats.upsert', (cs = []) => cs.forEach(note));
  sock.ev.on('chats.update', (cs = []) => cs.forEach(note));
  sock.ev.on('contacts.upsert', (cs = []) => cs.forEach(note));
  sock.ev.on('contacts.update', (cs = []) => cs.forEach(note));
  sock.ev.on('messages.upsert', ({ messages }) => {
    lastEventAt = Date.now();
    lastMessageAt = Date.now();
    for (const m of messages) {
      noteMsg(m);
      if (m.key?.remoteJid && m.key?.id) lastKey.set(canon(m.key.remoteJid, m.key.fromMe ? undefined : m.key.remoteJidAlt), { key: m.key, ts: Number(m.messageTimestamp) || 0 });
      captureMessage(m, false);
    }
  });

  sock.ev.on('connection.update', (u) => {
    if (u.connection === 'open') {
      firstOpenSeen = true;
      downSince = 0;
      lastEventAt = Date.now();
      backoffN = 0;
      reconnectTimes = [];
      writeStatus({ state: 'open', linked: linked(), registered: undefined, me: state.creds?.me?.id || null, lastOpenAt: new Date().toISOString(), note: '' });
      log('connection open');
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (!downSince) downSince = Date.now();
      if (code === DisconnectReason.loggedOut) {
        stopped = true;
        writeStatus({ state: 'loggedout', note: 'logged out by server: link again with /chat-bridge' });
        alert('wa-loggedout', 'WhatsApp collector was logged out. Capture is down until you link again (/chat-bridge link).');
        log('LOGGED OUT: not reconnecting; needs relink');
        return;
      }
      if (paused) {
        // The gate closed this socket on purpose. Stay down until the next working day.
        log(`close ${code} while paused: staying down until the next working day`);
        writeStatus({ state: 'paused', note: 'day off: connection closed by the working-day gate' });
        return;
      }
      if (code === DisconnectReason.restartRequired) {
        log('close 515 restartRequired: reconnecting immediately');
        writeStatus({ state: 'reconnecting', note: '515 restart' });
        return scheduleReconnect(0);
      }
      if (code === 405) {
        // Client version rejected: fetch the current one before the next attempt.
        pickVersion().then(v => { if (v.join('.') !== version.join('.')) { log(`405: client version ${version.join('.')} -> ${v.join('.')}`); version = v; } }).catch(() => {});
      }
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** backoffN++);
      log(`close ${code}: reconnecting in ${delay}ms`);
      writeStatus({ state: 'reconnecting', note: `close ${code}` });
      scheduleReconnect(delay);
    }
  });
}

// ---- liveness monitor: alert if we can never reach 'open' ----
setInterval(() => {
  if (stopped || paused || firstOpenSeen) return;
  if (Date.now() - bootAt > STALE_OPEN_MS) {
    alert('wa-noopen', `WhatsApp collector has not reached a connected state in ${STALE_OPEN_MS/60000}m. Likely needs a relink.`);
  }
}, 60000);

// ---- liveness monitor: a working connection that drops and stays down ----
// The never-opened check above skips once the first open is seen, and the loop
// guard only trips on rapid reconnects, so a slow retry loop could stay silent
// for hours. Alert (hourly at most) after 30 minutes down.
const DOWN_ALERT_MS = 30 * 60 * 1000;
setInterval(() => {
  if (stopped || paused || !firstOpenSeen || !downSince) return;
  if (Date.now() - downSince > DOWN_ALERT_MS) {
    alert('wa-down', `WhatsApp collector has been disconnected for ${Math.round((Date.now() - downSince) / 60000)}m (last error: ${readStatus().note || 'unknown'}). Nothing is being captured.`);
  }
}, 60000);

// ---- liveness monitor: a connection that says 'open' but receives nothing ----
// A socket can stay 'open' while WhatsApp stops pushing live messages; they then
// arrive in a burst on the next reconnect, sometimes hours late. After 20 minutes
// with no message event of any kind, recycle the socket (a reconnect pulls the
// backlog), and alert when nothing has been captured for 90 minutes in the day.
const SILENT_RECYCLE_MS = 20 * 60 * 1000;
const SILENT_ALERT_MS = 90 * 60 * 1000;
setInterval(() => {
  if (stopped || paused || !firstOpenSeen || downSince || !SOCK) return;
  const quiet = Date.now() - lastEventAt;
  if (quiet > SILENT_RECYCLE_MS) {
    log(`silent ${Math.round(quiet / 60000)}m while open: recycling the socket to pull any backlog`);
    lastEventAt = Date.now();
    try { SOCK.end(new Error('silent watchdog')); } catch (e) { log(`silent recycle failed: ${e.message}`); }
  }
  // Any message from any chat counts as life: quiet chosen chats are normal, a
  // connection that delivers nothing at all is not. The quiet is counted from the
  // start of the day's active hours, so a quiet night never raises this at 9.
  const lastActivity = Math.max(lastMessageAt, (Number(readStatus().lastCapturedTs) || 0) * 1000);
  if (silentAlertDue(Date.now(), lastActivity)) {
    alert('wa-silent', `WhatsApp collector is connected but no message has arrived from any chat for ${Math.round((Date.now() - lastActivity) / 60000)}m. Messages may be arriving late or not at all.`, 3 * 3600 * 1000);
  }
}, 60000);

// ---- daily auth prune (backstop; a stable connection is the real fix) ----
pruneAuth();
setInterval(pruneAuth, 24 * 3600 * 1000);

// ---- start (or stay idle if not linked) ----
// Someone who linked before owners were recorded: their folder is stamped from this session.
if (linked() && stampOwner(state.creds?.me?.id)) log('owner recorded from the linked session (linked before owners were recorded)');
const mismatch = linked() ? ownerMismatch(state.creds?.me?.id) : null;
if (mismatch) {
  // Never capture into another person's chat list. link.sh moves their files
  // aside when a new number is linked; reaching here means that step was skipped.
  stopped = true;
  writeStatus({ state: 'owner-mismatch', linked: true, note: 'this folder holds another number\'s chats; link again with link.sh, which moves them aside' });
  alert('wa-owner', 'WhatsApp capture is stopped: the linked number is not the one this folder belongs to. Link again with /chat-bridge so the previous chats are moved aside first.');
  log(`owner mismatch (folder belongs to a different number than the one linked); not capturing`);
} else if (linked() && !consentGiven()) {
  // A number linked into this folder without its own yes to the account risk (a different number
  // replaced the previous owner): nothing is captured until the person says yes.
  stopped = true;
  writeStatus({ state: 'needs-consent', linked: true, note: 'a different number was linked: show the risk again, then node setup.js accept-risk' });
  alert('wa-consent', 'WhatsApp capture is waiting: the newly linked number needs a yes to the account risk. Say /chat-bridge in Claude Code.');
  log('linked, but no yes to the account risk for this number; not capturing until it is given');
  const waitForYes = setInterval(() => {
    if (!consentGiven()) return;
    clearInterval(waitForYes);
    stopped = false;
    log('yes to the account risk recorded; connecting');
    connect();
  }, 60000);
} else if (!linked()) {
  stopped = true;
  writeStatus({ state: 'unlinked', linked: false, registered: undefined, me: state.creds?.me?.id || null, note: 'not linked: link with /chat-bridge; collector idle (will not pair)' });
  log('not linked, staying idle and NOT pairing. Link with /chat-bridge.');
} else if (GATE_ON && !isWorkdayToday()) {
  // Booted on a day off: do not connect at all. The ticker brings it up on the
  // next working day and reports what it caught up on.
  paused = true;
  if (!pauseStartTs) pauseStartTs = Math.floor(Date.now() / 1000);
  writeStatus({ state: 'paused', linked: true, me: state.creds?.me?.id || null, pauseStartTs, note: 'day off: not connecting (working-day gate)' });
  log('starting on a day off -> idle until the next working day');
} else {
  connect();
}
if (GATE_ON) ensureIsraeliHolidays();
else log('working-day gate is off: capturing every day');
setInterval(gateTick, GATE_TICK_MS);

// ---- HTTP: picker UI + real status ----
const TOKEN = makeToken(HOME);
// A malformed request (one for `//` cannot be parsed) or any other error answers 400; it must
// never end the process, since anyone on the Mac can reach the port.
const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    log(`control page: request failed: ${e.message}`);
    try { if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('bad request'); } catch {}
  });
});
async function handle(req, res) {
  if (!parseUrl(req)) { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('bad request'); }
  const refused = localOnly(req, PORT);
  if (refused) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end(`refused: ${refused}`); }
  if (acceptLink(req, res, TOKEN, PORT)) return;
  if (req.url && req.url.startsWith('/whoami')) {
    const n = parseUrl(req).searchParams.get('n') || '';
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end(prove(TOKEN, n));
  }
  const st = readStatus();
  const changes = req.url === '/save' || (req.url && req.url.startsWith('/backfill'));
  if (changes && req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end('POST only'); }
  if (changes && !tokenOk(req, TOKEN)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('refused: no token'); }
  if (req.url && req.url.startsWith('/backfill')) {
    const days = Number(parseUrl(req).searchParams.get('days') || 7);
    const wl = [...whitelistSet()];
    let requested = 0; const noAnchor = [];
    for (const id of wl) {
      const a = lastKey.get(canon(id));
      if (a && a.key && SOCK) {
        backfillTargets.set(a.key.remoteJid, { cutoff: Math.floor(Date.now() / 1000) - days * 86400, pages: 0 });
        try { await SOCK.fetchMessageHistory(BACKFILL_PAGE, a.key, a.ts); requested++; } catch (e) { log(`backfill request failed: ${e.message}`); }
      }
      else noAnchor.push(id);
    }
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify({ days, whitelisted: wl.length, history_requested: requested, no_anchor_yet: noAnchor.length }));
  }
  if (req.url === '/health') {
    // Only OK when actually linked AND connected, never unconditionally.
    // `paused` is healthy too: the working-day gate closed the connection on
    // purpose, and a day off must not read as a broken collector.
    const ok = st.linked && (st.state === 'open' || st.state === 'paused');
    res.writeHead(ok ? 200 : 503, { 'Content-Type': 'text/plain' });
    return res.end(ok ? (st.state === 'paused' ? 'ok:paused-day-off' : 'ok') : `not-ok:${st.state || 'unknown'}`);
  }
  if (req.url === '/status') {
    // The person's own number stays in status.json on this Mac; what is served says only whether
    // one is linked, since an AI reads this answer.
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ...st, me: st.me ? 'linked number (hidden)' : null }, null, 2));
  }
  if (req.url === '/count') { res.writeHead(200); return res.end(String(chats.size)); }
  if (req.method === 'POST' && req.url === '/save') {
    let body = ''; req.on('data', d => { body += d; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try {
        const ids = JSON.parse(body);
        if (!Array.isArray(ids) || !ids.every(x => typeof x === 'string')) throw new Error('not a list of chat ids');
        saveWhitelist(ids); res.writeHead(200); res.end('ok');
      } catch { res.writeHead(400); res.end('bad'); }
    });
    return;
  }
  // The chat list (names and ids) goes only to the owner: the port is shared by every Mac user.
  if (!tokenOk(req, TOKEN)) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end(NO_SECRET); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(page(req.bridgeSession || ''));
}
// A taken port (another Mac user's collector, or any program) must not crash capture: say so, keep
// capturing, and try again every minute.
server.on('error', (e) => {
  const why = e.code === 'EADDRINUSE' ? `port ${PORT} is in use by another program` : e.message;
  log(`control page could not open: ${why}; capture goes on, trying again in a minute`);
  writeStatus({ panel: e.code === 'EADDRINUSE' ? `port ${PORT} in use: the chat picker is down` : `down: ${e.message}` });
  alert('panel-port', `The chat picker could not open: ${why}. Capture goes on.`);
  setTimeout(() => server.listen(PORT, '127.0.0.1'), 60000);
});
server.on('listening', () => { writeStatus({ panel: 'ok' }); log(`control panel + status on http://localhost:${PORT}`); });
server.listen(PORT, '127.0.0.1');

function page(sid) {
  const selected = loadWhitelist();
  const data = [...chats.entries()].map(([id, v]) => ({ id, name: String(v.name) + (v.provisional ? ' (their profile name, not yet confirmed)' : ''), ts: v.ts || 0, group: !!v.group }));
  return `<!doctype html><meta charset="utf-8"><title>WhatsApp chats</title>
<style>
 body{font:15px/1.5 -apple-system,system-ui,sans-serif;max-width:900px;margin:32px auto;padding:0 20px;color:#111}
 h1{font-size:20px;margin:0 0 4px} .sub{color:#666;margin:0 0 16px}
 .controls{display:flex;gap:10px;margin-bottom:16px}
 input,select{font:15px inherit;padding:8px 10px;border:1px solid #ccc;border-radius:8px}
 #q{flex:1}
 .cols{display:flex;gap:20px;align-items:flex-start}
 .col{flex:1;min-width:0} .col h2{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#888;margin:0 0 8px}
 .list{border:1px solid #eee;border-radius:10px;max-height:56vh;overflow:auto}
 .row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #f2f2f2}
 .row:last-child{border-bottom:0}
 .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .kind{color:#bbb;font-size:11px} .when{color:#aaa;font-size:11px;white-space:nowrap}
 button{font:inherit;border:0;border-radius:7px;cursor:pointer}
 .mini{background:#f0f0f0;padding:4px 10px} .mini.rm{background:#fbe9e9;color:#a02020}
 #save{margin-top:16px;padding:11px 20px;background:#111;color:#fff;font-size:15px}
 .empty{color:#bbb;padding:16px;text-align:center}
</style>
<h1>Chats scanned into Dazzer</h1>
<p class="sub">Search covers all your chats. The time filter only applies when the search box is empty. Read-only, on your machine only.</p>
<div class="controls">
 <input id="q" placeholder="Search name or number">
 <select id="win">
  <option value="30">Active last 30 days</option>
  <option value="90">Active last 90 days</option>
  <option value="0">All chats</option>
 </select>
</div>
<div class="cols">
 <div class="col"><h2>Available</h2><div id="avail" class="list"></div></div>
 <div class="col"><h2>Selected (<span id="n">0</span>)</h2><div id="sel" class="list"></div></div>
</div>
<button id="save">Save</button>
<script>
const SID = ${JSON.stringify(sid)};
history.replaceState(null, '', '/');
const CHATS = ${JSON.stringify(data).replace(/</g, '\\u003c')};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const SEL = new Set(${JSON.stringify(selected).replace(/</g, '\\u003c')});
const byId = Object.fromEntries(CHATS.map(c => [c.id, c]));
const now = Math.floor(Date.now()/1000);
function ago(ts){ if(!ts) return ''; const d=Math.floor((now-ts)/86400); if(d<=0)return 'today'; if(d===1)return '1d'; if(d<30)return d+'d'; if(d<365)return Math.floor(d/30)+'mo'; return Math.floor(d/365)+'y'; }
function render(){
 const q=document.getElementById('q').value.trim().toLowerCase();
 const win=+document.getElementById('win').value;
 const cut= win? now - win*86400 : 0;
 let pool=CHATS.filter(c=>!SEL.has(c.id));
 pool = q ? pool.filter(c=> c.name.toLowerCase().includes(q) || c.id.includes(q))
          : (win ? pool.filter(c=> c.ts>=cut) : pool);
 const avail=pool.sort((a,b)=>b.ts-a.ts).slice(0,400);
 document.getElementById('avail').innerHTML = avail.length? avail.map(c=>
   '<div class="row"><span class="nm">'+esc(c.name)+'</span>'+(c.group?'<span class="kind">group</span>':'')+'<span class="when">'+ago(c.ts)+'</span><button class="mini" data-add="'+esc(c.id)+'">Add</button></div>'
 ).join('') : '<div class="empty">'+(!q && win && CHATS.some(c=>!SEL.has(c.id)) ? 'No chat was active in that window. Choose "All" above to see every chat.' : 'No matches')+'</div>';
 const sel=[...SEL].map(id=>byId[id]).filter(Boolean).sort((a,b)=>b.ts-a.ts);
 document.getElementById('sel').innerHTML = sel.length? sel.map(c=>
   '<div class="row"><span class="nm">'+esc(c.name)+'</span>'+(c.group?'<span class="kind">group</span>':'')+'<button class="mini rm" data-rm="'+esc(c.id)+'">Remove</button></div>'
 ).join('') : '<div class="empty">Nothing selected yet</div>';
 document.getElementById('n').textContent = SEL.size;
}
document.addEventListener('click', e=>{
 const a=e.target.getAttribute('data-add'); const r=e.target.getAttribute('data-rm');
 if(a){ SEL.add(a); render(); } if(r){ SEL.delete(r); render(); }
});
document.getElementById('q').addEventListener('input', render);
document.getElementById('win').addEventListener('change', render);
document.getElementById('save').addEventListener('click', ()=>{
 const b=document.getElementById('save');
 fetch('/save',{method:'POST',headers:{'Content-Type':'application/json','X-Bridge-Session':SID},body:JSON.stringify([...SEL])})
  .then((r)=>{ if(!r.ok) throw new Error(r.status); b.textContent='Saved ✓'; setTimeout(()=>b.textContent='Save',1500); })
  .catch(()=>{ b.textContent='Not saved'; alert('Not saved: this page is out of date (the collector restarted or 12 hours passed). Open it again with: node open-panel.js'); });
});
render();
</script>`;
}
