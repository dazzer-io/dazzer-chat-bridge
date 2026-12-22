// Phone numbers and WhatsApp chat ids never leave this machine. Everything the
// bridge hands to an assistant (and so, potentially, to Dazzer, which other
// people read) passes through here first. People are named, never numbered.
//
// What counts as a phone number, so the promise in the README is exact:
//   - a WhatsApp chat id (digits, then @ and s.whatsapp.net, lid, g.us or c.us);
//   - anything starting with + and holding 7 to 15 digits, with spaces, dashes,
//     dots, slashes or brackets between them;
//   - 7 to 15 digits written with spaces, dashes (en and em dashes too), dots,
//     slashes or brackets between groups, in any country's grouping, landlines
//     included; a word, a full stop or a comma right before or after it does not
//     hide it (tel.054-..., phone0541...);
//   - 10 to 15 digits written with nothing between them, or 8 or 9 standing alone (the usual
//     Spanish, Portuguese, Polish and Czech 9-digit mobile, the Danish and Norwegian 8-digit
//     number): with a space, a bracket, a quote, the start or end of the text, or a full stop,
//     comma, colon, semicolon, ! or ? beside it;
//   - 9 digits dotted in three groups of three, unless the last group is 000.
// Not covered: digits in other scripts (Arabic-Indic, full-width).
// Left alone, because they are not phone numbers: dates (2026-03-03, 16.12.2026, 12/05/2026,
// 20261216, 16122026), year ranges (2025-2026), amounts grouped in thousands (1,500,000,
// 1.500.000, 1 500 000), round amounts of 8 or 9 digits ending in 000, times,
// lists of figures with two or more lone digits (0 0 820 200), any figure under 7 digits,
// 8 or 9 digits inside a longer token (a commit hash, an id followed by + or @) or starting 00,
// and a chat's own id (a whole, well-formed UUID, versions 1 to 8, with no letter, digit or dash
// against it). A number beside such an id is judged on its own, as if the id were not there.
// So an 8 or 9 digit figure standing alone that is not a phone (an order number, say) is hidden
// too: the safe side for something an AI and a shared memory will read.
const CHAT_ID = /\b\d{6,20}(?::\d+)?@(?:s\.whatsapp\.net|lid|g\.us|c\.us)\b/g;
// A run that may be a number: an optional +, an optional opening bracket, then
// digits with spaces, dashes, dots and brackets between them. It never starts
// inside a word or a longer figure, and never ends where a digit follows.
// Dashes of every kind, underscores, and the invisible direction and joining marks that
// right-to-left text and pasted contact cards put inside a number.
const SEP = '\\s().\\-_/\u2010-\u2015\u2212\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069';
const GROUPS = new RegExp(`[${SEP}]+`);
const RUN = new RegExp(`(?<!\\d)(?<!\\d[.,])(?:\\+\\s?)?\\(?\\d[\\d${SEP}]*\\d(?!\\d)`, 'g');

// A whole UUID, with the separators around it. Those are taken too, so that an 8 or 9 digit number
// written against an id, as in 5..._<id> or <id>/5..., still counts as standing alone. A bracket
// right before a digit is left, since it opens the number that follows.
const UUID = new RegExp(`[${SEP}]{0,9}(?<![a-z0-9-])[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?![a-z0-9-])(?:(?!\\(\\d)[${SEP}]){0,9}`, 'gi');
// Hidden from the search under as many semicolons: positions hold, no run crosses one, and a
// number may stand beside one.
const maskIds = (text) => text.replace(UUID, id => ';'.repeat(id.length));

