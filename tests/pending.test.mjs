// Chat text is untrusted. When the skill holds an item for the person's yes, a quote holding an
// apostrophe or something that looks like a shell command must come back exactly as written, and
// nothing in it may run. The test runs the hold command exactly as SKILL.md tells an agent to
// write it, through bash, as an agent's shell tool would.
// Run: node --test tests/pending.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLUGIN = path.join(ROOT, 'plugins', 'dazzer-chat-bridge');
const BRIDGE = path.join(PLUGIN, 'bridge');
const SKILL = fs.readFileSync(path.join(PLUGIN, 'skills', 'chat-bridge', 'SKILL.md'), 'utf8');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pending-'));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pending-item-'));
const pwned = path.join(scratch, 'pwned');
const item = {
  chat: 'Family',
  summary: "Dana's cousin asked about the pilot",
  quote: `it's fine'; touch ${pwned}; echo '$(touch ${pwned})\`touch ${pwned}\``,
  at: '2026-03-03T10:00:00Z',
};

// The hold command as the skill writes it: the first backticked command naming pending.js add.
const cmd = (SKILL.match(/`([^`\n]*pending\.js"? add[^`\n]*)`/) || [])[1];

test('the skill gives one command to hold an item', () => assert.ok(cmd, 'no pending.js add command in SKILL.md'));

test('a quote with an apostrophe and shell text is held unchanged, and nothing runs', () => {
  // Fill in the placeholder the way an agent would: a file the agent writes with its own file
  // tool when the command takes a file, or the JSON itself when it takes the JSON.
  const file = path.join(scratch, 'item.json');
  fs.writeFileSync(file, JSON.stringify(item));
  const line = /<file>|<path>/.test(cmd)
    ? cmd.replace(/<file>|<path>/, file)
    : cmd.replace(/<json[^>]*>/, JSON.stringify(item));
  const r = spawnSync('bash', ['-c', line], { env: { ...process.env, WA_HOME: home, BRIDGE }, encoding: 'utf8' });
  assert.equal(fs.existsSync(pwned), false, 'a command inside the quote ran');
  assert.equal(r.status, 0, `the hold failed: ${r.stderr}`);
  const held = spawnSync('node', [path.join(BRIDGE, 'pending.js'), 'list'], { env: { ...process.env, WA_HOME: home }, encoding: 'utf8' });
  const items = JSON.parse(held.stdout);
  assert.equal(items.length, 1);
  assert.equal(items[0].quote, item.quote);
  assert.equal(items[0].summary, item.summary);
});

test.after(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(scratch, { recursive: true, force: true });
});
