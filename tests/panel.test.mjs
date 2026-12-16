// The local control page answers only itself. A web page open in the person's browser (a foreign
// Origin) or a DNS-rebinding page (a foreign Host) is refused on every route, and cannot change the
// chosen chats or start a history request; the page's own requests still work.
// Runs a throwaway collector on a temporary data folder and a random port. It is never linked, so
// it never connects to WhatsApp. Never point this at a running collector: a POST to /save there
// would replace the person's chosen chats.
// Run: node --test tests/panel.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localOnly, tokenOk } from '../plugins/dazzer-chat-bridge/bridge/panel.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BRIDGE = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-panel-'));
const AT = '@';
const A = `chat-a${AT}g.us`;
const B = `chat-b${AT}g.us`;
const CHOSEN = { chats: [A] };
let port, child;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

// A raw request, so Host and Origin are exactly what an attacker would send.
function ask(method, url, headers = {}, body = '') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `localhost:${port}`, ...headers }, setHost: false }, (res) => {
      let data = ''; res.on('data', (d) => { data += d; }); res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const chosen = () => JSON.parse(fs.readFileSync(path.join(home, 'whitelist.json'), 'utf8')).chats;

before(async () => {
  port = await freePort();
  fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify(CHOSEN));
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [A]: { name: 'Deal room', ts: 1, group: true } }));
  child = spawn('node', [path.join(BRIDGE, 'collector.js')], { env: { ...process.env, WA_HOME: home, WA_PORT: String(port), WA_WORKDAY_GATE: 'off' }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) {
    try { await ask('GET', '/health'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('the test collector never started');
});
after(() => { child?.kill(); fs.rmSync(home, { recursive: true, force: true }); });

const ROUTES = [['GET', '/'], ['GET', '/status'], ['GET', '/health'], ['GET', '/count'], ['GET', '/backfill?days=7'], ['POST', '/backfill?days=7'], ['POST', '/save']];
const WIPE = JSON.stringify([]);

for (const [method, url] of ROUTES) {
  test(`${method} ${url} from another website's page is refused`, async () => {
    const r = await ask(method, url, { Origin: 'https://example.com', 'Content-Type': 'application/json' }, method === 'POST' ? WIPE : '');
    assert.equal(r.status, 403, `answered ${r.status}`);
    assert.deepEqual(chosen(), CHOSEN.chats, 'the chosen chats changed');
  });
  test(`${method} ${url} sent to a foreign host name (DNS rebinding) is refused`, async () => {
    const r = await ask(method, url, { Host: `evil.example:${port}` }, method === 'POST' ? WIPE : '');
    assert.equal(r.status, 403, `answered ${r.status}`);
    assert.deepEqual(chosen(), CHOSEN.chats, 'the chosen chats changed');
  });
}

test('a save with no proof it came from the page itself is refused', async () => {
  const r = await ask('POST', '/save', { 'Content-Type': 'application/json' }, WIPE);
  assert.equal(r.status, 403, `answered ${r.status}`);
  assert.deepEqual(chosen(), CHOSEN.chats);
});

test('the page itself still loads, and its own save works', async () => {
  const page = await ask('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.body, /Chats scanned into Dazzer/);
  const token = (page.body.match(/const TOKEN = "([0-9a-f]{32,})"/) || [])[1];
  assert.ok(token, 'the page carries no token for its own requests');
  const save = await ask('POST', '/save', { Origin: `http://localhost:${port}`, 'Content-Type': 'application/json', 'X-Bridge-Token': token }, JSON.stringify([A, B]));
  assert.equal(save.status, 200, save.body);
  assert.deepEqual(chosen(), [A, B]);
});

test('status still answers a plain local read, as the skill makes it', async () => {
  const r = await ask('GET', '/status');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).state, 'unlinked');
});

test('every button on the page does something', async () => {
  const page = (await ask('GET', '/')).body;
  const ids = [...page.matchAll(/<button[^>]*id="([^"]+)"/g)].map((m) => m[1]);
  for (const id of ids) assert.match(page, new RegExp(`getElementById\\('${id}'\\)\\.addEventListener`), `button ${id} has no handler`);
});

test('the guard, read directly', () => {
  const req = (headers) => ({ headers });
  assert.equal(localOnly(req({ host: 'localhost:4599' }), 4599), null);
  assert.equal(localOnly(req({ host: '127.0.0.1:4599', origin: 'http://127.0.0.1:4599' }), 4599), null);
  assert.equal(localOnly(req({ host: 'evil.example:4599' }), 4599), 'foreign host');
  assert.equal(localOnly(req({ host: 'localhost:4599', origin: 'null' }), 4599), 'foreign origin');
  assert.equal(localOnly(req({ host: 'localhost:4599', 'sec-fetch-site': 'cross-site' }), 4599), 'cross-site request');
  assert.equal(tokenOk(req({ 'x-bridge-token': 'ab' }), 'abc'), false);
  assert.equal(tokenOk(req({ 'x-bridge-token': 'abc' }), 'abc'), true);
});
