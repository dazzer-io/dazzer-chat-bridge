// The read cursor follows when a record was written, not when its message was sent. A voice note is
// written when its transcription ends, and a backfill writes old messages, so both carry an older
// message time than a line already read and marked; neither may be skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SWEEP = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge', 'sweep.js');

test('a voice note written after the mark is read, though its message is older', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-cursor-'));
  const env = { ...process.env, WA_HOME: home };
  const chat = ['deal-room', 'g.us'].join('@');
  const sweep = (...a) => JSON.parse(execFileSync('node', [SWEEP, ...a], { env }).toString());
  const log = path.join(home, 'msgs.jsonl');
  const T = Date.parse('2026-03-03T10:00:00Z') / 1000;
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [chat]: { name: 'Acme pilot', group: true } }));
  // A typed line at 10:05, written at once.
  fs.writeFileSync(log, JSON.stringify({ chat, ts: T + 300, cap: (T + 301) * 1000, from: 'Dana Example', text: 'Pilot starts on the 3rd.' }) + '\n');
  const first = sweep(String(T));
  assert.equal(first.total_messages, 1);
  sweep('--mark', first.newest);
  // A voice note sent at 10:00, written at 10:07 when its transcription ended.
  fs.appendFileSync(log, JSON.stringify({ chat, ts: T, cap: (T + 420) * 1000, kind: 'voice', secs: 9, from: 'Dana Example', text: 'Contract by Friday.' }) + '\n');
  const second = sweep('--since-last');
  assert.equal(second.total_messages, 1, 'the late-written voice note was skipped');
  fs.rmSync(home, { recursive: true, force: true });
});

test('one damaged line does not empty the read', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-cursor-'));
  const chat = ['deal-room', 'g.us'].join('@');
  fs.writeFileSync(path.join(home, 'msgs.jsonl'), '{"chat": "half a line\n' + JSON.stringify({ chat, ts: Date.parse('2026-03-03T10:00:00Z') / 1000, text: 'Signed.' }) + '\n');
  const out = JSON.parse(execFileSync('node', [SWEEP, '2026-03-03T09:00:00Z'], { env: { ...process.env, WA_HOME: home } }).toString());
  assert.equal(out.total_messages, 1);
  fs.rmSync(home, { recursive: true, force: true });
});
