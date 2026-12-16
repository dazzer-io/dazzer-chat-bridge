// Blocks any save to Dazzer that carries a phone number or a WhatsApp chat id.
// Dazzer is shared with the rest of the team, so a number saved there passes to
// every other account. People are saved by name; the number stays on this Mac.
//
// Which tools: Dazzer's save tools only (remember, remember_many, track,
// hand_over, checkpoint, report_gap), on a connection whose name holds "dazzer" (as Claude
// Code names one added by address or from a Claude account), or on one the
// Claude desktop app names by an opaque id, since there the name is not shown.
// Other tools are not touched, with one exception: a connection named by an id
// may belong to another product, and its tools with these same names are checked
// too (docs/decisions/0002). hooks.json holds the same rule as its matcher, so the
// hook does not even start for other tools.
//
// Fails closed: input it cannot read is refused, never waved through.
import { hasNumber } from '../bridge/redact.js';

const SAVES = '(?:remember|remember_many|track|hand_over|checkpoint|report_gap)';
const DAZZER_SAVE = new RegExp(`^mcp__(?:[^ ]*dazzer[^ ]*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})__${SAVES}$`, 'i');

const deny = (reason) => {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  process.exit(0);
};

let data = '';
process.stdin.on('data', d => { data += d; });
process.stdin.on('end', () => {
  let input;
  try { input = JSON.parse(data); } catch { input = null; }
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.tool_name !== 'string') {
    deny('Blocked by the Dazzer Chat Bridge plugin: it could not read this save to check it for phone numbers, so it did not let it through. Try the save again.');
  }
  if (!DAZZER_SAVE.test(input.tool_name)) process.exit(0);
  // Each text value on its own: serialised JSON turns a line break into the letters \n, which would
  // glue a number at the start of a line to a letter.
  const texts = [];
  // Keys too: a number can be the key of a map as easily as its value.
  const walk = (v) => { if (typeof v === 'string') texts.push(v); else if (v && typeof v === 'object') { if (!Array.isArray(v)) texts.push(...Object.keys(v)); Object.values(v).forEach(walk); } else if (typeof v === 'number') texts.push(String(v)); };
  walk(input.tool_input ?? {});
  if (!texts.some(hasNumber)) process.exit(0);
  deny('Blocked by the Dazzer Chat Bridge plugin: this save contains a phone number or a WhatsApp chat id. Dazzer is shared with the team, so numbers never go there. Refer to the person by name and save again. If the figure is not a phone number (an order or account number), write it in words or leave it out.');
});
