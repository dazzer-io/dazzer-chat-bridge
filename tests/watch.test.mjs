// The collector's watchdogs and bookkeeping, tested without a WhatsApp connection:
// the "connected but nothing arriving" alert, one id per chat (a chat known by its private @lid id
// and by its phone id is one chat), the day-off gap report, and the backfill page budget.
// Run: node --test tests/watch.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { silentAlertDue, makeCanon, gapReport, backfillStep } from '../plugins/dazzer-chat-bridge/bridge/watch.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SWEEP = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge', 'sweep.js');
const at = (day, hh, mm = 0) => new Date(2026, 2, day, hh, mm).getTime();   // local time, March 2026
const MIN = 60 * 1000;

test('a quiet night does not raise the alert at the start of the day', () => {
  const lastNight = at(2, 22);
  for (const [hh, mm] of [[9, 0], [9, 5], [10, 0], [10, 29]]) {
    assert.equal(silentAlertDue(at(3, hh, mm), lastNight), false, `raised at ${hh}:${mm}`);
  }
});

test('nothing for 90 minutes into the day raises it', () => {
  assert.equal(silentAlertDue(at(3, 10, 31), at(2, 22)), true);
  assert.equal(silentAlertDue(at(3, 15, 0), at(3, 13, 0)), true);
});

test('recent activity, or outside the active hours, does not raise it', () => {
  assert.equal(silentAlertDue(at(3, 15, 0), at(3, 14, 0)), false);
  assert.equal(silentAlertDue(at(3, 22, 0), at(3, 12, 0)), false);
  assert.equal(silentAlertDue(at(3, 8, 0), at(2, 12, 0)), false);
  assert.equal(silentAlertDue(at(3, 12, 0), 0), false, 'never captured anything yet');
});

// Invented ids, assembled at run time.
const lidDigits = '5550' + '1234' + '5678';
const phoneDigits = '1415' + '555' + '0142';
const LID = `${lidDigits}@lid`;
const PHONE = `${phoneDigits}@s.whatsapp.net`;
const withMapping = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-watch-'));
  fs.mkdirSync(path.join(home, 'auth'));
  fs.writeFileSync(path.join(home, 'auth', `lid-mapping-${lidDigits}_reverse.json`), JSON.stringify(phoneDigits));
  return home;
};

test('a chat known by its @lid id and its phone id is one chat', () => {
  const home = withMapping();
  const canon = makeCanon(path.join(home, 'auth'));
  assert.equal(canon(LID), PHONE);
  assert.equal(canon(PHONE), PHONE);
  fs.rmSync(home, { recursive: true, force: true });
});

test('the gap report does not call a chosen @lid chat missed when its messages were saved', () => {
  const home = withMapping();
  const canon = makeCanon(path.join(home, 'auth'));
  const report = gapReport({
    rows: [{ chat: PHONE, ts: 150, text: 'the term sheet' }],
    chosen: [LID],
    chats: new Map([[LID, { name: 'Dana', ts: 160 }]]),
    from: 100, to: 200, canon,
  });
  assert.equal(report.possible_misses.length, 0, JSON.stringify(report.possible_misses));
  assert.equal(report.chats_captured, 1);
  fs.rmSync(home, { recursive: true, force: true });
});

test('coverage sees a gap in a chosen @lid chat', () => {
  const home = withMapping();
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify({ chats: [LID] }));
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [LID]: { name: 'Dana', textTs: now - 600 } }));
  fs.writeFileSync(path.join(home, 'msgs.jsonl'), JSON.stringify({ chat: PHONE, ts: now - 7200, text: 'older line' }) + '\n');
  const out = JSON.parse(execFileSync('node', [SWEEP, '--coverage'], { env: { ...process.env, WA_HOME: home } }).toString());
  assert.equal(out.chats_with_text_seen, 1, 'the chosen chat was not matched to what was seen');
  assert.equal(out.gaps.length, 1, 'a chat that is active but saving nothing was not reported');
  fs.rmSync(home, { recursive: true, force: true });
});

test('a backfill stops at the cutoff or the page budget', () => {
  const t = { cutoff: 1000, pages: 0 };
  assert.equal(backfillStep(t, 5000, 10), 'next');
  assert.equal(backfillStep(t, 900, 10), 'done');
  const u = { cutoff: 0, pages: 8 };
  assert.equal(backfillStep(u, 5000, 10), 'next');
  assert.equal(backfillStep(u, 5000, 10), 'done');
});
