// The rest of the second release review: who owns a data folder when no owner was recorded, the
// risk yes for a new number, family holds by chat, the private-id link learned from messages, and
// the read's labels and duplicate key. Every chat id is invented and assembled at run time.
// Run: node --test tests/second-review.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECORDED, phone, priv, group } from './recorded/two-ids.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'bridge');
const SWEEP = path.join(BRIDGE, 'sweep.js');
const SETUP = path.join(BRIDGE, 'setup.js');
const PENDING = path.join(BRIDGE, 'pending.js');

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wa-review2-'));
const put = (home, file, data) => fs.writeFileSync(path.join(home, file), typeof data === 'string' ? data : JSON.stringify(data));
const has = (home, file) => fs.existsSync(path.join(home, file));
// wa-common reads WA_HOME when it loads, so each call runs in its own process.
function common(home, expr) {
  const out = execFileSync('node', ['--input-type=module', '-e',
    `const m = await import(${JSON.stringify(path.join(BRIDGE, 'wa-common.js'))}); console.log(JSON.stringify(await (${expr})));`,
  ], { env: { ...process.env, WA_HOME: home } }).toString().trim().split('\n').pop();
  return JSON.parse(out);
}
const sweep = (home, ...a) => JSON.parse(execFileSync('node', [SWEEP, ...a], { env: { ...process.env, WA_HOME: home } }).toString());
const me = (n) => phone(n).replace('@', ':7@');

// ---- 5. Owner switch with no owner recorded ----

test('leftover chats with no recorded owner never pass to the number linked next', () => {
  const home = fresh();
  put(home, 'whitelist.json', { chats: [group('00001')] });
  put(home, 'msgs.jsonl', '{"chat":"x","ts":1,"text":"old"}\n');
  put(home, 'consent.json', { acceptedAt: '2026-01-01T00:00:00Z' });
  const moved = common(home, `m.claimOwner(${JSON.stringify(me('0150'))})`);
  assert.ok(moved, 'the leftovers stayed in place for the new number');
  assert.ok(!has(home, 'whitelist.json') && !has(home, 'msgs.jsonl'), 'the new number can read the old chats');
  assert.ok(fs.existsSync(path.join(moved, 'whitelist.json')), 'the old chats were not kept aside');
  fs.rmSync(home, { recursive: true, force: true });
});

test('a first link into a fresh folder keeps the yes the person just gave', () => {
  const home = fresh();
  put(home, 'consent.json', { acceptedAt: '2026-01-01T00:00:00Z' });
  const moved = common(home, `m.claimOwner(${JSON.stringify(me('0151'))})`);
  assert.equal(moved, null);
  assert.ok(has(home, 'consent.json'), 'the first yes was moved aside');
  fs.rmSync(home, { recursive: true, force: true });
});

test('someone who linked before owners were recorded keeps their chats: the folder is stamped from the session still linked', () => {
  const home = fresh();
  put(home, 'whitelist.json', { chats: [group('00001')] });
  const stamped = common(home, `m.stampOwner(${JSON.stringify(me('0152'))})`);
  assert.equal(stamped, true);
  assert.equal(common(home, `m.readOwner()`), phone('0152').split('@')[0]);
  const moved = common(home, `m.claimOwner(${JSON.stringify(me('0152'))})`);
  assert.equal(moved, null, 'the upgrading owner lost their chosen chats');
  assert.ok(has(home, 'whitelist.json'));
  assert.equal(common(home, `m.stampOwner(${JSON.stringify(me('0153'))})`), false, 'a recorded owner was overwritten');
  fs.rmSync(home, { recursive: true, force: true });
});

