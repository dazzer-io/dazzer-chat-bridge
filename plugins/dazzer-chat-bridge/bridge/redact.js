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
//   - 10 to 15 digits written with nothing between them, or 9 starting with 0.
// Not covered: digits in other scripts (Arabic-Indic, full-width), and a bare
// 9-digit number that does not start with 0.
// Left alone, because they are not phone numbers: dates (2026-03-03, 16.12.2026, 12/05/2026),
// year ranges (2025-2026), amounts grouped in thousands (1,500,000, 1.500.000,
// 1 500 000), times, lists of figures with two or more lone digits (0 0 820 200),
// and any figure under 7 digits.
const CHAT_ID = /\b\d{6,20}(?::\d+)?@(?:s\.whatsapp\.net|lid|g\.us|c\.us)\b/g;
// A run that may be a number: an optional +, an optional opening bracket, then
// digits with spaces, dashes, dots and brackets between them. It never starts
// inside a word or a longer figure, and never ends where a digit follows.
// Dashes of every kind, underscores, and the invisible direction and joining marks that
// right-to-left text and pasted contact cards put inside a number.
const SEP = '\\s().\\-_/\u2010-\u2015\u2212\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069';
const GROUPS = new RegExp(`[${SEP}]+`);
const RUN = new RegExp(`(?<!\\d)(?<!\\d[.,])(?:\\+\\s?)?\\(?\\d[\\d${SEP}]*\\d(?!\\d)`, 'g');

const DATE = [
  /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/,           // 2026-03-03
  /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/,         // 16.12.2026, 03-03-26, 12/05/2026
];
const YEARS = /^(?:19|20)\d\d\s?-\s?(?:19|20)\d\d$/;  // 2025-2026
const THOUSANDS = [
  /^\d{1,3}(?:[.,]\d{3})+$/,                   // 1.500.000
  /^\d{1,2}(?: \d{3})+$/,                      // 1 500 000 (a 3-digit first group reads as a phone)
];

function isPhone(run) {
  const s = run.trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (s.startsWith('+')) return true;
  // Unbroken: 10 or more digits, or 9 starting with 0 (a national number such as an Israeli landline).
  if (/^\d+$/.test(s)) return digits.length >= 10 || (digits.length === 9 && s[0] === '0');
  const bare = s.replace(/^\(|\)$/g, '');
  if (DATE.some(rx => rx.test(bare)) || YEARS.test(bare) || THOUSANDS.some(rx => rx.test(bare))) return false;
  // Two or more lone digits among the groups reads as a list of figures (0 0 820 200), not a number.
  if (s.split(GROUPS).filter(g => g.length === 1).length >= 2) return false;
  return true;
}

// [start, end) of every phone number in text. A run that is not one as a whole
// (a date followed by a number, say) is tried again from its next group.
function phoneSpans(text) {
  const spans = [];
  for (const m of text.matchAll(RUN)) {
    let start = m.index, run = m[0];
    while (run) {
      if (isPhone(run)) { spans.push([start, start + run.length]); break; }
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
