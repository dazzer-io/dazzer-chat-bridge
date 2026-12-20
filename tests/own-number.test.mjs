// The person's own number never reaches a log line, the terminal or the AI conversation.
//   - link.js and collector.js print through log(), note() and console, which reach stdout (read
//     by the AI that runs link.sh) and collector.log (read by the AI when something breaks).
//   - None of those calls may carry the linked id (creds.me), which holds the phone number.
// Run: node --test tests/own-number.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BRIDGE = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'plugins', 'dazzer-chat-bridge', 'bridge');
const PRINT = /\b(?:log|note|console\.(?:log|error|warn|info))\s*\(/;

test('no printed line carries the linked number', () => {
  for (const file of fs.readdirSync(BRIDGE).filter((f) => f.endsWith('.js'))) {
    const lines = fs.readFileSync(path.join(BRIDGE, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!PRINT.test(line)) return;
      assert.doesNotMatch(line, /\$\{\s*(?:me\b|[^}]*\.me\b|[^}]*\.me\?\.|[^}]*\bme\.id)/, `${file}:${i + 1} prints the linked id, which holds the phone number`);
    });
  }
});

test('the link log hides the linked id the WhatsApp library writes when pairing completes', async () => {
  const { numberHidingSink } = await import(path.join(BRIDGE, 'redact.js'));
  const number = ['1', '555', '555', '0123'].join('');
  const lid = ['7946', '1234', '567890'].join('');
  const id = [number, ':7@s.', 'whatsapp.net'].join('');
  const lidId = [lid, ':7@', 'lid'].join('');
  const line = `${JSON.stringify({ level: 30, time: '2026-12-16T15:03:24.000Z', me: { id, lid: lidId }, deviceJids: [id] , msg: 'pairing configured successfully' })}\n`;
  const out = [];
  numberHidingSink((l) => out.push(l)).write(line);
  assert.ok(!out.join('').includes(number), 'the linked number is written to the link log');
  assert.ok(!out.join('').includes(lid), 'the linked lid is written to the link log');
  assert.match(out.join(''), /pairing configured successfully/);
  const link = fs.readFileSync(path.join(BRIDGE, 'link.js'), 'utf8');
  assert.match(link, /pino\([^\n]*numberHidingSink\(/, 'link.js does not write its WhatsApp log through the number-hiding sink');
});

test('the pairing code is not written to the log', () => {
  const src = fs.readFileSync(path.join(BRIDGE, 'link.js'), 'utf8');
  const body = src.slice(src.indexOf('async function showCode'), src.indexOf('\nfunction start('));
  assert.ok(body.length > 50, 'showCode not found');
  const lines = body.split('\n').filter((l) => /note\(|log\(/.test(l) && /\$\{code\}/.test(l));
  assert.deepEqual(lines, [], 'a log line carries the pairing code');
});
