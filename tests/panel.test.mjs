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
import crypto from 'node:crypto';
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
      let data = ''; res.on('data', (d) => { data += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const chosen = () => JSON.parse(fs.readFileSync(path.join(home, 'whitelist.json'), 'utf8')).chats;

before(async () => {
  port = await freePort();
  fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify(CHOSEN));
  fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({ [A]: { name: 'Deal room', ts: 1, group: true }, [B]: { name: 'Noa Example', ts: 1, provisional: true } }));
  child = spawn('node', [path.join(BRIDGE, 'collector.js')], { env: { ...process.env, WA_HOME: home, WA_PORT: String(port), WA_WORKDAY_GATE: 'off', WA_QUIET_ALERTS: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) {
    try { await ask('GET', '/health'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('the test collector never started');
});
after(() => { child?.kill(); fs.rmSync(home, { recursive: true, force: true }); });

const ROUTES = [['GET', '/'], ['GET', '/whoami?n=ab'], ['GET', '/status'], ['GET', '/health'], ['GET', '/count'], ['GET', '/backfill?days=7'], ['POST', '/backfill?days=7'], ['POST', '/save']];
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

test('the chat list is not served to a request without the owner\'s secret, and the page never carries it', async () => {
  const page = await ask('GET', '/');
  assert.notEqual(page.status, 200, 'the chat list was served with no secret');
  assert.doesNotMatch(page.body, /Deal room|chat-a/, 'the chat list leaked');
  const token = fs.readFileSync(path.join(home, 'panel-token'), 'utf8').trim();
  assert.ok(!page.body.includes(token), 'the token was handed out on a plain read');
  const wrong = await ask('GET', `/?t=${'0'.repeat(token.length)}`);
  assert.notEqual(wrong.status, 200, 'a wrong secret opened the page');
  assert.doesNotMatch(wrong.body, /Deal room/);
});

test('the owner opens the page with the secret from their own folder; the page and its save work, and the token is not in it', async () => {
  const token = fs.readFileSync(path.join(home, 'panel-token'), 'utf8').trim();
  const open = await ask('GET', `/?t=${token}`);
  assert.equal(open.status, 303, `answered ${open.status}`);
  const cookie = String(open.headers['set-cookie'] || '').split(';')[0];
  assert.match(String(open.headers['set-cookie']), /HttpOnly/i);
  assert.match(String(open.headers['set-cookie']), /SameSite=Strict/i);
  const page = await ask('GET', '/', { Cookie: cookie });
  assert.equal(page.status, 200);
  assert.match(page.body, /Chats scanned into Dazzer/);
  assert.match(page.body, /Deal room/);
  assert.match(page.body, /Noa Example \(their profile name, not yet confirmed\)/, 'a provisional name is shown as confirmed');
  assert.ok(!page.body.includes(token), 'the page carries the token');
  assert.ok(!cookie.includes(token), 'the browser stores the secret itself');
  const save = await ask('POST', '/save', { Origin: `http://localhost:${port}`, 'Content-Type': 'application/json', Cookie: cookie }, JSON.stringify([A, B]));
  assert.equal(save.status, 200, save.body);
  assert.deepEqual(chosen(), [A, B]);
  fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify(CHOSEN));
});

test('the collector proves it holds the owner\'s secret without sending it, so a program on the port cannot pass for it', async () => {
  const token = fs.readFileSync(path.join(home, 'panel-token'), 'utf8').trim();
  const nonce = crypto.randomBytes(16).toString('hex');
  const r = await ask('GET', `/whoami?n=${nonce}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.trim(), crypto.createHmac('sha256', token).update(nonce).digest('hex'));
  assert.ok(!r.body.includes(token));
});

test('status still answers a plain local read, as the skill makes it', async () => {
  const r = await ask('GET', '/status');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).state, 'unlinked');
});

test('every button on the page does something', async () => {
  const token = fs.readFileSync(path.join(home, 'panel-token'), 'utf8').trim();
  const cookie = String((await ask('GET', `/?t=${token}`)).headers['set-cookie'] || '').split(';')[0];
  const page = (await ask('GET', '/', { Cookie: cookie })).body;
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

test('a collector whose port is taken keeps running, says so in its log and status, and does not crash', async () => {
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-panel-taken-'));
  const c2 = spawn('node', [path.join(BRIDGE, 'collector.js')], { env: { ...process.env, WA_HOME: home2, WA_PORT: String(port), WA_WORKDAY_GATE: 'off', WA_QUIET_ALERTS: '1' }, stdio: 'ignore' });
  let exited = null; c2.on('exit', (code) => { exited = code; });
  try {
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(exited, null, `the collector exited (${exited}) when its port was taken`);
    const logText = fs.existsSync(path.join(home2, 'collector.log')) ? fs.readFileSync(path.join(home2, 'collector.log'), 'utf8') : '';
    assert.match(logText, /control page could not open/, 'nothing in the log says the page is down');
    const st = JSON.parse(fs.readFileSync(path.join(home2, 'status.json'), 'utf8'));
    assert.match(String(st.panel || ''), /port .* in use/, 'status does not say the page is down');
  } finally { c2.kill(); fs.rmSync(home2, { recursive: true, force: true }); }
});

const runOpen = (env) => new Promise((resolve) => {
  const c = spawn('node', [path.join(BRIDGE, 'open-panel.js'), '--check'], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('exit', (code) => resolve({ code, out }));
});

test('open-panel hands the secret only to this user\'s own collector, never to a program squatting the port', async () => {
  const mine = await runOpen({ WA_HOME: home, WA_PORT: String(port) });
  assert.equal(mine.code, 0, mine.out);
  const sq = await freePort();
  const squatter = http.createServer((q, r) => { r.end('0'.repeat(64)); }).listen(sq, '127.0.0.1');
  await new Promise((r) => squatter.on('listening', r));
  try {
    const theirs = await runOpen({ WA_HOME: home, WA_PORT: String(sq) });
    assert.equal(theirs.code, 1, theirs.out);
    assert.match(theirs.out, /not yours\. Nothing was opened/);
  } finally { squatter.close(); }
});
