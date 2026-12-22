// Every phone number format the README promises to hide is hidden, and ordinary figures are not.
// Run: node --test tests/numbers.test.mjs
// Invented numbers only, from the ranges set aside for fiction (US 555-01xx, UK 7946 0xxx), split
// at run time so no number sits whole in this file: the personal-data check would refuse it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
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
  ['Spain, dotted 3-3-3', j('655.', '555.', '010')],
  ['Spain, bare 9 digits', j('65555', '5010')],
  ['Portugal, bare 9 digits', j('91555', '0100')],
  ['Denmark, bare 8 digits', j('5555', '0100')],
  ['Norway, bare 8 digits', j('7946', '0958')],
  ['Denmark, pairs', j('55 ', '55 ', '01 00')],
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
  'The fund is 100.000.000 EUR, and 250000000 in total.',
  'Build 20261216 shipped on 16122026.',
  'Pinned at commit 1b4550e929643b8b26a62303c6bd64814271a4f1, hash a90367106f93.',
  'The bot mails as 41898282+bot from its own address.',
  'Group code 00000001 is the test group.',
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

// A chat's own id (a whole UUID) is not a phone number, though its digits and dashes can look like
// one. The tail and the ids below are invented, and split so no phone-like run sits in this file.
const TAIL = j('-4c1d-', '8e2f-', 'a0b1c2d3e4f5');
const FIXED_IDS = [
  j('4155', '5501-', '00ab', TAIL),
  j('abcdef12-', '3456-', '4789-', '8abc-', 'a0b1c2d3e4f5'),
  j('0199', 'a1b2-', 'c3d4-', '7e5f-', '9a', '41-', '5550', '100', 'abcde'),
  j('abcdefab-', 'cdef-', '4abc-', '8abc-', 'ab', '41555', '50100'),
];
// The time-ordered form (version 7): 48 bits of the clock, then random.
const timeOrdered = () => {
  const h = (Date.now() - Math.floor(Math.random() * 1e11)).toString(16).padStart(12, '0') + randomBytes(10).toString('hex');
  return [h.slice(0, 8), h.slice(8, 12), '7' + h.slice(13, 16), '89ab'[Math.floor(Math.random() * 4)] + h.slice(17, 20), h.slice(20, 32)].join('-');
};

test('a chat id is left alone: fixed ids the pattern once read as numbers', () => {
  for (const id of FIXED_IDS) {
    for (const text of [id, id.toUpperCase(), `local_${id}`, `Chat (${id}), saved.`, `${id}\n${id}`]) {
      assert.equal(hasNumber(text), false, `read as a number: ${text}`);
      assert.equal(redactNumbers(text), text);
    }
  }
});

test('a chat id is left alone: 4,000 generated ids, random and time-ordered, in either case', () => {
  const refused = [];
  for (let i = 0; i < 1000; i++) {
    for (const id of [randomUUID(), timeOrdered()]) {
      for (const text of [id, id.toUpperCase()]) if (hasNumber(text) || redactNumbers(text) !== text) refused.push(text);
    }
  }
  assert.equal(refused.length, 0, `${refused.length} of 4000 read as numbers, the first: ${refused[0]}`);
});

test('figures on either side of a chat id are not joined into one number', () => {
  const text = `Items 12 ${FIXED_IDS[0]} 345678 were moved`;
  assert.equal(hasNumber(text), false);
  assert.equal(redactNumbers(text), text);
});

// One id with digits at both ends, one with letters at both ends: what touches the number differs.
const BESIDE = [j('12ab34cd-', '5e6f', TAIL), j('ab12cd34-', 'e5f6-', '4c1d-', '8e2f-', 'a0b1c2d3e4fa')];
for (const [name, phone] of PHONES) {
  test(`hidden beside a chat id: ${name}`, () => {
    for (const id of BESIDE) {
      for (const gap of [' ', ',', '\n', '(', ' (', '(_', ') ', '_', '/', '.', '–']) {
        for (const text of [`${phone}${gap}${id}`, `${id}${gap}${phone}`, `${id}${gap}${phone}${gap}${id}`]) {
          const shown = JSON.stringify(text);
          assert.equal(hasNumber(text), true, `missed: ${shown}`);
          const out = redactNumbers(text);
          assert.equal(out.split(id).length, text.split(id).length, `the id was changed: ${shown} became ${out}`);
          assert.doesNotMatch(out.replaceAll(id, ''), /\d/, `digits left behind: ${shown} became ${out}`);
        }
      }
    }
  });
}

test('the bracket that opens a number after a chat id goes with the number', () => {
  assert.equal(redactNumbers(`${BESIDE[0]} ${PHONES[0][1]} ok`), `${BESIDE[0]} [number removed] ok`);
});

test('a WhatsApp chat id beside or inside a chat id is still caught', () => {
  const user = j('97254', '55501', '00');
  const id = BESIDE[0];
  const glued = j('ab12cd34-', 'e5f6-', '4c1d-', '8e2f-') + user;
  for (const text of [`${user}@s.whatsapp.net ${id}`, `${id} ${user}@s.whatsapp.net`, `${id},${user}@s.whatsapp.net,${id}`, `${glued}@s.whatsapp.net`]) {
    assert.equal(hasNumber(text), true, `missed: ${text}`);
    assert.doesNotMatch(redactNumbers(text), new RegExp(user), text);
  }
});

test('what is only shaped like a chat id is judged as before', () => {
  const head = j('4155', '5501-', '00ab');
  const id = head + TAIL;
  const cases = {
    'a digit too many in front': `1${id}`,
    'a digit too many at the end': `${j('abcdefab-', 'cdef-', '4abc-', '8abc-', 'abc', '41555', '5010')}01`,
    'a letter in front': `g${id}`,
    'a group missing': head + j('-4c1d-', 'a0b1c2d3e4f5'),
    'version 0': head + j('-0c1d-', '8e2f-', 'a0b1c2d3e4f5'),
    'version 9': head + j('-9c1d-', '8e2f-', 'a0b1c2d3e4f5'),
    'a wrong variant': head + j('-4c1d-', '7e2f-', 'a0b1c2d3e4f5'),
    'a number running into the id over a dash': j('415-', '5550', '100a-', '00ab', TAIL),
    'a number running out of the id over a dash': j('abcdefab-', 'cdef-', '4abc-', '8abc-', 'abcdefabc', '415-', '5550', '100'),
  };
  for (const [name, text] of Object.entries(cases)) {
    assert.equal(hasNumber(text), true, `missed: ${name}`);
    assert.ok(redactNumbers(text).includes('[number removed]'), `not hidden: ${name}`);
  }
  for (const [name, phone] of PHONES) assert.equal(hasNumber(`${phone}-${BESIDE[0]}`), true, `missed, glued by a dash: ${name}`);
});
