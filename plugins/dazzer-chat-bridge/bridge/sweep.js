// Reader for the extraction step: prints chosen-chat WhatsApp messages captured
// since a time, grouped by chat, for an assistant to pull business items out
// of. Read-only and local.
//
// Nothing printed here carries a phone number or a WhatsApp chat id: chats and
// senders are named, numbers inside messages are replaced, and a chat with no
// known name is shown as "unnamed chat N". What this prints may end up in
// Dazzer, which other people read, so numbers stop here.
//
//   node sweep.js --since-last        since the last --mark (or the last 3 days)
//   node sweep.js <iso | epoch secs>  since a given time
//   node sweep.js --mark <newest>     record that everything up to it was handled (the read's `newest`)
//   node sweep.js --coverage          chosen chats that are active but saving nothing
//   node sweep.js --gaps              day-off catch-up reports
import fs from 'fs';
import path from 'path';
import { HOME, AUTH_DIR, WHITELIST_PATH, CHATS_CACHE_PATH, MSGS_PATH, GAP_REPORTS_PATH, readConfig } from './wa-common.js';
import { redactNumbers, isNumberish } from './redact.js';
import { makeCanon } from './watch.js';

const WATERMARK_PATH = path.join(HOME, 'watermark.json');
const arg = process.argv[2];

let cache = {}; try { cache = JSON.parse(fs.readFileSync(CHATS_CACHE_PATH, 'utf8')); } catch {}
const canon = makeCanon(AUTH_DIR);
// Names by the chat's one id: WhatsApp often names a chat under its private id, while its
// messages are stored under the phone id.
const names = {};
for (const [id, v] of Object.entries(cache)) {
  const name = v && v.name;
  if (!name) continue;
  if (cache[canon(id)]?.name && canon(id) !== id) continue;
  names[canon(id)] = name;
}
let rows = [];
// One damaged line is skipped and counted, never allowed to empty the whole read.
let damaged = 0;
try {
  for (const l of fs.readFileSync(MSGS_PATH, 'utf8').split('\n')) {
    if (!l.trim()) continue;
    try { rows.push(JSON.parse(l)); } catch { damaged++; }
  }
} catch {}
// The cursor: when a record was written (`cap`, ms), or its message time for records written before `cap` existed.
const at = (r) => (r.cap ? r.cap / 1000 : (r.ts || 0));

const unnamed = new Map();
function chatLabel(raw) {
  const id = canon(raw);
  const name = (cache[raw] && cache[raw].name) || names[id];
  if (name && !isNumberish(name)) return redactNumbers(name);
  if (!unnamed.has(id)) unnamed.set(id, `unnamed chat ${unnamed.size + 1}`);
  return unnamed.get(id);
}
function senderLabel(from, chatId) {
  if (from === 'me') return 'me';
  if (from && !isNumberish(from)) return redactNumbers(from);
  return String(chatId).endsWith('@g.us') ? 'a group member' : 'them';
}

