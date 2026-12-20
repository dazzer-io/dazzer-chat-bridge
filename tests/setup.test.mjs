// The setup commands the first run walks through, run the way the AI runs them: the risk yes is
// recorded privately, family chats are kept and reach the extract as "hold for a yes", and a bad
// working-days list is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-setup-'));
const env = { ...process.env, WA_HOME: home };
const setup = (...args) => spawnSync('node', [path.join(BRIDGE, 'setup.js'), ...args], { env, encoding: 'utf8' });

test('accept-risk records the yes, readable only by its owner', () => {
  const r = setup('accept-risk');
  assert.equal(r.status, 0, r.stderr);
  const file = path.join(home, 'consent.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(file, 'utf8'), /suspended or banned/);
});

test('family add, remove and list', () => {
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [['parents', 'g.us'].join('@')]: { name: 'Mom and Dad', group: true }, [['cousins', 'g.us'].join('@')]: { name: 'Cousins', group: true } }));
  setup('family', 'add', 'Mom and Dad');
  setup('family', 'add', 'Cousins');
  setup('family', 'remove', 'Cousins');
  assert.deepEqual(JSON.parse(setup('family', 'list').stdout), { family: ['Mom and Dad'], chats: 1 });
  assert.equal(setup('family', 'add').status, 2);
});

test('a family name with quotes, & and shell code goes in through a file, unchanged', () => {
  const name = "Mom & Dad's \"$(touch pwned)\"";
  const file = path.join(home, 'name.txt');
  fs.writeFileSync(file, name);
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [['parents', 'g.us'].join('@')]: { name: 'Mom and Dad', group: true }, [['odd', 'g.us'].join('@')]: { name, group: true } }));
  assert.equal(setup('family', 'add', '--file', file).status, 0);
  assert.ok(JSON.parse(setup('family', 'list').stdout).family.includes(name));
  assert.equal(fs.existsSync(path.join(home, 'pwned')), false);
  assert.equal(setup('family', 'remove', '--file', file).status, 0);
});

test('a family chat reaches the extract as hold for a yes', () => {
  const chat = ['family-chat', 'g.us'].join('@');
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [chat]: { name: 'Mom and Dad', group: true } }));
  fs.writeFileSync(path.join(home, 'msgs.jsonl'), JSON.stringify({ chat, ts: Date.parse('2026-03-03T10:00:00Z') / 1000, at: '2026-03-03T10:00:00.000Z', from: 'Dana Example', text: 'Dinner on Friday?' }) + '\n');
  const out = JSON.parse(execFileSync('node', [path.join(BRIDGE, 'sweep.js'), '2026-03-03T09:00:00Z'], { env }).toString());
  assert.deepEqual(out.hold_for_yes, ['Mom and Dad']);
});

test('working days: a bad day name is refused, a good list is kept', () => {
  assert.equal(setup('workdays', 'weekly', 'mon,funday').status, 2);
  assert.equal(setup('workdays', 'weekly', 'mon,tue').status, 0);
  assert.deepEqual(JSON.parse(setup('check-day', '2026-03-04').stdout).work, false);
});

test.after(() => fs.rmSync(home, { recursive: true, force: true }));
