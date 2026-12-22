// The yes given at the start of a guided setup (Dazzer's WhatsApp setup skill): recorded before the
// bridge's libraries exist, with the words the person was told, and never asked for a second time.
// Without it, link.sh still refuses and the skill still shows the whole warning.
// Run: node --test tests/early-yes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = path.join(ROOT, 'plugins', 'dazzer-chat-bridge');
const EARLY = path.join(PLUGIN, 'bridge', 'early-yes.js');
const SKILL = fs.readFileSync(path.join(PLUGIN, 'skills', 'chat-bridge', 'SKILL.md'), 'utf8');
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wa-early-'));
const run = (script, home, ...a) => spawnSync('node', [script, ...a], { env: { ...process.env, WA_HOME: home }, encoding: 'utf8' });

test('it runs before the libraries are installed, and records the words the person was told', () => {
  const alone = fresh(); const home = path.join(alone, 'data');
  fs.writeFileSync(path.join(alone, 'package.json'), '{"type":"module"}');
  const copy = path.join(alone, 'early-yes.js'); fs.copyFileSync(EARLY, copy);
  const r = run(copy, home, 'record');
  assert.equal(r.status, 0, `early-yes needs something not installed yet: ${r.stderr}`);
  const file = path.join(home, 'consent.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(home).mode & 0o777, 0o700);
  const yes = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Date.parse(yes.acceptedAt), 'no time on the yes, so the collector would not count it');
  assert.match(yes.notice, /not an official WhatsApp connection/i);
  assert.match(yes.notice, /restrict/i);
  assert.match(yes.notice, /never sends/i);
  fs.rmSync(alone, { recursive: true, force: true });
});

test('it records nothing unless told to, and prints what the person must have been told', () => {
  const home = path.join(fresh(), 'data');
  const r = run(EARLY, home);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /not an official WhatsApp connection/i);
  assert.equal(fs.existsSync(home), false);
});

test('a yes already on record is left as it was', () => {
  const home = fresh(); const file = path.join(home, 'consent.json');
  fs.writeFileSync(file, '{"acceptedAt":"2026-01-01T00:00:00Z","notice":"the whole warning"}');
  assert.equal(run(EARLY, home, 'record').status, 0);
  assert.match(fs.readFileSync(file, 'utf8'), /the whole warning/);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a file that holds no yes is replaced whole, private to its owner', () => {
  for (const broken of ['', '{}', '{"accepted']) {
    const home = fresh(); const file = path.join(home, 'consent.json');
    fs.writeFileSync(file, broken, { mode: 0o644 });
    assert.equal(run(EARLY, home, 'record').status, 0);
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).acceptedAt, `the yes was dropped over a file holding ${JSON.stringify(broken)}`);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(home), ['consent.json'], 'a half-written file is left behind');
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('the skill does not ask twice, and still warns whoever has no yes on record', () => {
  const step = SKILL.slice(SKILL.indexOf('4. **Warn'), SKILL.indexOf('5. **Link.**'));
  assert.match(step, /consent\.json[\s\S]{0,200}(already|on record)[\s\S]{0,200}step 5/i, 'a yes on record is asked for again');
  assert.match(step, /unofficial WhatsApp library/, 'the whole warning is gone');
  assert.match(step, /Do you want to link your number\?/);
});

test("one number's yes never stands for another number", () => {
  const step = SKILL.slice(SKILL.indexOf('4. **Warn'), SKILL.indexOf('5. **Link.**'));
  const rule = step.slice(0, step.indexOf('unofficial WhatsApp library')).replace(/\s+/g, ' ');
  assert.match(rule, /consent\.json` exists and `[^`]*owner\.json` does not/, 'the yes is taken without looking for a number linked before');
  assert.match(rule, /both exist[^.]*ask[^.]*same number/i, 'a new number is linked on the yes of the number before it');
  assert.match(rule, /Otherwise/, 'whoever has no yes on record is not told to be warned');
});

test('the person is told to pick only chats they may have read, whichever way they said yes', () => {
  const step = SKILL.slice(SKILL.indexOf('7. **Pick chats.**'), SKILL.indexOf('8. **Family.**'));
  assert.match(step, /only chats where/i);
});
