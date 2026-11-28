'use strict';

// Servidor da talk "Descomplicando o Bottlerocket".
// - GET  /            -> slides
// - GET  /votar       -> página de votação com todas as enquetes
// - GET  /votar/<id>  -> página de votação de uma enquete só (ex.: /votar/nos)
// - GET  /api/polls   -> estado de todas as enquetes (+ voto do navegador)
// - POST /api/vote    -> { poll, option }: registra/atualiza o voto (1 por navegador por enquete)
// - GET  /api/results -> resultado público (sem o voto do navegador)
// - GET  /api/stream  -> Server-Sent Events com o resultado ao vivo
// - POST /api/admin/{reset|open|close}?poll=<id> -> header x-admin-token
// Roda via docker compose (docker-compose.yml): os votos ficam no Redis do compose
// (chaves br:votes:<poll> e br:closed), em REDIS_URL.

const http = require('node:http');
const fs = require('node:fs');
const { createClient } = require('redis');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379';
const PUBLIC_DIR = path.join(__dirname, 'public');

const { POLLS, POLL_BY_ID, snapshot: buildSnapshot } = require('./lib/polls');

// ---------- estado + persistência ----------
// state.polls[id] = { open, votes: { voterId: optionId } }
// O estado fica em memória; o Redis é a cópia persistente.
const state = { polls: Object.fromEntries(POLLS.map((p) => [p.id, { open: true, votes: {} }])) };

const votesKey = (id) => `br:votes:${id}`;
const CLOSED = 'br:closed';
const redis = createClient({ url: REDIS_URL });
redis.on('error', (err) => console.error('Redis:', err.message));

async function loadState() {
  await redis.connect();
  const closed = new Set(await redis.sMembers(CLOSED));
  for (const p of POLLS) state.polls[p.id] = { open: !closed.has(p.id), votes: { ...(await redis.hGetAll(votesKey(p.id))) } };
  return `Redis (${REDIS_URL.replace(/\/\/[^@]*@/, '//***@')})`;
}

// Grava só o que mudou.
async function persist(op, pollId, voter, option) {
  if (op === 'vote') await redis.hSet(votesKey(pollId), voter, option);
  else if (op === 'reset') await redis.del(votesKey(pollId));
  else if (op === 'open') await redis.sRem(CLOSED, pollId);
  else if (op === 'close') await redis.sAdd(CLOSED, pollId);
}

function snapshot(poll, voterId) {
  const ps = state.polls[poll.id];
  return buildSnapshot(poll, ps.open, Object.values(ps.votes), voterId === undefined ? undefined : ps.votes[voterId]);
}

const allSnapshots = (voterId) => ({ polls: POLLS.map((p) => snapshot(p, voterId)) });

// ---------- SSE ----------
const clients = new Set();
let broadcastPending = false;
function broadcast() {
  // agrupa rajadas de votos: no máximo ~4 envios por segundo
  if (broadcastPending) return;
  broadcastPending = true;
  setTimeout(() => {
    broadcastPending = false;
    const payload = `data: ${JSON.stringify(allSnapshots())}\n\n`;
    for (const res of clients) res.write(payload);
  }, 250);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000).unref();

// ---------- helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function voterId(req, res) {
  let id = parseCookies(req).vid;
  if (!id || !/^[a-f0-9]{32}$/.test(id)) {
    id = crypto.randomBytes(16).toString('hex');
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `vid=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
  }
  return id;
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { raw += c; if (raw.length > 2048) { reject(new Error('payload grande demais')); req.destroy(); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('JSON inválido')); } });
    req.on('error', reject);
  });
}

function isAdmin(req) {
  if (!ADMIN_TOKEN) return false;
  const got = Buffer.from(String(req.headers['x-admin-token'] || ''));
  const want = Buffer.from(ADMIN_TOKEN);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function serveFile(res, file) {
  const resolved = path.resolve(PUBLIC_DIR, '.' + file);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return json(res, 403, { error: 'proibido' });
  fs.stat(resolved, (err, st) => {
    if (err || !st.isFile()) return json(res, 404, { error: 'não encontrado' });
    const ext = path.extname(resolved);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ['.html', '.css', '.js'].includes(ext) ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

// ---------- rotas ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  try {
    if (req.method === 'GET' && p === '/api/config') {
      return json(res, 200, { voteUrl: PUBLIC_URL ? `${PUBLIC_URL}/votar` : null, adminEnabled: Boolean(ADMIN_TOKEN), live: 'sse' });
    }

    if (req.method === 'GET' && p === '/api/polls') {
      return json(res, 200, allSnapshots(voterId(req, res)));
    }

    if (req.method === 'GET' && p === '/api/results') {
      return json(res, 200, allSnapshots());
    }

    if (req.method === 'GET' && p === '/api/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 2000\ndata: ${JSON.stringify(allSnapshots())}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (req.method === 'POST' && p === '/api/vote') {
      const id = voterId(req, res);
      const { poll: pollId, option } = await readJson(req);
      const poll = POLL_BY_ID.get(pollId);
      if (!poll) return json(res, 400, { error: 'Enquete inválida.' });
      const ps = state.polls[poll.id];
      if (!ps.open) return json(res, 409, { error: 'A votação está fechada.' });
      if (!poll.options.some((o) => o.id === option)) return json(res, 400, { error: 'Opção inválida.' });
      await persist('vote', poll.id, id, option);
      ps.votes[id] = option;
      broadcast();
      return json(res, 200, snapshot(poll, id));
    }

    if (req.method === 'POST' && p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return json(res, 401, { error: 'Token de admin inválido ou ADMIN_TOKEN não configurado.' });
      const poll = POLL_BY_ID.get(url.searchParams.get('poll'));
      if (!poll) return json(res, 400, { error: 'Informe ?poll=<id> válido.' });
      const ps = state.polls[poll.id];
      const action = p.slice('/api/admin/'.length);
      if (!['reset', 'open', 'close'].includes(action)) return json(res, 404, { error: 'Ação desconhecida.' });
      await persist(action, poll.id);
      if (action === 'reset') ps.votes = {};
      else ps.open = action === 'open';
      broadcast();
      return json(res, 200, snapshot(poll));
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (p === '/' || p === '/index.html') return serveFile(res, '/index.html');
      if (p === '/votar' || p === '/votar/') return serveFile(res, '/votar.html');
      // /votar/<id>: página só com aquela enquete
      const m = p.match(/^\/votar\/([a-z0-9-]+)\/?$/);
      if (m) return POLL_BY_ID.has(m[1]) ? serveFile(res, '/votar.html') : json(res, 404, { error: 'Enquete não encontrada.' });
      return serveFile(res, p);
    }

    json(res, 405, { error: 'método não permitido' });
  } catch (err) {
    json(res, 400, { error: err.message });
  }
});

loadState().then((store) => server.listen(PORT, () => {
  console.log(`Votos:   ${store}`);
  console.log(`Slides:  http://localhost:${PORT}/`);
  console.log(`Votação: ${PUBLIC_URL ? PUBLIC_URL : `http://localhost:${PORT}`}/votar`);
  if (!ADMIN_TOKEN) console.log('ADMIN_TOKEN não definido: reset/abrir/fechar votação desativados.');
}), (err) => {
  console.error(`Não foi possível carregar os votos: ${err.message}`);
  process.exit(1);
});
