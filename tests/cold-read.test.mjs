// What a blind first read of the repo found, each pinned by a test: numbers in what setup prints,
// a family name that matches no chat, the order of the first install, the picker after a link,
// what the AI reads of the logs, and the owner's link in the browser's history.
// Every chat id is invented and assembled at run time. Run: node --test tests/cold-read.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { phone, priv, group } from './recorded/two-ids.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = path.join(ROOT, 'plugins', 'dazzer-chat-bridge');
const BRIDGE = path.join(PLUGIN, 'bridge');
const SETUP = path.join(BRIDGE, 'setup.js');
const SKILL = fs.readFileSync(path.join(PLUGIN, 'skills', 'chat-bridge', 'SKILL.md'), 'utf8');
const read = (f) => fs.readFileSync(path.join(BRIDGE, f), 'utf8');
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wa-cold-'));
const put = (home, file, data) => fs.writeFileSync(path.join(home, file), typeof data === 'string' ? data : JSON.stringify(data));
const setup = (home, ...a) => spawnSync('node', [SETUP, ...a], { env: { ...process.env, WA_HOME: home } });
const LONG = /\d{7,}/;

test('what setup prints for the AI holds no number: chat ids and a family name with a number', () => {
  const home = fresh();
  const dad = `Dad ${['054', '555', '0123'].join('-')}`;
  put(home, 'chats-cache.json', { [phone('0190')]: { name: dad } });
  const f = path.join(home, 'name.txt'); fs.writeFileSync(f, dad);
  assert.equal(setup(home, 'family', 'add', '--file', f).status, 0);
  for (const args of [['show'], ['family', 'list'], ['family', 'add', '--file', f]]) {
    const out = String(setup(home, ...args).stdout);
    assert.doesNotMatch(out.replace(/\s|-/g, ''), LONG, `setup ${args.join(' ')} printed a number: ${out}`);
  }
  fs.rmSync(home, { recursive: true, force: true });
});

test('a family name copied from the picker with its "not yet confirmed" note still holds that chat', () => {
  const home = fresh();
  put(home, 'chats-cache.json', { [phone('0191')]: { name: 'Dana Example', provisional: true } });
  const f = path.join(home, 'name.txt'); fs.writeFileSync(f, 'Dana Example (their profile name, not yet confirmed)');
  const r = setup(home, 'family', 'add', '--file', f);
  assert.equal(r.status, 0, String(r.stderr));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).familyIds, [phone('0191')]);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a family name that matches no chat is refused, so a typo cannot silently drop the hold', () => {
  const home = fresh();
  put(home, 'chats-cache.json', { [group('00009')]: { name: 'Cousins' } });
  const f = path.join(home, 'name.txt'); fs.writeFileSync(f, 'Cousns');
  const r = setup(home, 'family', 'add', '--file', f);
  assert.notEqual(r.status, 0, 'a name with no chat was accepted');
  assert.match(String(r.stderr), /no chat/i);
  assert.match(String(setup(home, 'family', 'add', '--file', (fs.writeFileSync(f, 'Cousins'), f)).stdout), /"chats":1/);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a first run warns before it installs, and the install is never cut off by the command limit', () => {
  const every = SKILL.slice(SKILL.indexOf('## Every run, first'), SKILL.indexOf('## First run'));
  assert.match(every, /not a first run|first run.*step 3|unless.*first run/i, 'install.sh runs before the first-run warnings');
  const install = SKILL.slice(SKILL.indexOf('3. **Install.**'), SKILL.indexOf('4. **Warn'));
  assert.match(install, /background|10-minute/i, 'install.sh has no time allowance');
  const sh = read('install.sh');
  assert.match(sh, /curl[^\n]*-C -/, 'a cut-off download starts again from zero');
  const stop = sh.slice(sh.indexOf('if ! curl'), sh.indexOf('elif', sh.indexOf('if ! curl')));
  assert.match(stop, /again to continue/, 'a cut-off download is not kept to continue');
  assert.doesNotMatch(stop, /rm -f/, 'a cut-off download is thrown away');
});

