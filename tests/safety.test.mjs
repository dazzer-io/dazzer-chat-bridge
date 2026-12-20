// Safety tests: numbers never reach Dazzer, and one number never reads another's
// chats. Run: node --test tests/safety.test.mjs
// Fake ids are assembled at run time so no literal chat id sits in this repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'plugins', 'dazzer-chat-bridge');
const BRIDGE = path.join(ROOT, 'bridge');
const HOOK = path.join(ROOT, 'hooks', 'no-numbers.mjs');
// Each check is computed in order, then reported as one node:test test.
const ok = (cond, name) => test(name, () => assert.ok(cond));

const fakeId = (digits, host = 's.whatsapp.net') => `${digits}@${host}`;
const ID_A = fakeId('1415' + '555' + '0101');
const ID_B = fakeId('1415' + '555' + '0102');
const GROUP = fakeId('1203630' + '00000001', 'g.us');

// 1. The save guard
function hook(tool, input) {
  const r = spawnSync('node', [HOOK], { input: JSON.stringify({ tool_name: tool, tool_input: input }) });
  return String(r.stdout).includes('"deny"');
}
ok(!hook('mcp__dazzer__remember', { text: 'Bar said the deal closes Nov 3' }), 'a clean save passes');
ok(hook('mcp__dazzer__remember', { text: 'Call Dana on 415-' + '555-' + '0103' }), 'a local mobile number is blocked');
ok(hook('mcp__dazzer__remember', { text: 'x', source: `from ${ID_A}` }), 'a chat id is blocked');
ok(hook('mcp__dazzer__remember', { text: '+44 20 ' + '7946 ' + '0958 is his UK line' }), 'a +country number is blocked');
ok(hook('mcp__dazzer__track', { title: 'ping 415' + '555' + '0104' }), 'a number in a work item is blocked');
ok(!hook('mcp__dazzer__recall', { query: '415-' + '555-' + '0103' }), 'a lookup is not a save, so it passes');
ok(!hook('mcp__dazzer__remember', { text: 'Decided 2026-10-20, record 302644, a $1,500,000 round' }), 'dates, record numbers and money pass');

// 2. The reader never prints a number
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-safety-'));
const env = { ...process.env, WA_HOME: home };
const now = Math.floor(Date.now() / 1000);
fs.writeFileSync(path.join(home, 'chats-cache.json'), JSON.stringify({
  [ID_A]: { name: 'Bar Segev' },
  [ID_B]: { name: ID_B.split('@')[0] },          // no name ever seen
  [GROUP]: { name: 'Deal room' },
}));
const msgs = [
  { chat: ID_A, ts: now - 60, at: '', from: 'Bar', text: 'Term sheet Thursday. My cell is 415-' + '555-' + '0105' },
  { chat: ID_B, ts: now - 50, at: '', from: ID_B.split('@')[0], text: `forwarding ${ID_A}` },
  { chat: GROUP, ts: now - 40, at: '', from: ID_A, text: 'call +1 415 ' + '555 ' + '0100' },
];
fs.writeFileSync(path.join(home, 'msgs.jsonl'), msgs.map(m => JSON.stringify(m)).join('\n') + '\n');
const out = execFileSync('node', [path.join(BRIDGE, 'sweep.js'), String(now - 3600)], { env }).toString();
ok(!/\d{7,}/.test(out), 'reader output holds no long digit run');
ok(out.includes('Bar Segev') && out.includes('Term sheet Thursday'), 'reader keeps names and the business line');
ok(/unnamed chat [A-Z]{3}/.test(out) && out.includes('a group member'), 'unnamed chats and senders are labelled, not numbered');

// 3. A different number linked into the same folder never inherits the chats
fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify({ chats: [ID_A] }));
const claim = (jid) => execFileSync('node', ['-e',
  `import('${path.join(BRIDGE, 'wa-common.js')}').then(m => console.log(JSON.stringify({ moved: m.claimOwner(${JSON.stringify(jid)}), mismatch: m.ownerMismatch(${JSON.stringify(jid)}) })))`,
], { env }).toString().trim().split('\n').pop();
const first = JSON.parse(claim('1415' + '555' + '0106:12' + '@' + 's.whatsapp.net'));
ok(first.moved && !fs.existsSync(path.join(home, 'whitelist.json')), 'chats left with no recorded owner are moved aside at the first link');
fs.writeFileSync(path.join(home, 'whitelist.json'), JSON.stringify({ chats: [ID_A] }));
const again = JSON.parse(claim('1415' + '555' + '0106:14' + '@' + 's.whatsapp.net'));
ok(again.moved === null && fs.existsSync(path.join(home, 'whitelist.json')), 'relinking the same number keeps its chats');
const other = JSON.parse(claim('1415' + '555' + '0107:3' + '@' + 's.whatsapp.net'));
ok(other.moved && !fs.existsSync(path.join(home, 'whitelist.json')) && fs.existsSync(path.join(other.moved, 'whitelist.json')),
  "a different number gets an empty chat list; the previous owner's is moved aside");
const mm = execFileSync('node', ['-e',
  `import('${path.join(BRIDGE, 'wa-common.js')}').then(m => console.log(JSON.stringify(m.ownerMismatch('1415' + '555' + '0106:12' + '@' + 's.whatsapp.net'))))`,
], { env }).toString().trim().split('\n').pop();
ok(mm !== 'null', 'the collector would refuse to capture if the old number came back without relinking');

fs.rmSync(home, { recursive: true, force: true });
