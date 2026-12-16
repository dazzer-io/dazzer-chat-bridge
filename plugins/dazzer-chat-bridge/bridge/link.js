// Links (or re-links) the read-only WhatsApp bridge to the person's own number.
//
// Default: link by SCANNING A QR shown live on this Mac (a local page that
// refreshes itself, plus a terminal copy). QR is the default because it is the
// more reliable path. The pairing code has two traps this linker avoids: asking
// for a new code on every QR refresh kills the code on screen before it can be
// typed, and requestPairingCode sets creds.me before pairing, so a drop would
// reconnect as a login for a device that does not exist, which WhatsApp answers
// with 401 "logged out" (Baileys picks login vs registration by creds.me).
//
// Linked means pair-success happened: creds.me AND creds.account are set and
// the socket reaches 'open'. `creds.registered` is NOT the signal: the library
// sets it only on the code path (messages-recv.js:940) and never reads it.
//
// Fallback: `node link.js --code <number>` uses a pairing code, requested ONCE per
// socket; on a drop before linking it clears the half-state and prints a fresh
// code. Expects a CLEAN auth dir (link.sh backs up and clears it first).
// One client at a time: never alongside the collector (440 conflict). Never sends.
import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } from '@whiskeysockets/baileys';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import pino from 'pino';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import { HOME, AUTH_DIR, PORT, log, writeStatus, claimOwner } from './wa-common.js';
import { localOnly } from './panel.js';
import { numberHidingSink } from './redact.js';

const USE_CODE = process.argv.includes('--code');
// Code mode only: the number this device links to, international format, digits only.
const NUMBER = String(process.argv[process.argv.indexOf('--code') + 1] || process.env.WA_LINK_NUMBER || '').replace(/\D/g, '');
if (USE_CODE && !NUMBER) { console.error('Pairing-code mode needs the phone number: link.sh --code <your number, country code first, digits only>'); process.exit(2); }
const TEST = !!process.env.WA_LINK_TEST;              // dry run: scratch auth, no status write, no browser
const AUTH = AUTH_DIR;
const DEADLINE_MS = Number(process.env.WA_LINK_DEADLINE_MS) || 6 * 60 * 1000;
const MAX_PRELINK_RECONNECTS = 12;

// Baileys' own log for this run only (minutes, rewritten each run). The
// collector silences it; a failed link needs it to be diagnosed.
const debugPath = path.join(HOME, TEST ? 'link-test-debug.log' : 'link-debug.log');
fs.writeFileSync(debugPath, '');
const debugLog = pino({ level: 'info', timestamp: pino.stdTimeFunctions.isoTime }, numberHidingSink((line) => fs.appendFileSync(debugPath, line)));

const { state, saveCreds } = await useMultiFileAuthState(AUTH);
const { version } = await fetchLatestBaileysVersion();

const linked = () => !!(state.creds?.me?.id && state.creds?.account);
const note = (s) => log((TEST ? '[link-test] ' : '') + s);
const status = (patch) => { if (!TEST) writeStatus(patch); };

let done = false;
let phase = 'starting';          // starting | waiting | finishing | linked | failed
let sockets = 0;
let prelinkReconnects = 0;
let qrCount = 0;
let currentQR = null;
let qrImg = null;
let lastCode = null;
let pageOpened = false;

async function finishOk() {
  if (done) return; done = true;
  phase = 'linked';
  try { await saveCreds(); } catch {}
  const me = state.creds.me.id;
  note('LINKED (linked number hidden)');
  if (!TEST) {
    const moved = claimOwner(me);
    if (moved) console.log(`\nThis Mac had another number's chats. They were moved aside to ${moved} and will not be read.\n`);
  }
  status({ state: 'stopped', linked: true, registered: undefined, me, note: 'linked; start the collector' });
  console.log('\n✅ Linked\n');
  setTimeout(() => process.exit(0), 2000);   // let the page show "Linked"
}
function finishFail(reason) {
  if (done) return; done = true;
  phase = 'failed';
  note(`LINK FAILED: ${reason}`);
  console.log(`\n❌ Link failed: ${reason}\nRun the link again.\n`);
  setTimeout(() => process.exit(1), 2000);
}
setTimeout(() => {
  // A scan already accepted gets one extra minute to finish the handshake.
  if (state.creds?.account) setTimeout(() => finishFail('scan accepted but the link never finished'), 60000);
  else finishFail(USE_CODE ? 'timed out waiting for the code' : 'timed out waiting for the scan');
}, DEADLINE_MS);

// ---- live QR page (QR mode) ----
const PAGE = `<!doctype html><meta charset="utf-8"><title>Link WhatsApp</title>
<style>body{font:16px -apple-system,system-ui,sans-serif;background:#f6f5f2;color:#1d1d1f;display:grid;place-items:center;min-height:100vh;margin:0}
.c{background:#fff;border-radius:16px;padding:28px 36px;box-shadow:0 2px 20px #0001;max-width:420px;text-align:center}
img{width:300px;height:300px}ol{text-align:left;line-height:1.7;padding-left:20px}#s{font-weight:600;margin-top:10px}</style>
<div class="c"><h2>Link WhatsApp to Dazzer</h2>
<ol><li>On your phone: WhatsApp, Settings, Linked Devices</li><li>Tap <b>Link a Device</b></li><li>Scan the code below</li></ol>
<img id="q" alt="" style="visibility:hidden"><div id="s">Waiting for WhatsApp...</div></div>
<script>async function t(){const q=document.getElementById('q'),s=document.getElementById('s');
try{const j=await (await fetch('/qr',{cache:'no-store'})).json();
if(j.img){if(q.src!==j.img)q.src=j.img;q.style.visibility='visible'}else q.style.visibility='hidden';s.textContent=j.message}
catch(e){q.style.visibility='hidden';s.textContent='The linker has stopped. Check the Terminal window.'}}
setInterval(t,1500);t()</script>`;

