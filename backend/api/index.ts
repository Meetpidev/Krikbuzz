import express from 'express';
import http from 'http';
import { createApiRouter } from '../routes.ts';
import { MemoryBus } from '../redisBus.ts';
import { BallSimulator } from '../simulator.ts';
import { KrikbuzzStore } from '../store.ts';
import { MatchWebSocketHub } from '../wsHub.ts';

const app = express();
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '512kb' }));

const store = new KrikbuzzStore({ persistPath: '/tmp/krikbuzz-db.json' });
const bus = new MemoryBus();
const wsHub = new MatchWebSocketHub(store, bus);
const simulator = new BallSimulator(store, wsHub, {
  intervalMs: 2800,
  enableAiCommentary: true,
});

app.use((req, _res, next) => {
  const url = new URL(req.url || '/', 'http://vercel.local');
  if (url.pathname === '/api/index') {
    const route = url.searchParams.get('route');
    if (route && route !== 'ws') {
      url.searchParams.delete('route');
      req.url = `/api/${route}${url.search}`;
    }
  }
  next();
});

app.use(
  '/api',
  createApiRouter({
    store,
    wsHub,
    simulator,
    pubsubMode: bus.mode,
  })
);

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

const server = http.createServer(app);
void wsHub.init(server);
simulator.startMatchLoop('demo');
simulator.startMatchLoop('rcb-csk-t20');

export default server;
