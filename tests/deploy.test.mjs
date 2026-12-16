// The background collector keeps running after a plugin update removes the plugin folder it was
// started from, and when Node.js is gone it tells the person instead of dying without a word.
// Uses a stand-in collector in temporary folders; never touches launchd or the real data folder.
// Run: node --test tests/deploy.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEPLOY = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge', 'deploy.sh');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-deploy-'));
const home = path.join(tmp, 'data');
const plugin = path.join(tmp, 'plugin-old-version', 'bridge');
fs.mkdirSync(plugin, { recursive: true });
fs.copyFileSync(DEPLOY, path.join(plugin, 'deploy.sh'));
fs.writeFileSync(path.join(plugin, 'collector.js'), "console.log('collector started from', process.argv[1]);\n");

const notified = path.join(tmp, 'notified');
const notify = path.join(tmp, 'notify');
fs.writeFileSync(notify, `#!/bin/bash\necho x >> "${notified}"\n`, { mode: 0o755 });

test('the collector gets its own copy, which outlives the plugin folder', () => {
  const r = spawnSync('bash', [path.join(plugin, 'deploy.sh')], { env: { ...process.env, WA_HOME: home, WA_NODE: process.execPath }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  fs.rmSync(path.join(tmp, 'plugin-old-version'), { recursive: true, force: true });   // what an update does
  const app = path.join(home, 'app');
  assert.equal(fs.lstatSync(app).isSymbolicLink(), false, 'the job still points into the plugin folder');
  const run = spawnSync('bash', [path.join(app, 'run.sh')], { env: { ...process.env, WA_HOME: home }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /collector started from .*data\/app\/collector\.js/);
});

test('with no Node.js 20 or newer, the launcher says so once a day and stops', () => {
  const env = { PATH: '/usr/bin:/bin', HOME: tmp, WA_HOME: home, WA_NOTIFY_BIN: notify, WA_NODE_DIRS: '/nonexistent' };
  fs.writeFileSync(path.join(home, 'app', 'node-path'), '/nonexistent/node\n');
  const first = spawnSync('/bin/bash', [path.join(home, 'app', 'run.sh')], { env, encoding: 'utf8' });
  assert.notEqual(first.status, 0);
  assert.match(first.stderr, /needs Node\.js 20 or newer/);
  const second = spawnSync('/bin/bash', [path.join(home, 'app', 'run.sh')], { env, encoding: 'utf8' });
  assert.notEqual(second.status, 0);
  assert.equal(fs.readFileSync(notified, 'utf8').trim().split('\n').length, 1, 'the person was not told exactly once');
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));
