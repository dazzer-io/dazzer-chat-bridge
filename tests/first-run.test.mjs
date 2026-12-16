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
