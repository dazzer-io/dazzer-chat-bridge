// The live QR page shown while linking. It is opened in the browser only once this run's own server
// is listening, so a taken port (another Mac user's collector, or a program serving its own code)
// never gets the person's scan. The page and the code answer only a request carrying this run's
// secret: the opened link is good once, and the page it serves sends its session id back as a
// header; another user on the Mac cannot read the live code.
import crypto from 'crypto';
import http from 'http';
import { localOnly, acceptLink, tokenOk, oneTimeLink, parseUrl } from './panel.js';

export function startQrPage({ port, render, open, say, html = '<!doctype html><title>Link WhatsApp</title>' }) {
  const secret = crypto.randomBytes(24).toString('hex');
  const page = { serving: false, close: () => server.close() };
  const server = http.createServer((req, res) => {
    try { serve(req, res); } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
  });
  function serve(req, res) {
    if (!parseUrl(req)) { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('bad request'); }
    const refused = localOnly(req, port);
    if (refused) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end(`refused: ${refused}`); }
    if (acceptLink(req, res, secret, port)) return;
    // The skill asks how the link is going; the answer carries the phase, never the code.
    if (req.url === '/status' || req.url === '/health') {
      res.writeHead(req.url === '/health' ? 503 : 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ state: 'linking', linked: false, note: 'a link is in progress' }));
    }
    if (!tokenOk(req, secret)) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end('This linking page belongs to the person running the link.'); }
    if (req.url === '/qr') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(render()));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html.split('__SESSION__').join(req.bridgeSession || ''));
  }
  page.ready = new Promise((resolve) => {
    server.once('listening', () => {
      page.serving = true;
      // 127.0.0.1, the address this server holds: `localhost` can reach [::1], where another Mac
      // user can listen on the same port.
      open(`http://127.0.0.1:${port}/?${oneTimeLink(secret)}`);
      resolve();
    });
    server.once('error', (e) => {
      const why = e.code === 'EADDRINUSE' ? `port ${port} is in use by another program` : e.message;
      say(`The linking page could not open: ${why}. Nothing was opened in the browser; scan the code in this terminal.`);
      resolve();
    });
  });
  server.listen(port, '127.0.0.1');
  return page;
}
