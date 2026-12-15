// Every workflow grants its token nothing at the top, and every action is pinned
// to a full 40-character commit id, so a moved tag can never change what runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.yml'));

test('there are workflows to check', () => assert.ok(files.length >= 3));

for (const f of files) {
  const text = readFileSync(new URL(f, dir), 'utf8');
  test(`${f}: the token grants nothing at the top`, () => {
    assert.match(text, /^permissions: \{\}\s*$/m);
  });
  test(`${f}: every action is pinned to a full commit`, () => {
    const uses = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map(m => m[1]).filter(u => !u.startsWith('./'));
    for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, `${u} is not pinned to a full commit`);
  });
  test(`${f}: no dangerous trigger`, () => {
    assert.doesNotMatch(text, /pull_request_target|workflow_run|secrets:\s*inherit/);
  });
}
