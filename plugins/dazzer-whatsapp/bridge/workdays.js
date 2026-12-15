// Which days the collector is allowed to be connected, per the person's own
// setting (config.json, chosen at setup):
//   every-day  capture always (the default)
//   weekly     only the listed weekdays, e.g. ['mon','tue','wed','thu','fri']
//   israel     Sun-Thu, minus the days Israeli offices close: every yom tov and
//              the eve of each one (not Chol HaMoed, Purim, Tisha B'Av or
//              Chanukah, when people work). Dates come from the Hebcal Israeli
//              calendar, cached in WA_HOME, never hardcoded.
//
// FAILS OPEN on purpose: an unreadable setting, a failed holiday fetch or any
// unexpected error means "working day". Staying connected on a day off is a far
// smaller loss than going dark on a working day.
import fs from 'fs';
import path from 'path';
import { HOME, readConfig, log } from './wa-common.js';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HOLIDAYS_PATH = path.join(HOME, 'holidays-il.json');

export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readHolidays() {
  try { return JSON.parse(fs.readFileSync(HOLIDAYS_PATH, 'utf8')); } catch { return { years: [], dates: [] }; }
}

// Office-closed dates for one civil year: yom tov days, plus an "Erev X" day
// when the next day is a yom tov.
async function fetchIsraeliYear(year) {
  const url = `https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&min=off&mod=off&nx=off&year=${year}&month=x&ss=off&mf=off&c=off&geo=none&s=off&i=on`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`hebcal ${res.status}`);
  const items = (await res.json()).items || [];
  const yomtov = new Set(items.filter(it => it.yomtov && it.date).map(it => it.date.slice(0, 10)));
  const out = new Set(yomtov);
  for (const it of items) {
    const d = (it.date || '').slice(0, 10);
    if (!d || !String(it.title || '').startsWith('Erev ')) continue;
    const next = new Date(`${d}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    if (yomtov.has(next.toISOString().slice(0, 10))) out.add(d);
  }
  return [...out];
}

// Make sure the cached list covers this year and next. Best effort: a failed
// refresh leaves the old list in place and the gate keeps failing open.
let refreshing = null;
export function ensureIsraeliHolidays() {
  const have = readHolidays();
  const y = new Date().getFullYear();
  if (have.years.includes(y) && have.years.includes(y + 1)) return Promise.resolve(have);
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const dates = new Set(have.dates);
      const years = new Set(have.years);
      for (const yr of [y, y + 1]) {
        if (years.has(yr)) continue;
        for (const d of await fetchIsraeliYear(yr)) dates.add(d);
        years.add(yr);
      }
      const next = { years: [...years].sort(), dates: [...dates].sort(), refreshedAt: new Date().toISOString() };
      fs.writeFileSync(HOLIDAYS_PATH, JSON.stringify(next, null, 2));
      log(`israeli holiday list refreshed: ${next.dates.length} dates, years ${next.years.join(', ')}`);
      return next;
    } catch (e) {
      log(`israeli holiday refresh failed (${e.message}); the gate fails open`);
      return have;
    } finally { refreshing = null; }
  })();
  return refreshing;
}

// { work: boolean, reason: string } for a date (default today, local time).
export function workdayVerdict(d = new Date()) {
  try {
    const { workdays } = readConfig();
    const dow = DAY_NAMES[d.getDay()];
    const key = dayKey(d);
    if (workdays.mode === 'weekly') {
      const days = (workdays.days || []).map(s => String(s).slice(0, 3).toLowerCase());
      if (!days.length) return { work: true, reason: 'no days listed, capturing' };
      return days.includes(dow) ? { work: true, reason: `${dow} is a chosen day` } : { work: false, reason: `${dow} is not a chosen day` };
    }
    if (workdays.mode === 'israel') {
      if (dow === 'fri' || dow === 'sat') return { work: false, reason: `${key} is the Israeli weekend` };
      const h = readHolidays();
      if (!h.years.includes(d.getFullYear())) {
        ensureIsraeliHolidays();
        return { work: true, reason: `no holiday list for ${d.getFullYear()} yet, capturing` };
      }
      if (h.dates.includes(key)) return { work: false, reason: `${key} is an Israeli office-closed day` };
      return { work: true, reason: `${key} is an Israeli working day` };
    }
    return { work: true, reason: 'captures every day' };
  } catch (e) {
    return { work: true, reason: `could not read the setting (${e.message}), capturing` };
  }
}

export function isWorkday(d = new Date()) { return workdayVerdict(d).work; }

// The setting is on whenever it can ever pause capture.
export function gateEnabled() {
  if ((process.env.WA_WORKDAY_GATE || 'on').toLowerCase() === 'off') return false;
  const { workdays } = readConfig();
  return workdays.mode === 'israel' || workdays.mode === 'weekly';
}
