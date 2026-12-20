// Opens the chat picker in this Mac user's browser, and only on this user's own collector.
//   node open-panel.js           check, then open the page
//   node open-panel.js --check   check only: exit 0 when the collector on the port is this user's
//
// The port is shared by every user of the Mac, so whatever answers there is asked to prove it holds
// this user's secret (an HMAC of a fresh nonce) before the secret goes anywhere. Another user's
// collector, or a program squatting the port, cannot prove it and gets nothing.
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { execFile } from 'child_process';
import { HOME, PORT } from './wa-common.js';
import { prove, oneTimeLink } from './panel.js';

const check = process.argv.includes('--check');
let token = '';
try { token = fs.readFileSync(path.join(HOME, 'panel-token'), 'utf8').trim(); } catch {}
if (!token) { console.error('The collector has not started yet (no secret in the data folder). Link first, then run this again.'); process.exit(2); }

const nonce = crypto.randomBytes(16).toString('hex');
const answer = await new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port: Math.trunc(Math.min(Math.max(PORT, 1), 65535)), path: `/whoami?n=${nonce}`, headers: { Host: `127.0.0.1:${PORT}` }, setHost: false, timeout: 3000 }, (res) => {
    let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve(b.trim()));
  });
  req.on('error', () => resolve(null));
  req.on('timeout', () => { req.destroy(); resolve(null); });
});
if (answer === null) { console.error(`Nothing answers on port ${PORT}: the collector is not running.`); process.exit(1); }
const got = Buffer.from(answer), want = Buffer.from(prove(token, nonce));
const ok = got.length === want.length && crypto.timingSafeEqual(got, want);
if (!ok) {
  console.error(`Port ${PORT} is held by another program or another Mac user's collector, not yours. Nothing was opened.`);
  console.error('If another person on this Mac runs the bridge too, give yours its own port: set WA_PORT (for example 4600) and link again.');
  process.exit(3);
}
if (check) { console.log(`Port ${PORT} is your collector.`); process.exit(0); }
// 127.0.0.1, the address just checked: `localhost` can reach [::1], where another Mac user can
// listen on the same port.
execFile('open', [`http://127.0.0.1:${PORT}/?${oneTimeLink(token)}`], (e) => {
  if (e) { console.error(`Could not open the browser: ${e.message}`); process.exit(1); }
  console.log(`The chat picker is open in your browser (http://127.0.0.1:${PORT}).`);
});
