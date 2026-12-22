// The save blocker acts on Dazzer's save tools only, and when it cannot read what it was handed it
// refuses the save rather than letting it through.
// Run: node --test tests/save-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLUGIN = path.join(ROOT, 'plugins', 'dazzer-chat-bridge');
const HOOK = path.join(PLUGIN, 'hooks', 'no-numbers.mjs');
const { hooks } = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));

const run = (input) => String(spawnSync('node', [HOOK], { input }).stdout);
const denied = (tool, toolInput) => run(JSON.stringify({ tool_name: tool, tool_input: toolInput })).includes('"deny"');
// Claude Code runs the hook only for tools its matcher matches.
const matcher = new RegExp(`^(?:${hooks.PreToolUse[0].matcher})$`);
const reaches = (tool) => matcher.test(tool);

const stamp = { text: 'Synced at ' + '17659' + '00000', note: 'a 10-digit timestamp' };
const phone = { text: 'Call Dana on 415-' + '555-' + '0100' };

test('a number in a save to Dazzer is blocked, whatever the connection is called', () => {
  // The last is how the Claude desktop app names a connector: by an opaque id.
  for (const tool of ['mcp__dazzer__remember', 'mcp__claude_ai_Dazzer__remember', 'mcp__plugin_dazzer_dazzer__track', 'mcp__0f0f0f0f-1a2b-4c3d-8e9f-a0b1c2d3e4f5__remember']) {
    assert.ok(reaches(tool), `the hook never runs for ${tool}`);
    assert.ok(denied(tool, phone), `${tool} went through`);
  }
});

test('another product\'s save tool is left alone, even with a long figure in it', () => {
  for (const tool of ['mcp__notes__remember', 'mcp__crm__track', 'mcp__memory__checkpoint']) {
    assert.ok(!(reaches(tool) && denied(tool, stamp)), `${tool} was blocked`);
  }
});

test('Dazzer\'s look-ups are not saves', () => {
  assert.ok(!(reaches('mcp__dazzer__recall') && denied('mcp__dazzer__recall', phone)));
});

test('a save the blocker cannot read is refused', () => {
  for (const input of ['', '{not json', 'null', '[]']) {
    assert.ok(run(input).includes('"deny"'), `unreadable input ${JSON.stringify(input)} went through`);
  }
});

test('a number used as a key in a save is blocked, and report_gap is checked like the other saves', () => {
  const keyed = { text: 'See the map', relates_to: { [['415-', '555-', '0100'].join('')]: 'Dana' } };
  assert.ok(denied('mcp__dazzer__remember', keyed), 'a number in a key went through');
  assert.ok(reaches('mcp__dazzer__report_gap'), 'the hook never runs for report_gap');
  assert.ok(denied('mcp__dazzer__report_gap', phone), 'report_gap carried a number through');
});

test('a checkpoint that names its chat by id goes through, and is still blocked when it holds a number too', () => {
  // Invented, and one whose digits the number pattern once refused.
  const id = ['4155', '5501-', '00ab-', '4c1d-', '8e2f-', 'a0b1c2d3e4f5'].join('');
  const save = { conversation: `local_${id}`, text: `Where chat ${id} stands: the draft is ready.` };
  assert.ok(reaches('mcp__dazzer__checkpoint'), 'the hook never runs for checkpoint');
  assert.ok(!denied('mcp__dazzer__checkpoint', save), 'a chat id was read as a phone number');
  assert.ok(denied('mcp__dazzer__checkpoint', { ...save, text: `${save.text} ${phone.text}` }), 'a number beside the id went through');
});
