// Who may talk to the local control page. It listens on 127.0.0.1 only, but a
// web page open in the person's browser can still send requests to it, and a
// DNS-rebinding page can even read the answers. So every request must:
//   - name this machine as its Host (localhost, 127.0.0.1 or [::1], this port),
//     which a rebinding page cannot, since it names its own domain;
//   - come from no web page, or from this page itself (Origin), and never from
//     another site (Sec-Fetch-Site);
//   - and, to change anything (save the chosen chats, request history), carry
//     this run's token, which only this page and this Mac's own user can read.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'];

export function localOnly(req, port) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!LOCAL_NAMES.some((n) => host === `${n}:${port}`)) return 'foreign host';
  const origin = req.headers.origin;
  if (origin !== undefined && !LOCAL_NAMES.some((n) => origin.toLowerCase() === `http://${n}:${port}`)) return 'foreign origin';
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return 'cross-site request';
  return null;
}

// A fresh token for each run of the collector, kept in the data folder (only
// this user can read it) so a local script can make the same requests the page does.
export function makeToken(home) {
  const token = crypto.randomBytes(24).toString('hex');
  const file = path.join(home, 'panel-token');
  fs.writeFileSync(file, token + '\n', { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return token;
}

export function tokenOk(req, token) {
  const given = Buffer.from(String(req.headers['x-bridge-token'] || ''));
  const want = Buffer.from(token);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}
