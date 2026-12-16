// The collector's judgments that need no WhatsApp connection, kept here so they
// can be tested: one id per chat, the "connected but nothing arriving" alert, the
// day-off gap report, and when a history backfill has gone far enough.
import fs from 'fs';
import path from 'path';

// ---- one id per chat ----
// WhatsApp names a one-to-one chat either by a phone id (digits, then the
// s.whatsapp.net server) or by a private id (digits, then the lid server). The linked session keeps a map between them. Every
// comparison (chosen chats, saved records, backfill anchors, gap reports) goes
// through canon(), so one chat is never counted as two.
export function makeCanon(authDir) {
  const known = new Map();
  return function canon(id, alt) {
    if (!id || !String(id).endsWith('@lid')) return id;
    if (alt && alt.endsWith('@s.whatsapp.net')) return alt.replace(/:\d+@/, '@');
    const lid = id.slice(0, -4).split(':')[0];
    if (!known.has(lid)) {
      try {
        const phone = JSON.parse(fs.readFileSync(path.join(authDir, `lid-mapping-${lid}_reverse.json`), 'utf8'));
        if (phone) known.set(lid, String(phone));
      } catch {}
    }
    const p = known.get(lid);
    return p ? `${p}@s.whatsapp.net` : id;
  };
}

// ---- connected, but nothing arriving ----
// Due when, inside the active hours, no message event of any kind (from any chat,
// chosen or not) has arrived for limitMs. The quiet is counted from the start of
// today's active hours at the earliest, so a quiet night never raises it at 9.
export function silentAlertDue(now, lastActivityMs, { startHour = 9, endHour = 21, limitMs = 90 * 60 * 1000 } = {}) {
  const d = new Date(now);
  const h = d.getHours();
  if (h < startHour || h >= endHour || !lastActivityMs) return false;
  const start = new Date(d); start.setHours(startHour, 0, 0, 0);
  return now - Math.max(lastActivityMs, start.getTime()) > limitMs;
}

// ---- after a day off: was anything lost? ----
// A chosen chat whose last activity falls inside the gap while nothing from it
// was captured in that window is a possible miss.
export function gapReport({ rows, chosen, chats, from, to, canon = (x) => x }) {
  const inWindow = rows.filter(r => r.ts >= from && r.ts <= to);
  const perChat = new Map();
  for (const r of inWindow) perChat.set(canon(r.chat), (perChat.get(canon(r.chat)) || 0) + 1);
  const voice = inWindow.filter(r => r.kind === 'voice');
  const possible_misses = [];
  for (const id of chosen) {
    const meta = chats.get(id) || {};
    const active = Math.max(Number(meta.ts) || 0, Number(meta.textTs) || 0);
    if (active >= from && active <= to && !perChat.get(canon(id))) {
      possible_misses.push({ chat: meta.name || 'unnamed chat', last_active: new Date(active * 1000).toISOString() });
    }
  }
  return {
    kind: 'day-off-gap',
    gap_from: new Date(from * 1000).toISOString(),
    gap_to: new Date(to * 1000).toISOString(),
    gap_hours: Math.round((to - from) / 360) / 10,
    captured_in_gap: inWindow.length,
    chats_captured: perChat.size,
    voice_notes_in_gap: voice.length,
    voice_transcribed: voice.filter(r => !r.untranscribed).length,
    voice_untranscribed: voice.filter(r => r.untranscribed).length,
    possible_misses,
    written_at: new Date().toISOString(),
  };
}

// ---- history backfill paging ----
// Each page the phone returns asks for the next, until the oldest message is past
// the cutoff or the page budget is spent. Returns 'done' or 'next'.
export function backfillStep(target, oldestTs, maxPages) {
  target.pages++;
  return oldestTs <= target.cutoff || target.pages >= maxPages ? 'done' : 'next';
}