test('after a link, link.sh waits for the collector to come up before judging the port', () => {
  const sh = read('link.sh');
  const tail = sh.slice(sh.indexOf('launchctl bootstrap "gui/${UID_NUM}" "$PLIST"', sh.indexOf('<plist')));
  assert.match(tail, /for _ in \$\(seq 1 \d+\)[\s\S]{0,200}open-panel\.js" --check/, 'one fixed 2-second wait, then a verdict');
});

test('the picker says when a save failed, and shows every chat when none was active lately', () => {
  const col = read('collector.js');
  const save = col.slice(col.indexOf("getElementById('save').addEventListener"));
  assert.match(save, /\.ok/, 'Save shows a tick whatever the answer');
  assert.match(save, /open-panel/, 'a failed save does not say how to reopen the picker');
  assert.match(col, /nothing active in that window|No chat was active/i, 'an empty recent list shows only "No matches"');
});

test('while linking, the status question gets an answer, and every state the AI may see is explained', async () => {
  const { startQrPage } = await import(path.join(BRIDGE, 'link-page.js'));
  const net = await import('node:net');
  const http = await import('node:http');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const page = startQrPage({ port, render: () => ({ img: 'data:secret-qr' }), open: () => {}, say: () => {} });
  await page.ready;
  try {
    const body = await new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: '/status', headers: { Host: `localhost:${port}` }, setHost: false }, (r) => {
      let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => res({ status: r.statusCode, b }));
    }).on('error', rej));
    assert.equal(body.status, 200);
    assert.equal(JSON.parse(body.b).state, 'linking');
    assert.doesNotMatch(body.b, /secret-qr/);
  } finally { page.close(); }
  for (const state of ['stopped', 'linking', 'needs-consent']) assert.match(SKILL, new RegExp('`' + state + '`'), `${state} is not in the status table`);
});

test('what the AI reads of the logs has numbers removed, the crash output too', () => {
  const home = fresh();
  const n = ['415', '555', '0123'].join(' ');
  execFileSync('node', ['--input-type=module', '-e', `const m = await import(${JSON.stringify(path.join(BRIDGE, 'wa-common.js'))}); m.log('close from ' + ${JSON.stringify(phone('0192'))} + ' call ${n}');`], { env: { ...process.env, WA_HOME: home } });
  const logged = fs.readFileSync(path.join(home, 'collector.log'), 'utf8').replace(/\s/g, '');
  assert.doesNotMatch(logged, LONG, 'the log keeps a number');
  put(home, 'launchd.out.log', `Error: bad frame from ${priv('0193')}\n`);
  const out = String(setup(home, 'logs').stdout);
  assert.match(out, /bad frame/);
  assert.doesNotMatch(out.replace(/\s/g, ''), LONG);
  assert.match(SKILL, /setup\.js" logs/, 'the skill sends the AI to the raw log files');
  fs.rmSync(home, { recursive: true, force: true });
});

test('the link that opens the picker works once, so the copy left in browser history opens nothing', async () => {
  const { oneTimeLink, acceptLink } = await import(path.join(BRIDGE, 'panel.js'));
  const token = 'a'.repeat(48);
  const q = oneTimeLink(token);
  assert.ok(!q.includes(token), 'the link carries the secret itself');
  const call = (url) => { const req = { method: 'GET', url, headers: {} }; const res = { code: 0, writeHead(c) { this.code = c; }, end() {} }; acceptLink(req, res, token, 4599); return { code: res.code, sid: req.bridgeSession }; };
  const first = call(`/?${q}`);
  assert.equal(first.code, 0, 'a good link was refused');
  assert.match(first.sid || '', /^[0-9a-f]{48}$/, 'a good link gave the page no session');
  assert.equal(call(`/?${q}`).code, 403, 'the same link opened the picker twice');
  assert.equal(call('//').code, 400, 'a request that cannot be parsed was not refused');
  assert.match(read('open-panel.js'), /oneTimeLink\(/);
  assert.match(read('link-page.js'), /oneTimeLink\(/);
});

test('the guide and the skill say the first item needs a new message, and name what holds family items', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(SKILL, /new message/i, 'the skill suggests items right after Save');
  assert.match(readme, /new message/i);
  const fam = readme.slice(readme.indexOf('Items from family wait for your yes'));
  assert.match(fam.slice(0, 600), /second-review|hold_for_yes/, 'the family promise names no test and no mechanism');
  assert.match(SKILL, /`<skill folder>\/\.\.\/\.\.\/bridge`|plugin's root/, 'where the bridge folder is stays ambiguous');
  assert.doesNotMatch(SKILL, /Israeli public holidays/, 'the skill and the docs describe the israel setting differently');
});

test('a pairing code, or a code shown only in the terminal, reaches the person while it is still valid', () => {
  const link = SKILL.slice(SKILL.indexOf('5. **Link'), SKILL.indexOf('6. **The collector'));
  assert.match(link, /--code[\s\S]*background[\s\S]*(read|relay)/i, 'the code waits until the command ends');
  assert.match(link, /NEW CODE/);
});
