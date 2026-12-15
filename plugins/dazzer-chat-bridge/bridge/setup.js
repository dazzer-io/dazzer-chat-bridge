// Settings for the WhatsApp bridge, read and written by the /chat-bridge skill
// during setup. Never touches WhatsApp itself.
//
//   node setup.js show
//   node setup.js workdays every-day
//   node setup.js workdays israel
//   node setup.js workdays weekly mon,tue,wed,thu,fri
//   node setup.js alerts-command <argv...>     (empty to clear)
//   node setup.js check-day [YYYY-MM-DD]
import { HOME, readConfig, writeConfig } from './wa-common.js';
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
} else if (cmd === 'show' || !cmd) {
  console.log(JSON.stringify({ home: HOME, ...readConfig() }, null, 2));
} else fail(`unknown command: ${cmd}`);
