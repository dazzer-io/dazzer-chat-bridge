// What the README says reaches the AI is what actually reaches it.
// A sweep of an invented chat is recorded: one business line and one personal line. The recording
// is kept in tests/recorded/sweep-of-invented-chat.json, so anyone can read exactly what the AI is
// handed. If the personal line reaches the AI, the README must say the AI reads the chosen chats
// and must not promise that only business items reach it.
// Run: node --test tests/promise.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SWEEP = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge', 'sweep.js');
const RECORDED = path.join(ROOT, 'tests', 'recorded', 'sweep-of-invented-chat.json');
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

const BUSINESS = 'We are good to start the pilot on the 3rd, contract to follow.';
const PERSONAL = 'Also, happy birthday to your mother, hope the dinner goes well.';

function sweepOfInventedChat() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-promise-'));
  const chat = ['deal-room', 'g.us'].join('@');
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [chat]: { name: 'Acme pilot', group: true } }));
  fs.writeFileSync(path.join(home, 'msgs.jsonl'), [
    { chat, ts: Date.parse('2026-03-03T10:00:00Z') / 1000, at: '2026-03-03T10:00:00.000Z', from: 'Dana Example', text: BUSINESS },
    { chat, ts: Date.parse('2026-03-03T10:01:00Z') / 1000, at: '2026-03-03T10:01:00.000Z', from: 'Dana Example', text: PERSONAL },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const out = execFileSync('node', [SWEEP, '2026-03-03T09:00:00Z'], { env: { ...process.env, WA_HOME: home } }).toString();
  fs.rmSync(home, { recursive: true, force: true });
  return JSON.parse(out);
}

const swept = sweepOfInventedChat();
const text = JSON.stringify(swept);
const personalReachesAI = text.includes(PERSONAL);

test('the recording matches what a sweep prints today', () => {
  assert.deepEqual(swept, JSON.parse(fs.readFileSync(RECORDED, 'utf8')), 'the sweep output changed: update the recording and the README together');
});

test('the README promises nothing about the AI that the recording contradicts', () => {
  if (!personalReachesAI) return;
  for (const claim of [/nothing personal does/i, /hands your AI the business items alone/i, /only business items reach your AI/i]) {
    assert.doesNotMatch(README, claim, `the README says ${claim}, but personal lines in a chosen chat reach the AI`);
  }
  assert.match(README, /your AI reads (the text of )?the chats you pick/i, 'the README does not say the AI reads the chosen chats');
});
