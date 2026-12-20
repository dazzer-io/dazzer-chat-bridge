// The live QR page shown while linking. It is opened in the browser only once this run's own server
// is listening, so a taken port (another Mac user's collector, or a program serving its own code)
// never gets the person's scan. The page and the code answer only a request carrying this run's
// secret, which the opened link hands to the browser as a cookie; another user on the Mac cannot
// read the live code.
import crypto from 'crypto';
import http from 'http';
import { localOnly, acceptLink, tokenOk } from './panel.js';

export function startQrPage({ port, render, open, say, html = '<!doctype html><title>Link WhatsApp</title>' }) {
  const secret = crypto.randomBytes(24).toString('hex');
  const page = { serving: false, close: () => server.close() };
  const server = http.createServer((req, res) => {
    const refused = localOnly(req, port);
    if (refused) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end(`refused: ${refused}`); }
    if (acceptLink(req, res, secret, port)) return;
    if (!tokenOk(req, secret, port)) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end('This linking page belongs to the person running the link.'); }
    if (req.url === '/qr') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(render()));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  });
  page.ready = new Promise((resolve) => {
    server.once('listening', () => {
      page.serving = true;
      open(`http://localhost:${port}/?t=${secret}`);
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
