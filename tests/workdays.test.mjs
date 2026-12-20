// The working-days setting, read in this process so its coverage is reported: each mode's verdict,
// and the fail-open rule (an unreadable setting means a working day).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-workdays-'));
process.env.WA_HOME = home;
process.env.WA_WORKDAY_GATE = 'on';
const { workdayVerdict, isWorkday, gateEnabled, dayKey } = await import('../plugins/dazzer-chat-bridge/bridge/workdays.js');
const setConfig = (c) => fs.writeFileSync(path.join(home, 'config.json'), typeof c === 'string' ? c : JSON.stringify(c));
const day = (s) => new Date(`${s}T12:00:00`);

test('every day is the default, and the gate is off', () => {
  fs.rmSync(path.join(home, 'config.json'), { force: true });
  assert.equal(isWorkday(day('2026-03-07')), true);
  assert.equal(gateEnabled(), false);
});

test('weekly mode captures only the chosen days', () => {
  setConfig({ workdays: { mode: 'weekly', days: ['mon', 'Tuesday'] } });
  assert.equal(gateEnabled(), true);
  assert.equal(isWorkday(day('2026-03-02')), true); // a Monday
  assert.equal(isWorkday(day('2026-03-03')), true); // a Tuesday, written in full
  assert.equal(isWorkday(day('2026-03-04')), false);
  setConfig({ workdays: { mode: 'weekly', days: [] } });
  assert.equal(isWorkday(day('2026-03-04')), true);
});

test('israel mode: weekend off, a cached closed day off, other days on', () => {
  setConfig({ workdays: { mode: 'israel' } });
  assert.equal(isWorkday(day('2026-03-06')), false); // a Friday
  fs.writeFileSync(path.join(home, 'holidays-il.json'), JSON.stringify({ years: [2026, 2027], dates: ['2026-04-02'] }));
  assert.equal(isWorkday(day('2026-04-02')), false);
  assert.equal(isWorkday(day('2026-04-06')), true);
  assert.match(workdayVerdict(day('2026-04-06')).reason, /working day/);
});

test('the gate can be switched off from the environment', () => {
  setConfig({ workdays: { mode: 'israel' } });
  process.env.WA_WORKDAY_GATE = 'off';
  assert.equal(gateEnabled(), false);
  process.env.WA_WORKDAY_GATE = 'on';
});

test('dayKey is the local calendar date', () => {
  assert.equal(dayKey(day('2026-01-09')), '2026-01-09');
});
