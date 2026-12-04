import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { loadQuizzes } from './quiz.js';
import { createRegistry } from './rooms.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
// The QR endpoint only encodes the join URL form.
const JOIN_URL = /^https?:\/\/[A-Za-z0-9.:\-[\]]{1,100}\/play\.html\?code=[A-Z2-9]{4}$/;

export function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

export function startServer({ port = 0, quizzes, quizDir = join(ROOT, 'quizzes'), host, onFinished } = {}) {
  const list = quizzes ?? loadQuizzes(quizDir);
  const registry = createRegistry({ quizzes: list, onFinished });

  const send = (res, status, type, body) => {
    res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff' });
    res.end(body);
  };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');
      if (url.pathname === '/api/quizzes') {
        const body = list.map((q) => ({ id: q.id, title: q.title, questions: q.questions.length }));
        return send(res, 200, 'application/json', JSON.stringify(body));
      }
      if (url.pathname === '/api/info') {
        return send(res, 200, 'application/json', JSON.stringify({ lan: lanAddresses() }));
      }
      if (url.pathname === '/api/qr') {
        const text = url.searchParams.get('text') ?? '';
        if (!JOIN_URL.test(text)) return send(res, 400, 'text/plain', 'Bad request');
        return send(res, 200, 'image/svg+xml', await QRCode.toString(text, { type: 'svg', margin: 1 }));
      }
      let path = url.pathname === '/' ? '/host.html' : decodeURIComponent(url.pathname);
      const file = normalize(join(PUBLIC_DIR, path));
      if (!file.startsWith(PUBLIC_DIR + sep) || !TYPES[extname(file)]) {
        return send(res, 404, 'text/plain', 'Not found');
      }
      send(res, 200, TYPES[extname(file)], await readFile(file));
    } catch {
      if (!res.headersSent) send(res, 404, 'text/plain', 'Not found');
      else res.end();
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    const client = {
      role: null,
      room: null,
      playerId: null,
      send: (obj) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
      },
      close: () => ws.close(),
    };
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      try {
        registry.handle(client, data.toString());
      } catch (err) {
        console.error('message error:', err);
      }
    });
    ws.on('close', () => {
      try {
        registry.disconnect(client);
      } catch (err) {
        console.error('disconnect error:', err);
      }
    });
    ws.on('error', () => {});
  });

  // Heartbeat: drop sockets that stop answering pings, and sweep idle rooms.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 20000);
  const sweeper = setInterval(() => registry.sweep(), 60000);
  heartbeat.unref();
  sweeper.unref();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      resolve({
        port: server.address().port,
        registry,
        close: () =>
          new Promise((done) => {
            clearInterval(heartbeat);
            clearInterval(sweeper);
            registry.closeAll();
            for (const ws of wss.clients) ws.terminate();
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT) || 3000;
  const { port: actual } = await startServer({ port });
  console.log(`Host a game:  http://localhost:${actual}/`);
  for (const ip of lanAddresses()) console.log(`Phones join:  http://${ip}:${actual}/play.html`);
}
