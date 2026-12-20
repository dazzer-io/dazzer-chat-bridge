// Who may talk to the local control page. It listens on 127.0.0.1 only, but a
// web page open in the person's browser can still send requests to it, and a
// DNS-rebinding page can even read the answers. So every request must:
//   - name this machine as its Host (localhost, 127.0.0.1 or [::1], this port),
//     which a rebinding page cannot, since it names its own domain;
//   - come from no web page, or from this page itself (Origin), and never from
//     another site (Sec-Fetch-Site);
//   - and carry the owner's secret. The port is shared by every user of this Mac, so a request
//     without the secret gets neither the chat list nor any change. The secret is this run's token,
//     kept in the data folder (only this Mac user can read it). open-panel.js checks the port is
//     really this user's collector, then opens a one-time link signed with the secret. The server
//     answers it with the page itself, carrying a fresh session id that the page sends back as a
//     header. No cookie is set: a browser sends cookies for localhost to every port, so another
//     Mac user's program on any port could collect one. The page never carries the secret.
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
// A request's path and query, or null when it cannot be read (a request for `//` is one). Every
// handler parses through this, so a malformed request is refused, never a crash.
export function parseUrl(req) {
  try { return new URL(String(req.url || '/'), 'http://x'); } catch { return null; }
}

// Session ids handed out for each secret, in memory only and for 12 hours: a restart forgets
// them, and the owner opens the page again with open-panel.js.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();
const sessionsOf = (token) => { if (!sessions.has(token)) sessions.set(token, new Map()); return sessions.get(token); };

// True when the request carries the owner's secret as the header a script sends, or arrives
// through the owner's one-time link, or carries a live session id the page got from that link.
export function tokenOk(req, token, now = Date.now()) {
  if (same(req.headers['x-bridge-token'], token)) return true;
  if (req.bridgeSession) return true;
  const sid = String(req.headers['x-bridge-session'] || '');
  const until = /^[0-9a-f]{48}$/.test(sid) ? sessionsOf(token).get(sid) : undefined;
  if (until === undefined) return false;
  if (until < now) { sessionsOf(token).delete(sid); return false; }
  return true;
}

// The owner's link opens the page once. It carries a fresh code signed with the secret, never the
// secret itself, and is good for two minutes and one use, so the copy left in the browser's
// history opens nothing. Built by open-panel.js (and the linking page) from the secret on disk.
const LINK_TTL_MS = 2 * 60 * 1000;
const usedLinks = new Set();
export function oneTimeLink(token, now = Date.now()) {
  const code = `${now}.${crypto.randomBytes(12).toString('hex')}`;
  return `o=${code}.${crypto.createHmac('sha256', token).update(`open|${code}`).digest('hex')}`;
}
function linkOk(value, token, now = Date.now()) {
  const m = /^(\d+)\.([0-9a-f]{24})\.([0-9a-f]{64})$/.exec(String(value || ''));
  if (!m) return false;
  const code = `${m[1]}.${m[2]}`;
  if (now - Number(m[1]) > LINK_TTL_MS || Number(m[1]) > now + 5000 || usedLinks.has(code)) return false;
  if (!same(m[3], crypto.createHmac('sha256', token).update(`open|${code}`).digest('hex'))) return false;
  usedLinks.add(code);
  return true;
}

// The owner's link: GET /?o=<code>. A good link marks the request with a new session id
// (req.bridgeSession) and lets it through as GET /, so the caller serves the page with that id in
// it. Returns true when it answered (a refusal).
export function acceptLink(req, res, token, port, now = Date.now()) {
  const url = parseUrl(req);
  if (!url) { res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('bad request'); return true; }
  if (req.method !== 'GET' || url.pathname !== '/' || !(url.searchParams.has('o') || url.searchParams.has('t'))) return false;
  if (!linkOk(url.searchParams.get('o'), token, now)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('refused: this link is used, expired or wrong. Open the page again with open-panel.js.');
    return true;
  }
  const sid = crypto.randomBytes(24).toString('hex');
  sessionsOf(token).set(sid, now + SESSION_TTL_MS);
  req.bridgeSession = sid;
  req.url = '/';
  return false;
}

// Proof that this server holds the owner's secret, without sending it: HMAC of a fresh nonce.
// open-panel.js and link.sh check it before trusting whatever answers on the port.
export function prove(token, nonce) {
  return crypto.createHmac('sha256', token).update(String(nonce)).digest('hex');
}

export const NO_SECRET = 'This page belongs to the Mac user who runs this collector.\n'
  + 'Open it with: node <plugin>/bridge/open-panel.js\n';
