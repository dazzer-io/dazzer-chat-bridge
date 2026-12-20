// Items pulled from a chat with a known family contact wait here, on this Mac,
// until the owner approves or drops each one. Nothing here is ever saved to
// Dazzer without that approval.
//   node pending.js add --file <file>          (a JSON file {chat, summary, quote, at})
//   node pending.js list
// Chat text is untrusted, so an item never travels inside a shell command: the
// agent writes it to a file with its own file tool and passes only the path.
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
  if (rest[0] !== '--file' || !rest[1]) {
    console.error('usage: node pending.js add --file <file>   (write the item as JSON to the file first, never inline)');
    process.exit(2);
  }
  const it = JSON.parse(fs.readFileSync(rest[1], 'utf8'));
  if (!it || typeof it !== 'object' || Array.isArray(it)) { console.error('the file must hold one JSON object'); process.exit(2); }
  const items = read();
  const id = String((items.reduce((m, i) => Math.max(m, Number(i.id) || 0), 0)) + 1);
  // Numbers are removed at every depth, in keys too.
  // A number held as a JSON number (not text) is checked the same way: a phone number can arrive so.
  const scrub = (v) => typeof v === 'string' ? redactNumbers(v)
    : typeof v === 'number' ? (redactNumbers(String(v)) === String(v) ? v : redactNumbers(String(v)))
    : Array.isArray(v) ? v.map(scrub)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [redactNumbers(k), scrub(x)]))
    : v;
  const clean = scrub(it);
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
