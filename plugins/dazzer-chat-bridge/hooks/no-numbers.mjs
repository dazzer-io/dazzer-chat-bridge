// Blocks any save to Dazzer that carries a phone number or a WhatsApp chat id.
// Dazzer is shared with the rest of the team, so a number saved there passes to
// every other account. People are saved by name; the number stays on this Mac.
import { hasNumber } from '../bridge/redact.js';

const SAVE_TOOLS = /__(remember|remember_many|track|hand_over|contribute|checkpoint)$/;
let data = '';
process.stdin.on('data', d => data += d);
process.stdin.on('end', () => {
  let input;
  try { input = JSON.parse(data); } catch { process.exit(0); }
  const tool = String(input.tool_name || '');
  if (!SAVE_TOOLS.test(tool)) process.exit(0);
  if (!hasNumber(JSON.stringify(input.tool_input || {}))) process.exit(0);
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: 'Blocked by the Dazzer Chat Bridge plugin: this save contains a phone number or a WhatsApp chat id. Dazzer is shared with the team, so numbers never go there. Refer to the person by name and save again.',
  } }));
  process.exit(0);
});
