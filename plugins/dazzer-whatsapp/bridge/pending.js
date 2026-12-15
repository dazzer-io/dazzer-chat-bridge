// Items pulled from a chat with a known family contact wait here, on this Mac,
// until the owner approves or drops each one. Nothing here is ever saved to
// Dazzer without that approval.
//   node pending.js add '<json: {chat, summary, quote, at}>'
//   node pending.js list
//   node pending.js done <id> [<id>...]       (approved and saved, or dropped)
import fs from 'fs';
import path from 'path';
import { HOME } from './wa-common.js';
import { redactNumbers } from './redact.js';

const PENDING = path.join(HOME, 'pending-approval.jsonl');
const read = () => { try { return fs.readFileSync(PENDING, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const write = (items) => fs.writeFileSync(PENDING, items.map(i => JSON.stringify(i)).join('\n') + (items.length ? '\n' : ''), { mode: 0o600 });
const [cmd, ...rest] = process.argv.slice(2);

if (cmd === 'add') {
  const it = JSON.parse(rest.join(' '));
  const items = read();
  const id = String((items.reduce((m, i) => Math.max(m, Number(i.id) || 0), 0)) + 1);
  const clean = Object.fromEntries(Object.entries(it).map(([k, v]) => [k, typeof v === 'string' ? redactNumbers(v) : v]));
  items.push({ id, ...clean, heldAt: new Date().toISOString() });
  write(items);
  console.log(JSON.stringify({ held: id }));
} else if (cmd === 'done') {
  const drop = new Set(rest);
  const items = read();
  write(items.filter(i => !drop.has(String(i.id))));
  console.log(JSON.stringify({ cleared: [...drop] }));
} else {
  console.log(JSON.stringify(read(), null, 2));
}