function pageMessage() {
  if (phase === 'linked') return 'Linked. You can close this page.';
  if (phase === 'failed') return 'The link did not complete. Run the link again.';
  if (phase === 'finishing') return 'Scanned. Finishing the link, keep this page open...';
  if (phase === 'waiting' && qrImg) return 'Scan with your phone. The code refreshes by itself.';
  return 'Waiting for WhatsApp...';
}
if (!USE_CODE) {
  const server = http.createServer((req, res) => {
    // The QR links a device to whoever scans it: only this Mac's own page may read it.
    const refused = localOnly(req, PORT);
    if (refused) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end(`refused: ${refused}`); }
    if (req.url === '/qr') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ img: phase === 'waiting' ? qrImg : null, phase, message: pageMessage() }));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PAGE);
  });
  server.on('error', (e) => note(`QR page unavailable (${e.message}); use the terminal QR`));
  server.listen(PORT, '127.0.0.1');
}

async function showQR(qr) {
  if (qr === currentQR) return;
  currentQR = qr;
  qrCount++;
  try { qrImg = await QRCode.toDataURL(qr, { width: 300, margin: 2 }); } catch (e) { note(`QR render error: ${e.message}`); }
  if (phase !== 'finishing') phase = 'waiting';
  note(`QR #${qrCount} ready (socket #${sockets})`);
  if (TEST) return;
  console.clear();
  console.log(`\nScan in WhatsApp: Settings, Linked Devices, Link a Device.`);
  console.log(`A page with the same live code is open at http://localhost:${PORT}\n`);
  qrcodeTerminal.generate(qr, { small: true });
  if (!pageOpened) { pageOpened = true; execFile('open', [`http://localhost:${PORT}`], () => {}); }
}

async function showCode(sock) {
  try {
    const code = await sock.requestPairingCode(NUMBER);
    const replaced = lastCode !== null;
    lastCode = code;
    phase = 'waiting';
    console.log('\n' + '='.repeat(52));
    console.log(replaced
      ? '  NEW CODE. The previous code no longer works:'
      : '  On your phone: WhatsApp, Settings, Linked Devices,\n  Link a Device, "Link with phone number instead":');
    console.log('\n        ' + String(code).replace(/(.{4})(.{4})/, '$1-$2') + '\n');
    console.log('='.repeat(52) + '\n');
    note(`PAIRCODE issued (${code}) socket #${sockets}`);
  } catch (e) { note(`requestPairingCode error: ${e.message}`); }
}

function start() {
  sockets++;
  const sock = makeWASocket({
    version, auth: state, logger: debugLog,
    markOnlineOnConnect: false, syncFullHistory: false,
    // Code mode only: stretch the socket's QR-ref pool (6 refs) from ~160s to
    // ~6 min so one code stays valid longer. Refs are unused when a code links.
    ...(USE_CODE ? { qrTimeout: 60000 } : {}),
  });
  let askedCode = false;
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if (done) return;
    if (u.isNewLogin) {
      phase = 'finishing';
      note('pair-success: phone accepted the link, finishing the handshake');
    }
    if (u.qr && !state.creds?.account) {
      if (!USE_CODE) await showQR(u.qr);
      else if (!askedCode) { askedCode = true; await showCode(sock); }
    }
    if (u.connection === 'open') {
      if (linked()) return finishOk();
      note('socket open but not linked yet');
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (state.creds?.account) {
        // The normal post-pair 515 "restart required": reconnect to log in.
        note(`close ${code} after pair-success, reconnecting to finish`);
        return void setTimeout(start, 500);
      }
      if (code === DisconnectReason.loggedOut && !USE_CODE) return finishFail('logged out by server before linking');
      if (prelinkReconnects++ >= MAX_PRELINK_RECONNECTS) return finishFail(`gave up after ${prelinkReconnects} reconnects (last close ${code})`);
      if (state.creds?.me) {
        // Only the code path gets here: requestPairingCode set creds.me before
        // any pairing. Reconnecting with it set logs in as a device that does
        // not exist (401). Clear it so the next socket registers fresh.
        delete state.creds.me;
        delete state.creds.pairingCode;
        await saveCreds();
      }
      note(`close ${code} before linking, reconnecting #${prelinkReconnects}`);
      setTimeout(start, 1500);
    }
  });
}

status({ state: 'linking', linked: false, registered: undefined, note: USE_CODE ? 'relink in progress (code)' : 'relink in progress (QR)' });
note(`link.js start mode:${USE_CODE ? 'code' : 'qr'} budget:${DEADLINE_MS / 1000}s`);
console.log(`\nLinking WhatsApp (${USE_CODE ? 'pairing code' : 'QR scan'}). One client only: the collector must be stopped.\n`);
start();