const DATE = [
  /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/,           // 2026-03-03
  /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/,         // 16.12.2026, 03-03-26, 12/05/2026
];
// 8 digits that read as a date, year first or last (YYYYMMDD or DDMMYYYY).
function compactDate(s) {
  if (s.length !== 8) return false;
  const ok = (y, m, d) => /^(?:19|20)\d\d$/.test(y) && +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31;
  return ok(s.slice(0, 4), s.slice(4, 6), s.slice(6)) || ok(s.slice(4), s.slice(2, 4), s.slice(0, 2));
}
const YEARS = /^(?:19|20)\d\d\s?-\s?(?:19|20)\d\d$/;  // 2025-2026
const THOUSANDS = [
  /^\d{1,3}(?:[.,]\d{3})+$/,                   // 1.500.000
  /^\d{1,2}(?: \d{3})+$/,                      // 1 500 000 (a 3-digit first group reads as a phone)
];

// What may stand beside a bare 8 or 9 digit number for it to count as one.
const ALONE_BEFORE = /^$|[\s(\[{"'“‘:,;]$/;
const ALONE_AFTER = /^$|^[\s)\]}"'”’.,;:!?]/;

function isPhone(run, before = '', after = '') {
  const s = run.trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (s.startsWith('+')) return true;
  // Unbroken: 8 or more digits, except a compact date or a round 8 or 9 digit amount.
  if (/^\d+$/.test(s)) {
    if (digits.length >= 10) return true;
    if (digits.length < 8 || s.startsWith('00')) return false;
    // Nine digits from a single 0 is a local number with its trunk 0 (an Israeli landline), glued or not.
    if (digits.length === 9 && s[0] === '0') return true;
    if (!ALONE_BEFORE.test(before) || !ALONE_AFTER.test(after)) return false;
    return !compactDate(s) && !/000$/.test(s);
  }
  const bare = s.replace(/^\(|\)$/g, '');
  // Three dotted groups of three is a Spanish mobile; ending in 000 it is an amount.
  if (/^\d{3}\.\d{3}\.\d{3}$/.test(bare) && !/000$/.test(bare)) return true;
  if (DATE.some(rx => rx.test(bare)) || YEARS.test(bare) || THOUSANDS.some(rx => rx.test(bare))) return false;
  // Two or more lone digits among the groups reads as a list of figures (0 0 820 200), not a number.
  if (s.split(GROUPS).filter(g => g.length === 1).length >= 2) return false;
  return true;
}

// [start, end) of every phone number in text. A run that is not one as a whole
// (a date followed by a number, say) is tried again from its next group.
function phoneSpans(original) {
  const text = maskIds(original);
  const spans = [];
  for (const m of text.matchAll(RUN)) {
    let start = m.index, run = m[0];
    while (run) {
      if (isPhone(run, text.slice(Math.max(0, start - 1), start), text.slice(start + run.length, start + run.length + 1))) { spans.push([start, start + run.length]); break; }
      const gap = run.search(/\s+\S/);
      if (gap === -1) break;
      const skip = run.slice(gap).search(/\S/) + gap;
      start += skip; run = run.slice(skip);
      const again = run.match(new RegExp(`^(?:\\+\\s?)?\\(?\\d[\\d${SEP}]*\\d`));
      run = again ? again[0] : '';
    }
  }
  return spans;
}

export function redactNumbers(text) {
  let out = String(text ?? '').replace(CHAT_ID, '[number removed]');
  const spans = phoneSpans(out);
  for (let i = spans.length - 1; i >= 0; i--) {
    const [a, b] = spans[i];
    out = out.slice(0, a) + '[number removed]' + out.slice(b);
  }
  return out;
}

export function hasNumber(text) {
  const s = String(text ?? '');
  CHAT_ID.lastIndex = 0;
  const id = CHAT_ID.test(s);
  CHAT_ID.lastIndex = 0;
  return id || phoneSpans(s).length > 0;
}

// A label that is only a number or an id (no name was ever seen for it).
export function isNumberish(label) {
  const s = String(label ?? '').trim();
  return !s || /^[+\d\s\-().:@a-z.]*$/i.test(s) && /\d{6,}/.test(s.replace(/\D/g, ''));
}

// A log sink that hides numbers in every line before it is written. The WhatsApp library logs the
// linked id (it holds the phone number) when pairing completes, and that log is read when a link
// fails.
export function numberHidingSink(write) {
  return { write: (line) => write(redactNumbers(String(line))) };
}
