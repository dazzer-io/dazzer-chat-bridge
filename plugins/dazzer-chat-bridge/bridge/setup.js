// Settings for the WhatsApp bridge, read and written by the /chat-bridge skill
// during setup. Never touches WhatsApp itself.
//
//   node setup.js show
//   node setup.js workdays every-day
//   node setup.js workdays israel
//   node setup.js workdays weekly mon,tue,wed,thu,fri
//   node setup.js alerts-command <argv...>     (empty to clear)
//   node setup.js check-day [YYYY-MM-DD]
//   node setup.js accept-risk                  (only after the person said yes to the account risk)
//   node setup.js family add|remove --file <file>  (the file holds the chat name; items from it wait for a yes)
//   node setup.js family list
import fs from 'fs';
import path from 'path';
import { HOME, AUTH_DIR, CHATS_CACHE_PATH, readConfig, writeConfig, stampOwner } from './wa-common.js';
import { workdayVerdict, ensureIsraeliHolidays } from './workdays.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const [cmd, ...rest] = process.argv.slice(2);

function fail(msg) { console.error(msg); process.exit(2); }

if (cmd === 'workdays') {
  const mode = rest[0];
  if (mode === 'every-day') writeConfig({ workdays: { mode, days: DAYS } });
  else if (mode === 'israel') {
    writeConfig({ workdays: { mode, days: ['sun', 'mon', 'tue', 'wed', 'thu'] } });
    const h = await ensureIsraeliHolidays();
    if (!h.dates.length) console.log('Note: the Israeli holiday list could not be fetched yet. Capture runs on holidays until it can.');
  } else if (mode === 'weekly') {
    const days = String(rest[1] || '').split(',').map(s => s.trim().slice(0, 3).toLowerCase()).filter(Boolean);
    const bad = days.filter(d => !DAYS.includes(d));
    if (!days.length || bad.length) fail(`List the working days, e.g. weekly mon,tue,wed,thu,fri${bad.length ? ` (not a day: ${bad.join(', ')})` : ''}`);
    writeConfig({ workdays: { mode, days } });
  } else fail('workdays needs one of: every-day | israel | weekly <days>');
  console.log(JSON.stringify(readConfig().workdays));
} else if (cmd === 'alerts-command') {
  writeConfig({ alerts: { command: rest.length ? rest : null } });
  console.log(JSON.stringify(readConfig().alerts));
} else if (cmd === 'check-day') {
  const d = rest[0] ? new Date(`${rest[0]}T12:00:00`) : new Date();
  console.log(JSON.stringify(workdayVerdict(d)));
} else if (cmd === 'accept-risk') {
  // The record that the person read the account risk and said yes. link.sh
  // refuses to run without it.
  const file = path.join(HOME, 'consent.json');
  fs.writeFileSync(file, JSON.stringify({ acceptedAt: new Date().toISOString(), notice: 'unofficial client; the number can be suspended or banned; not affiliated with WhatsApp or Meta; reads only, never sends' }, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ recorded: file }));
} else if (cmd === 'stamp-owner') {
  // Run by link.sh before it moves the current session aside: a folder from before owners were
  // recorded is stamped from the number still linked, so that person keeps their chats.
  let me = null;
  try { const c = JSON.parse(fs.readFileSync(path.join(AUTH_DIR, 'creds.json'), 'utf8')); if (c.account && c.me) me = c.me.id; } catch {}
  console.log(JSON.stringify({ stamped: me ? stampOwner(me) : false }));
} else if (cmd === 'family') {
  // Kept on this Mac only. A brand-new Dazzer knows nobody's family, so this list
  // is what makes "items from family wait for your yes" true from the first day.
  // A chat name is set by other people and can hold quotes or shell code, so the AI hands it over
  // in a file (--file <file>, the name as plain text), never on the command line.
  const [op, ...words] = rest;
  const name = words[0] === '--file'
    ? (words[1] ? fs.readFileSync(words[1], 'utf8').trim() : '')
    : words.join(' ').trim();
  const now = new Set(readConfig().family || []);
  const ids = new Set(readConfig().familyIds || []);
  // The chats that carry this name now, as the picker shows it, recorded by id so a later rename
  // or a second name for the same person does not lose the hold.
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(CHATS_CACHE_PATH, 'utf8')); } catch {}
  const named = Object.entries(cache).filter(([, v]) => v && String(v.name).trim().toLowerCase() === name.toLowerCase()).map(([id]) => id);
  if (op === 'add' && name) { now.add(name); named.forEach((id) => ids.add(id)); }
  else if (op === 'remove' && name) { now.delete(name); named.forEach((id) => ids.delete(id)); }
  else if (op !== 'list') fail('family add --file <file> | family remove --file <file> | family list (the file holds the chat name)');
  if (op !== 'list') writeConfig({ family: [...now], familyIds: [...ids] });
  console.log(JSON.stringify({ family: [...now] }));
} else if (cmd === 'show' || !cmd) {
  console.log(JSON.stringify({ home: HOME, ...readConfig() }, null, 2));
} else fail(`unknown command: ${cmd}`);
