// Records a yes the person gave at the start of a guided setup, before the bridge was installed.
// It needs none of the bridge's libraries, so it runs straight after the plugin is added; the first
// run in SKILL.md then finds the yes on record and does not ask again. link.sh checks the same file.
//
//   node early-yes.js           prints what the person must have been told; records nothing
//   node early-yes.js record    only after they were told it and said yes to linking their number
//
// `setup.js accept-risk` records the yes to the whole warning, which SKILL.md shows otherwise.
import fs from 'fs';
import os from 'os';
import path from 'path';

const NOTICE = 'It links like WhatsApp Web but is not an official WhatsApp connection, so WhatsApp could restrict the number. The AI reads only the chats the person picks, with phone numbers removed, and never sends a message.';
const HOME = process.env.WA_HOME || path.join(os.homedir(), '.dazzer', 'whatsapp');
const file = path.join(HOME, 'consent.json');

if (process.argv[2] !== 'record') {
  console.error(`Nothing recorded. The person must first be told this, and say yes to linking their number:\n\n  ${NOTICE}\n\nThen run: node early-yes.js record`);
  process.exit(2);
}
if (fs.existsSync(file) && fs.statSync(file).size) {
  console.log(JSON.stringify({ recorded: file, already: true }));
} else {
  fs.mkdirSync(HOME, { recursive: true });
  fs.chmodSync(HOME, 0o700);
  fs.writeFileSync(file, JSON.stringify({ acceptedAt: new Date().toISOString(), notice: NOTICE }, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ recorded: file }));
}
