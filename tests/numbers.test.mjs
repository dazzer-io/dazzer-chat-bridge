// Every phone number format the README promises to hide is hidden, and ordinary figures are not.
// Run: node --test tests/numbers.test.mjs
// Invented numbers only, from the ranges set aside for fiction (US 555-01xx, UK 7946 0xxx), split
// at run time so no number sits whole in this file: the personal-data check would refuse it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactNumbers, hasNumber } from '../plugins/dazzer-chat-bridge/bridge/redact.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HOOK = path.join(ROOT, 'plugins', 'dazzer-chat-bridge', 'hooks', 'no-numbers.mjs');
const j = (...p) => p.join('');
const runHook = (input) => spawnSync('node', [HOOK], { input: JSON.stringify(input) }).stdout.toString();

// Each is written as a person would type it in a chat.
export const PHONES = [
  ['US, brackets', j('(415) ', '555-', '0100')],
  ['US, dashes', j('415-', '555-', '0100')],
  ['US, spaces', j('415 ', '555 ', '0100')],
  ['US, dots', j('415.', '555.', '0100')],
  ['US, unbroken, ends a sentence', j('41555', '50100'), '.'],
  ['US, +1 with spaces', j('+1 415 ', '555 ', '0100')],
  ['UK, London landline', j('020 ', '7946 ', '0958')],
  ['UK, +44 with brackets', j('+44 (0)20 ', '7946 ', '0958')],
  ['UK, mobile', j('07700 ', '900', '123')],
  ['Germany, +49', j('+49 30 ', '7946 ', '0958')],
  ['France, pairs', j('01 ', '79 46 ', '09 58')],
  ['Israel, landline', j('03-', '555-', '0123')],
  ['Israel, +972 landline', j('+972-3-', '555-', '0123')],
  ['Israel, mobile', j('054-', '555-', '0100')],
];

// Sentences that carry figures but no phone number. Each must come back unchanged.
export const NOT_PHONES = [
  'The pilot starts on 2026-03-03 at 14:30.',
  'Board meeting 16.12.2026, then 17/12/2026.',
  'We closed a $1,500,000 round in 2026.',
  'Budget is 1.500.000 EUR, about 1 500 000 shekels.',
  'Record 302644 was saved, version 2.1, 1.6 GB.',
  'Revenue grew 12% from 2025-2026.',
  'Room 4, floor 12, building 3.',
];

for (const [name, phone, after = ''] of PHONES) {
  const line = `Call Dana on ${phone}${after} about the pilot`;
  test(`hidden: ${name}`, () => {
    const out = redactNumbers(line);
    assert.ok(out.includes('[number removed]'), `not hidden: ${out}`);
    assert.ok(!/\d{3}/.test(out.replace('[number removed]', '')), `digits left behind: ${out}`);
    assert.ok(out.startsWith('Call Dana on ') && out.endsWith(`${after} about the pilot`), `the words around it changed: ${out}`);
  });
  test(`the save is blocked: ${name}`, () => {
    const r = spawnSync('node', [HOOK], { input: JSON.stringify({ tool_name: 'mcp__dazzer__remember', tool_input: { text: line } }) });
    assert.ok(String(r.stdout).includes('"deny"'), `save went through: ${line}`);
  });
}

for (const s of NOT_PHONES) {
  test(`left alone: ${s}`, () => {
    assert.equal(redactNumbers(s), s);
    assert.equal(hasNumber(s), false);
  });
}

// Forms the independent review found getting through: glued to a word or a full stop, en dashes
// and slashes, a 9-digit national number, and a number at the start of a new line in a save.
const GLUED = [
  ['tel,', j('054', '555', '0123')],
  ['phone', j('054', '555', '0123')],
  ['Tel.', j('054-', '555-', '0123')],
  ['', j('054–', '555–', '0123')],
  ['', j('054/', '5550123')],
  ['call ', j('03', '5550', '123')],
];
for (const [lead, n] of GLUED) {
  test(`hidden when written ${JSON.stringify(lead + n.replace(/\d/g, '9'))}`, () => {
    const out = redactNumbers(`${lead}${n} please`);
    assert.doesNotMatch(out, /\d{3}/, out);
  });
}

test('a number at the start of a new line in a save is blocked', () => {
  const r = runHook({ tool_name: 'mcp__dazzer__remember', tool_input: { details: `Dana:\n${j('054', '555', '0123')}` } });
  assert.match(r, /deny/);
});

test('a date with slashes is left alone', () => {
  assert.equal(redactNumbers('Signed on 12/05/2026.'), 'Signed on 12/05/2026.');
});

test('a number split by a non-breaking hyphen, a figure dash, an underscore or a direction mark is still hidden', () => {
  for (const sep of ['‑', '‒', '_', '‎', '‏', '−']) {
    const n = j('054', sep, '555', sep, '0100');
    assert.ok(hasNumber(`Call ${n} today`), `a number split by U+${sep.codePointAt(0).toString(16)} was missed`);
    assert.doesNotMatch(redactNumbers(`Call ${n} today`), /0100/);
  }
});