if (arg === '--mark') {
  const v = String(process.argv[3] || '');
  const ts = v.includes('T') ? new Date(v).getTime() / 1000 : Number(v);
  if (!ts) { console.error('--mark needs `newest` from the last read'); process.exit(2); }
  fs.writeFileSync(WATERMARK_PATH, JSON.stringify({ lastTs: ts, markedAt: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify({ marked: new Date(ts * 1000).toISOString() }));
  process.exit(0);
}

if (arg === '--gaps') {
  let reports = [];
  try { reports = fs.readFileSync(GAP_REPORTS_PATH, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch {}
  for (const r of reports) for (const m of r.possible_misses || []) m.chat = isNumberish(m.chat) ? 'unnamed chat' : redactNumbers(m.chat);
  console.log(JSON.stringify(reports.slice(-10), null, 2));
  process.exit(0);
}

// Chosen chats where the collector SAW a message newer than the newest it SAVED,
// i.e. a chat that is active but being dropped.
if (arg === '--coverage') {
  let wl = []; try { wl = JSON.parse(fs.readFileSync(WHITELIST_PATH, 'utf8')).chats || []; } catch {}
  const iso = (s) => new Date(s * 1000).toISOString();
  const seenText = {};
  for (const [id, v] of Object.entries(cache)) {
    if (!v || !v.textTs) continue;
    const k = canon(id);
    seenText[k] = Math.max(seenText[k] || 0, v.textTs);
  }
  const saved = {};
  for (const r of rows) saved[canon(r.chat)] = Math.max(saved[canon(r.chat)] || 0, r.ts || 0);
  // A sighting older than a week with nothing seen after it is one old message
  // that was missed (often sent before the chat was chosen), on a chat that has
  // been quiet since: not a live gap, so it goes in old_unsaved, never in gaps.
  const WEEK = 7 * 86400;
  const now = Math.floor(Date.now() / 1000);
  const gaps = [];
  const old_unsaved = [];
  let tracked = 0;
  for (const chosenId of wl) {
    const c = canon(chosenId);
    const s = seenText[c] || 0;
    if (!s) continue;
    tracked++;
    if (s > (saved[c] || 0) + 60) {
      const entry = { chat: chatLabel(chosenId), last_text_seen: iso(s), last_saved: saved[c] ? iso(saved[c]) : null };
      (now - s > WEEK ? old_unsaved : gaps).push(entry);
    }
  }
  const untranscribed = rows.filter(r => r.untranscribed).length;
  console.log(JSON.stringify({ chosen_chats: wl.length, chats_with_text_seen: tracked, gaps, old_unsaved, untranscribed_voice_notes: untranscribed }, null, 2));
  process.exit(0);
}

let since;
if (arg === '--since-last') {
  let w = null; try { w = JSON.parse(fs.readFileSync(WATERMARK_PATH, 'utf8')); } catch {}
  since = (w && Number(w.lastTs)) || Math.floor(Date.now() / 1000) - 3 * 86400;
} else {
  since = arg ? (String(arg).includes('T') ? new Date(arg).getTime() / 1000 : Number(arg)) : 0;
}

// A relink replays WhatsApp's history sync, and a backfill page can overlap what is
// already captured: both write a message again, with a new write time. A message is
// one chat, one send time, one text (a voice note: its id), so a repeat of one already
// read before `since`, or already in this read, is dropped.
const keyOf = (r) => (r.kind === 'voice' && r.mid ? `${canon(r.chat)}|v|${r.mid}` : `${canon(r.chat)}|${r.ts}|${r.text}`);
const seen = new Set(rows.filter(r => at(r) <= since).map(keyOf));
const fresh = rows.filter(r => {
  if (at(r) <= since) return false;
  const k = keyOf(r);
  if (seen.has(k)) return false;
  seen.add(k); return true;
});
const byChat = {};
for (const r of fresh) (byChat[canon(r.chat)] ||= []).push(r);
const family = new Set((readConfig().family || []).map(n => String(n).trim().toLowerCase()));
const out = {
  since: new Date(since * 1000).toISOString(),
  // When the newest record read was written (a time, so no long digit run reaches the AI): pass it to --mark.
  newest: (() => { const n = fresh.reduce((m, r) => Math.max(m, at(r)), 0); return n ? new Date(n * 1000).toISOString() : null; })(),
  total_messages: fresh.length,
  damaged_lines_skipped: damaged,
  chats: {},
  // Chats the person marked as family: hold every item from them for their yes.
  hold_for_yes: [],
};
for (const [chat, msgs] of Object.entries(byChat)) {
  // Voice notes are written when their transcription finishes, so they land out
  // of order in the log. Sort so each chat reads as the conversation happened.
  msgs.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const name = chatLabel(chat);
  // Two chats can share a name ("Dana", or two numbers hidden alike): each keeps its own heading.
  let label = name;
  for (let n = 2; label in out.chats; n++) label = `${name} (${n})`;
  if (family.has(name.toLowerCase()) && !out.hold_for_yes.includes(label)) out.hold_for_yes.push(label);
  out.chats[label] = msgs.map(m => {
    const r = { at: m.at, from: senderLabel(m.from, chat), text: redactNumbers(m.text) };
    // A name or figure heard from speech is less reliable than one that was typed.
    if (m.kind === 'voice') r.voice_note = m.untranscribed ? 'not transcribed' : `transcribed, ${m.secs || 0}s`;
    return r;
  });
}
console.log(JSON.stringify(out, null, 2));
