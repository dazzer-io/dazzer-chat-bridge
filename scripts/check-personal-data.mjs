// Fails if any tracked file holds a phone number, a WhatsApp chat id, or one of
// the files that only ever belong in a person's own data folder. Run by the git
// hooks in .githooks and by CI. Test fixtures assemble their fake numbers at run
// time, so nothing needs an exception here.
import { execFileSync } from 'child_process';
import fs from 'fs';
import { hasNumber } from '../plugins/dazzer-chat-bridge/bridge/redact.js';

const PERSONAL = /(^|\/)(whitelist\.json|msgs\.jsonl|chats-cache\.json|creds\.json|owner\.json|pending-approval\.jsonl|watermark\.json|status\.json|holidays-il\.json|consent\.json|panel-token|config\.json)$|(^|\/)auth(\.[^/]*)?\//;
const SKIP = /(^|\/)(node_modules\/|package-lock\.json$)/;
const staged = process.argv.includes('--staged');
const files = execFileSync('git', staged ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR'] : ['ls-files'])
  .toString().split('\n').filter(Boolean).filter(f => !SKIP.test(f));
const problems = [];
for (const f of files) {
  if (PERSONAL.test(f)) { problems.push(`${f}: personal data file, belongs only in ~/.dazzer/whatsapp`); continue; }
  let text = '';
  try { text = staged ? execFileSync('git', ['show', `:${f}`]).toString() : fs.readFileSync(f, 'utf8'); } catch { continue; }
  text.split('\n').forEach((line, i) => { if (hasNumber(line)) problems.push(`${f}:${i + 1}: phone number or chat id`); });
}
if (problems.length) {
  console.error('BLOCKED: personal data in the repo\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`ok: ${files.length} file(s) hold no numbers or personal data`);
