// What the engineer's reviewer found in the fixes for the second review, each pinned by a test: a
// request that crashed the collector, glued landline numbers let through, an outside comment that
// cancelled the review, a session the browser sent to every port, a map file read half-written,
// and numbers held as JSON numbers. Run: node --test tests/third-review.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge');
const read = (f) => fs.readFileSync(path.join(BRIDGE, f), 'utf8');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-third-'));
let port, child;
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
function ask(method, url, headers = {}, body = '') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `localhost:${port}`, ...headers }, setHost: false }, (res) => {
      let data = ''; res.on('data', (d) => { data += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject); req.end(body);
  });
}
// Sent byte for byte, since an http client would clean the path first.
const raw = (line) => new Promise((resolve) => {
  const s = net.connect(port, '127.0.0.1', () => s.end(`${line}\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`));
  let b = ''; s.on('data', (d) => { b += d; }); s.on('end', () => resolve(b)); s.on('error', () => resolve(b));
});

before(async () => {
  port = await freePort();
  fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify({ chats: [] }));
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ ['room' + '@g.us']: { name: 'Deal room', ts: 1, group: true } }));
  child = spawn('node', [path.join(BRIDGE, 'collector.js')], { env: { ...process.env, WA_HOME: home, WA_PORT: String(port), WA_WORKDAY_GATE: 'off', WA_QUIET_ALERTS: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { await ask('GET', '/health'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('the test collector never started');
});
after(() => { child?.kill(); fs.rmSync(home, { recursive: true, force: true }); });

test('a request for // is refused and the collector keeps running', async () => {
  const answer = await raw('GET // HTTP/1.1');
  assert.match(answer, /^HTTP\/1\.1 400/, answer.slice(0, 80));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(child.exitCode, null, 'the collector exited');
  assert.equal((await ask('GET', '/status')).status, 200);
});

test('the linking page refuses // too, and keeps serving', async () => {
  const { startQrPage } = await import(path.join(BRIDGE, 'link-page.js'));
  const save = port; port = await freePort();
  const page = startQrPage({ port, render: () => ({}), open: () => {}, say: () => {} });
  await page.ready;
  try {
    assert.match(await raw('GET // HTTP/1.1'), /^HTTP\/1\.1 400/);
    assert.equal((await ask('GET', '/status')).status, 200);
  } finally { page.close(); port = save; }
});

test('the picker sets no cookie: its session goes back only as a header, and a replayed cookie opens nothing', async () => {
  const { oneTimeLink } = await import(path.join(BRIDGE, 'panel.js'));
  const token = fs.readFileSync(path.join(home, 'panel-token'), 'utf8').trim();
  const open = await ask('GET', `/?${oneTimeLink(token)}`);
  assert.equal(open.status, 200, `answered ${open.status}`);
  assert.equal(open.headers['set-cookie'], undefined, 'a cookie goes to every localhost port');
  const sid = (open.body.match(/const SID = "([0-9a-f]{48})"/) || [])[1];
  assert.ok(sid, 'the page carries no session id');
  assert.ok(!open.body.includes(token));
  assert.equal((await ask('GET', '/', { Cookie: `wa_panel_${port}=${sid}` })).status, 401, 'a cookie still opens the page');
  const save = await ask('POST', '/save', { Origin: `http://localhost:${port}`, 'Content-Type': 'application/json', 'X-Bridge-Session': sid }, JSON.stringify([]));
  assert.equal(save.status, 200, save.body);
});

test('a session ends after 12 hours', async () => {
  const { tokenOk, acceptLink, oneTimeLink } = await import(path.join(BRIDGE, 'panel.js'));
  const token = 'b'.repeat(48);
  const t0 = Date.now();
  const req = { method: 'GET', url: `/?${oneTimeLink(token, t0)}`, headers: {} };
  acceptLink(req, { writeHead() {}, end() {} }, token, 1, t0);
  const later = { headers: { 'x-bridge-session': req.bridgeSession } };
  assert.equal(tokenOk(later, token, t0 + 60_000), true);
  assert.equal(tokenOk(later, token, t0 + 13 * 60 * 60 * 1000), false, 'a session never expires');
});

test('a 9-digit number from 0 is hidden however it is glued: a word, a full stop, a Hebrew prefix, a dash', async () => {
  const { redactNumbers, hasNumber } = await import(path.join(BRIDGE, 'redact.js'));
  const n = ['03', '555', '0123'].join('');
  for (const s of [`tel.${n}`, `phone${n}`, `\u05dc${n}`, `${n}-`, `(${n})x`]) {
    assert.doesNotMatch(redactNumbers(s), /\d{6}/, s.replace(/\d/g, '9'));
    assert.equal(hasNumber(s), true, `the save hook lets ${s.replace(/\d/g, '9')} through`);
  }
});

test('the review workflow keeps its run group on the job, after the gate an outside comment fails', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'engineer-review.yml'), 'utf8');
  assert.doesNotMatch(wf, /^concurrency:/m, 'an outside comment can cancel the real review');
  assert.match(wf, /^ {4}concurrency:/m);
});

test('the learned id map is written whole and renamed into place', async () => {
  const { makeCanon } = await import(path.join(BRIDGE, 'watch.js'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-map-'));
  const file = path.join(dir, 'lid-map.json');
  const writes = [];
  const orig = fs.writeFileSync;
  fs.writeFileSync = (f, ...a) => { writes.push(String(f)); return orig(f, ...a); };
  try {
    const canon = makeCanon(dir, file);
    canon.learn(['8', '1', '2', '3', '4', '5', '6', '7', '9', '0', '1', '2'].join('') + '@lid', ['1', '4', '1', '5', '5', '5', '5', '0', '1', '9', '9'].join('') + '@s.whatsapp.net');
  } finally { fs.writeFileSync = orig; }
  assert.ok(writes.length && writes.every((f) => f !== file), 'the map is written in place, so a reader can see half of it');
  assert.ok(fs.existsSync(file));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a held item keeps no number given as a JSON number', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pend-'));
  const f = path.join(dir, 'item.json');
  fs.writeFileSync(f, JSON.stringify({ chat: 'Dana', summary: 'call back', quote: 'ok', at: 1, phone: Number(['415', '555', '0123'].join('')) }));
  assert.equal(spawnSync('node', [path.join(BRIDGE, 'pending.js'), 'add', '--file', f], { env: { ...process.env, WA_HOME: dir } }).status, 0);
  const held = fs.readFileSync(path.join(dir, 'pending-approval.jsonl'), 'utf8');
  assert.ok(!held.includes(['415', '555', '0123'].join('')), 'the number was kept');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('two Mac users on one port: the message tells the second one how to get their own', () => {
  assert.match(read('open-panel.js'), /set WA_PORT/);
  assert.match(read('link.sh'), /set WA_PORT/);
});