test('link.sh stamps the owner from the current session before it moves that session aside', () => {
  const sh = fs.readFileSync(path.join(BRIDGE, 'link.sh'), 'utf8');
  const stamp = sh.indexOf('stamp-owner');
  const backup = sh.indexOf('mv "$AUTH" "$BK"');
  assert.ok(stamp > 0 && stamp < backup, 'link.sh does not stamp the owner before the backup');
  const col = fs.readFileSync(path.join(BRIDGE, 'collector.js'), 'utf8');
  assert.match(col, /stampOwner\(/, 'the collector does not stamp an upgrading owner on start');
});

test('a different number must say yes to the risk again, after the link, before anything is captured', () => {
  const home = fresh();
  common(home, `m.claimOwner(${JSON.stringify(me('0154'))})`);
  put(home, 'consent.json', { acceptedAt: '2026-01-01T00:00:00Z' });
  put(home, 'whitelist.json', { chats: [] });
  assert.equal(common(home, `m.consentGiven()`), true);
  const moved = common(home, `m.claimOwner(${JSON.stringify(me('0155'))})`);
  assert.ok(moved && fs.existsSync(path.join(moved, 'consent.json')), 'the previous yes stayed for the new number');
  assert.equal(common(home, `m.consentGiven()`), false);
  const col = fs.readFileSync(path.join(BRIDGE, 'collector.js'), 'utf8');
  assert.match(col, /consentGiven\(\)/, 'the collector captures without checking for a yes');
  const sh = fs.readFileSync(path.join(BRIDGE, 'link.sh'), 'utf8');
  assert.match(sh.slice(sh.indexOf('RC=$?')), /consent\.json/, 'link.sh does not ask again after the link');
  fs.rmSync(home, { recursive: true, force: true });
});

// ---- 6. Family holds by chat ----

test('a family chat whose name holds a number is held', () => {
  const home = fresh();
  const chat = group('00002');
  const name = `Dad ${['054', '555', '0123'].join('-')}`;
  put(home, 'chats-cache.json', { [chat]: { name, group: true } });
  put(home, 'config.json', { family: [name] });
  put(home, 'msgs.jsonl', JSON.stringify({ chat, ts: 1767261600, from: 'Noa Example', text: 'Flights booked.' }) + '\n');
  const out = sweep(home, '0');
  assert.equal(out.hold_for_yes.length, 1, `not held: ${JSON.stringify(out.hold_for_yes)}`);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a "Mom" contact also seen under her push name is held', () => {
  const home = fresh();
  // The picker shows the contact name on the private id; her messages are stored under the phone
  // id, which the registry knows by her push name.
  put(home, 'chats-cache.json', { [priv('0160')]: { name: 'Mom' }, [phone('0160')]: { name: 'Ruth Example' } });
  put(home, 'lid-map.json', { [priv('0160').split('@')[0]]: phone('0160').split('@')[0] });
  put(home, 'config.json', { family: ['Mom'] });
  put(home, 'msgs.jsonl', JSON.stringify({ chat: phone('0160'), ts: 1767261600, from: 'Ruth Example', text: 'Dinner Friday?' }) + '\n');
  const out = sweep(home, '0');
  assert.equal(out.hold_for_yes.length, 1, `not held: ${JSON.stringify(out)}`);
  fs.rmSync(home, { recursive: true, force: true });
});

test('setup records a family chat by its id, so a rename does not lose the hold', () => {
  const home = fresh();
  const chat = group('00003');
  put(home, 'chats-cache.json', { [chat]: { name: 'Cousins', group: true } });
  const file = path.join(home, 'name.txt');
  fs.writeFileSync(file, 'Cousins');
  execFileSync('node', [SETUP, 'family', 'add', '--file', file], { env: { ...process.env, WA_HOME: home } });
  const cfg = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  assert.deepEqual(cfg.familyIds, [chat]);
  put(home, 'chats-cache.json', { [chat]: { name: 'Cousins and kids', group: true } });
  put(home, 'msgs.jsonl', JSON.stringify({ chat, ts: 1767261600, from: 'Noa Example', text: 'Party Saturday.' }) + '\n');
  assert.equal(sweep(home, '0').hold_for_yes.length, 1, 'renaming the chat dropped the hold');
  fs.rmSync(home, { recursive: true, force: true });
});

// ---- 8. The private-id link, learned from messages ----

test('a chat chosen by its private id keeps messages that arrive under its phone id', async () => {
  const home = fresh();
  const { makeCanon, isChosen } = await import(path.join(BRIDGE, 'watch.js'));
  const canon = makeCanon(path.join(home, 'auth'), path.join(home, 'lid-map.json'));
  const chosen = new Set([priv('0142')]);
  assert.equal(isChosen(canon, chosen, RECORDED.phone_with_private_alt.key), true, 'dropped');
  assert.equal(isChosen(canon, new Set([phone('0143')]), RECORDED.private_with_phone_alt.key), true, 'dropped the other way round');
  assert.equal(isChosen(canon, chosen, RECORDED.phone_only.key), false, 'an unrelated chat was captured');
  // The link is kept for the next process (the read, the coverage check).
  const again = makeCanon(path.join(home, 'auth'), path.join(home, 'lid-map.json'));
  assert.equal(again(priv('0142')), phone('0142'));
  fs.rmSync(home, { recursive: true, force: true });
});

test('the coverage check shows a chat chosen by its private id with no link to its phone id', () => {
  const home = fresh();
  put(home, 'whitelist.json', { chats: [priv('0170')] });
  put(home, 'chats-cache.json', { [priv('0170')]: { name: 'Supplier' } });
  const out = sweep(home, '--coverage');
  assert.equal(out.no_phone_link?.length, 1, `the gap is hidden: ${JSON.stringify(out)}`);
  assert.doesNotMatch(JSON.stringify(out), /\d{7,}/);
  fs.rmSync(home, { recursive: true, force: true });
});

// ---- Notes ----

test('two people sending the same words in the same second are two lines', () => {
  const home = fresh();
  const chat = group('00004');
  put(home, 'chats-cache.json', { [chat]: { name: 'Board', group: true } });
  put(home, 'msgs.jsonl', [
    { chat, ts: 1767261600, from: 'Noa Example', text: 'Yes' },
    { chat, ts: 1767261600, from: 'Omer Example', text: 'Yes' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  assert.equal(sweep(home, '0').total_messages, 2);
  fs.rmSync(home, { recursive: true, force: true });
});

test('unnamed and same-name chats keep their labels from one read to the next', () => {
  const home = fresh();
  const [a, b, c, d] = [group('00005'), group('00006'), group('00007'), group('00008')];
  put(home, 'chats-cache.json', { [a]: { name: 'Dana' }, [b]: { name: 'Dana' } });
  const line = (chat, ts) => JSON.stringify({ chat, ts, from: 'Noa Example', text: `from ${chat.slice(-8, -5)}` }) + '\n';
  const labels = (out) => Object.fromEntries(Object.entries(out.chats).map(([label, msgs]) => [msgs[0].text, label]));
  put(home, 'msgs.jsonl', line(b, 1767261600) + line(c, 1767261601));
  const one = labels(sweep(home, '0'));
  put(home, 'msgs.jsonl', line(a, 1767261600) + line(d, 1767261601) + line(b, 1767261602) + line(c, 1767261603));
  const two = labels(sweep(home, '0'));
  for (const [text, label] of Object.entries(one)) assert.equal(two[text], label, `the chat labelled ${label} was relabelled ${two[text]}`);
  assert.notEqual(two[`from ${a.slice(-8, -5)}`], two[`from ${b.slice(-8, -5)}`]);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a held item has numbers removed at every depth', () => {
  const home = fresh();
  const file = path.join(home, 'item.json');
  const n = ['415', '555', '0123'].join('-');
  fs.writeFileSync(file, JSON.stringify({ chat: 'Mom', summary: 'call back', details: { note: `ring ${n}`, list: [`or ${n}`] } }));
  execFileSync('node', [PENDING, 'add', '--file', file], { env: { ...process.env, WA_HOME: home } });
  const held = fs.readFileSync(path.join(home, 'pending-approval.jsonl'), 'utf8');
  assert.ok(!held.includes('0123'), `a nested number was kept: ${held}`);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a chat first seen through a message is not named after the sender', async () => {
  const { nameFromMessage } = await import(path.join(BRIDGE, 'watch.js'));
  const g = nameFromMessage({}, RECORDED.group_first_seen);
  assert.notEqual(g.name, 'Maya Example', 'the group took the sender\'s name');
  const one = nameFromMessage({}, RECORDED.phone_only);
  assert.equal(one.provisional, true, 'a push name is shown as if confirmed');
  const known = nameFromMessage({ name: 'Board' }, RECORDED.group_first_seen);
  assert.equal(known.name, 'Board');
  assert.ok(!known.provisional);
});

test('a message the owner sent teaches no link: its second id is the owner\'s own number', async () => {
  const home = fresh();
  const { makeCanon, isChosen } = await import(path.join(BRIDGE, 'watch.js'));
  const canon = makeCanon(path.join(home, 'auth'), path.join(home, 'lid-map.json'));
  const mine = { remoteJid: priv('0180'), remoteJidAlt: phone('0181'), fromMe: true, id: '3EB0AAAA0009' };
  isChosen(canon, new Set(), mine);
  assert.equal(canon(priv('0180')), priv('0180'), 'the chat was linked to the owner\'s own number');
  assert.equal(has(home, 'lid-map.json'), false);
  fs.rmSync(home, { recursive: true, force: true });
});
