// Who may talk to the local control page. It listens on 127.0.0.1 only, but a
// web page open in the person's browser can still send requests to it, and a
// DNS-rebinding page can even read the answers. So every request must:
//   - name this machine as its Host (localhost, 127.0.0.1 or [::1], this port),
//     which a rebinding page cannot, since it names its own domain;
//   - come from no web page, or from this page itself (Origin), and never from
//     another site (Sec-Fetch-Site);
//   - and carry the owner's secret. The port is shared by every user of this Mac, so a request
//     without the secret gets neither the chat list nor any change. The secret is this run's token,
//     kept in the data folder (only this Mac user can read it). The owner's browser gets it once,
//     from a link that open-panel.js builds after checking the port is really this user's
//     collector; the server answers that link with a fresh random session id, held as a cookie no
//     script can read, so the secret itself is never stored in the browser. The page never
//     contains either.
//     A local script sends it as the X-Bridge-Token header.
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

const same = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const cookieName = (port) => `wa_panel_${port}`;
function cookieValue(req, port) {
  const want = cookieName(port) + '=';
  for (const part of String(req.headers.cookie || '').split(';')) {
    const p = part.trim();
    if (p.startsWith(want)) return p.slice(want.length);
  }
  return '';
}

// Session ids handed out for each secret, in memory only: a restart forgets them, and the owner
// opens the page again with a new link.
const sessions = new Map();
const sessionsOf = (token) => { if (!sessions.has(token)) sessions.set(token, new Set()); return sessions.get(token); };

// True when the request carries the owner's secret as the header a script sends, or a session id
// the owner's browser got from the owner's link.
export function tokenOk(req, token, port) {
  if (same(req.headers['x-bridge-token'], token)) return true;
  if (port === undefined) return false;
  const sid = cookieValue(req, port);
  return /^[0-9a-f]{48}$/.test(sid) && sessionsOf(token).has(sid);
}

// The owner's link: GET /?t=<secret>. Answers with the cookie and a redirect to the plain page, so
// the secret leaves the address bar. Returns true when it answered.
export function acceptLink(req, res, token, port) {
  const url = new URL(req.url, 'http://x');
  if (req.method !== 'GET' || url.pathname !== '/' || !url.searchParams.has('t')) return false;
  if (!same(url.searchParams.get('t'), token)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('refused: wrong secret');
    return true;
  }
  const sid = crypto.randomBytes(24).toString('hex');
  sessionsOf(token).add(sid);
  res.writeHead(303, { Location: '/', 'Set-Cookie': `${cookieName(port)}=${sid}; HttpOnly; SameSite=Strict; Path=/`, 'Cache-Control': 'no-store' });
  res.end();
  return true;
}

// Proof that this server holds the owner's secret, without sending it: HMAC of a fresh nonce.
// open-panel.js and link.sh check it before trusting whatever answers on the port.
export function prove(token, nonce) {
  return crypto.createHmac('sha256', token).update(String(nonce)).digest('hex');
}

export const NO_SECRET = 'This page belongs to the Mac user who runs this collector.\n'
  + 'Open it with: node <plugin>/bridge/open-panel.js\n';
