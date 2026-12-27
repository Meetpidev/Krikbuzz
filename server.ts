import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createPubSubBus } from './backend/redisBus.ts';
import { createApiRouter } from './backend/routes.ts';
import { BallSimulator } from './backend/simulator.ts';
import { KrikbuzzStore } from './backend/store.ts';
import { MatchWebSocketHub } from './backend/wsHub.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);

  // The browser client may be hosted on a different origin from this API.
  // Requests use bearer tokens rather than cookies, so wildcard access is safe here.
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

  const store = new KrikbuzzStore();
  const bus = await createPubSubBus(process.env.REDIS_URL);
  const wsHub = new MatchWebSocketHub(store, bus);
  const simulator = new BallSimulator(store, wsHub, {
    intervalMs: 2800,
    enableAiCommentary: true,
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

  // Return clean JSON 404 for unknown API paths
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const server = http.createServer(app);
  await wsHub.init(server);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[krikbuzz] Server listening on http://localhost:${PORT} (pubsub: ${bus.mode})`);
    // Start always-live demo match simulator automatically (< 3s interval)
    simulator.startMatchLoop('demo');
    simulator.startMatchLoop('rcb-csk-t20');
  });

  const shutdown = async () => {
    simulator.stopAll();
    store.flushSync();
    await wsHub.close();
    await bus.close();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[krikbuzz] Fatal startup error:', err);
  process.exit(1);
});
