// Nothing happens on the person's WhatsApp account before they have read the risk and said yes.
//   - link.sh run without the person's recorded yes prints the warning and stops, before it stops
//     a collector, moves a session or starts the linker.
//   - SKILL.md gives an ordered first run in which the warning and the yes come before any link
//     command, and says how to tell a first run apart.
// link.sh runs with fake launchctl, pkill, lsof, curl and node that only record that they were
// called, and with HOME and the data folder in a temporary folder, so it can touch nothing real.
// Run: node --test tests/first-run.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLUGIN = path.join(ROOT, 'plugins', 'dazzer-chat-bridge');
const LINK = path.join(PLUGIN, 'bridge', 'link.sh');
const SKILL = fs.readFileSync(path.join(PLUGIN, 'skills', 'chat-bridge', 'SKILL.md'), 'utf8');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-first-run-'));
const bin = path.join(tmp, 'bin');
const calls = path.join(tmp, 'calls');
fs.mkdirSync(bin);
for (const tool of ['launchctl', 'pkill', 'lsof', 'curl', 'node', 'open', 'sleep']) {
  fs.writeFileSync(path.join(bin, tool), `#!/bin/bash\necho "${tool} $*" >> "${calls}"\nexit 1\n`, { mode: 0o755 });
}
const run = (args, extraEnv = {}) => spawnSync('/bin/bash', [LINK, ...args], {
  env: { PATH: `${bin}:/usr/bin:/bin`, HOME: tmp, WA_HOME: path.join(tmp, 'data'), WA_LABEL: 'io.example.test-only', WA_PORT: '1', ...extraEnv },
  encoding: 'utf8',
});
const called = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '');

test('link.sh without the person\'s yes warns and stops before touching anything', () => {
  const r = run([]);
  assert.notEqual(r.status, 0, 'link.sh went ahead');
  assert.match(r.stdout + r.stderr, /unofficial/i, 'no warning was shown');
  assert.match(r.stdout + r.stderr, /suspend|ban/i, 'the warning does not name the account risk');
  assert.equal(called(), '', `it ran: ${called()}`);
  assert.equal(fs.existsSync(path.join(tmp, 'data', 'auth')), false, 'it made a session folder');
});

test('the code mode is held back the same way', () => {
  const r = run(['--code', '1415' + '555' + '0100']);
  assert.notEqual(r.status, 0);
  assert.equal(called(), '');
});

test('the skill gives an ordered first run', () => {
  assert.match(SKILL, /^## First run/m, 'no "First run" section');
  const first = SKILL.slice(SKILL.search(/^## First run/m));
  const steps = first.split(/^## /m)[1];
  assert.match(steps, /^1\. /m, 'the first run is not a numbered list');
  assert.match(steps, /first (time|run)[\s\S]{0,300}(owner\.json|unlinked)/i, 'it does not say how to tell a first run');
});

test('in the skill, the warning and the yes come before every link command', () => {
  const firstLink = SKILL.search(/link\.sh/);
  const warning = SKILL.search(/unofficial/i);
  const yes = SKILL.search(/\byes\b/i);
  assert.ok(firstLink > -1, 'the skill never says how to link');
  assert.ok(warning > -1 && warning < firstLink, 'the warning comes after a link command');
  assert.ok(yes > -1 && yes < firstLink, 'the person\'s yes comes after a link command');
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('a paused collector is never read as a first run, and a pause survives a restart', () => {
  const firstRun = SKILL.split('## First run')[1].split('1. **')[0];
  assert.doesNotMatch(firstRun, /gives no answer or says `unlinked`/, 'a silent status still counts as a first run, so a pause would be linked again');
  assert.match(SKILL, /launchctl print-disabled/, 'the skill gives no way to tell a pause from a stop');
  assert.match(SKILL, /launchctl disable gui/, 'pause does not survive a restart');
  const link = fs.readFileSync(LINK, 'utf8');
  assert.match(link, /launchctl enable "gui\/\$\{UID_NUM\}\/\$\{LABEL\}"[^\n]*\nlaunchctl bootstrap/, 'a new link would not start a collector that was paused');
});

test('the warning link.sh prints names the people in the chats and a setup.js path that works from anywhere', () => {
  const r = run([]);
  assert.match(r.stdout, /not asked/, 'the people in the chats are not mentioned');
  assert.match(r.stdout, new RegExp(`node "${PLUGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/bridge/setup\\.js" accept-risk`), 'the accept-risk path is relative');
});

test('the Dazzer check recognises a connection the desktop app names by an id', () => {
  const step1 = SKILL.split('1. **Check Dazzer is connected.**')[1].split('2. **')[0];
  assert.match(step1, /mcp__<id>__remember/, 'an id-named Dazzer connection reads as missing');
});
