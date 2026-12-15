// Phone numbers and WhatsApp chat ids never leave this machine. Everything the
// bridge hands to an assistant (and so, potentially, to Dazzer, which other
// people read) passes through here first. People are named, never numbered.
const PATTERNS = [
  /\b\d{6,20}(?::\d+)?@(?:s\.whatsapp\.net|lid|g\.us|c\.us)\b/g,   // WhatsApp chat ids
  /\+\d[\d\s\-().]{7,16}\d/g,                                       // +country numbers
  /\b(?:972|0)[-\s]?5\d[-\s]?\d{3}[-\s]?\d{4}\b/g,                  // Israeli mobiles
  /(?<![\d.,])\d{10,15}(?![\d.,])/g,                                // bare long digit runs
];

export function redactNumbers(text) {
  let out = String(text ?? '');
  for (const rx of PATTERNS) out = out.replace(rx, '[number removed]');
  return out;
}

export function hasNumber(text) {
  return PATTERNS.some(rx => { rx.lastIndex = 0; const hit = rx.test(String(text ?? '')); rx.lastIndex = 0; return hit; });
}

// A label that is only a number or an id (no name was ever seen for it).
export function isNumberish(label) {
  const s = String(label ?? '').trim();
  return !s || /^[+\d\s\-().:@a-z.]*$/i.test(s) && /\d{6,}/.test(s.replace(/\D/g, ''));
}
