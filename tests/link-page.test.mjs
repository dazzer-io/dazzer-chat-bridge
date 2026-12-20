// Linking opens the browser only on a page this run is serving. When the port is taken (another
// Mac user's collector, or a program squatting it), nothing is opened and the person is told to scan
// the code in the terminal instead. The page answers only a request carrying this run's secret, so
// another user on the Mac cannot read the live code.
// Run: node --test tests/link-page.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BRIDGE = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge');

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const get = (port, url, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: url, headers: { Host: `localhost:${port}`, ...headers }, setHost: false }, (res) => {
    let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on('error', reject);
});

test('a taken port opens no browser and falls back to the terminal code with a clear message', async () => {
  const { startQrPage } = await import(path.join(BRIDGE, 'link-page.js'));
  const port = await freePort();
  const squatter = http.createServer((q, r) => r.end('someone else')).listen(port, '127.0.0.1');
  await new Promise((r) => squatter.on('listening', r));
  const opened = [];
  const said = [];
  try {
    const page = startQrPage({ port, render: () => ({}), open: (u) => opened.push(u), say: (s) => said.push(s) });
    await page.ready;
    assert.deepEqual(opened, [], 'the browser was opened on a page this run is not serving');
    assert.equal(page.serving, false);
    assert.match(said.join('\n'), /port .* is in use.*scan the code in this terminal/is);
  } finally { squatter.close(); }
});

test('a free port opens the browser on this run\'s own page, which answers only with this run\'s secret', async () => {
  const { startQrPage } = await import(path.join(BRIDGE, 'link-page.js'));
  const port = await freePort();
  const opened = [];
  const page = startQrPage({ port, render: () => ({ img: 'data:x', message: 'scan' }), open: (u) => opened.push(u), say: () => {}, html: "<script>const SID='__SESSION__'</script>" });
  await page.ready;
  try {
    assert.equal(page.serving, true);
    assert.equal(opened.length, 1);
    const link = new URL(opened[0]);
    assert.ok(link.searchParams.get('o'), 'the page opened carries no one-time code');
    const bare = await get(port, '/qr');
    assert.notEqual(bare.status, 200, 'the live code was served with no secret');
    assert.doesNotMatch(bare.body, /data:x/);
    const open = await get(port, link.pathname + link.search);
    assert.equal(open.status, 200);
    assert.equal(open.headers['set-cookie'], undefined);
    const sid = (open.body.match(/SID='([0-9a-f]{48})'/) || [])[1];
    assert.ok(sid, 'the linking page carries no session id');
    const qr = await get(port, '/qr', { 'X-Bridge-Session': sid });
    assert.equal(qr.status, 200);
    assert.match(qr.body, /data:x/);
  } finally { page.close(); }
});

test('link.js opens the browser only through the page that checked its port', () => {
  const src = fs.readFileSync(path.join(BRIDGE, 'link.js'), 'utf8');
  assert.match(src, /startQrPage\(/, 'link.js does not use the checked page');
  assert.doesNotMatch(src, /execFile\('open', \[`http/, 'link.js still opens the port by itself, whoever serves it');
});
