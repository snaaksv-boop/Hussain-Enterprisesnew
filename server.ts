import dotenv from 'dotenv';
dotenv.config();

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { initSchema } from './server/db.ts';
import { seedIfEmpty } from './server/seed.ts';
import authRouter from './server/routes/auth.ts';
import coreRouter from './server/routes/core.ts';
import quotationsRouter from './server/routes/quotations.ts';
import tradeRouter from './server/routes/trade.ts';
import { partiesRouter } from './server/routes/parties.ts';
import { financeRouter } from './server/routes/finance.ts';
import { operationsRouter } from './server/routes/operations.ts';
import { adminRouter } from './server/routes/admin.ts';
import { markSyncMutation, syncRouter } from './server/routes/sync.ts';

initSchema();
seedIfEmpty();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));

// Security headers (no X-Frame-Options so AI Studio preview iframe works seamlessly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Optional allowlisted CORS support when frontend is hosted on a separate origin (e.g. Netlify)
const allowedOrigins = new Set(
  String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean),
);

app.use('/api', (req, res, next) => {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// CSRF protection for mutating API requests + lightweight cloud sync version tracking
app.use('/api', (req, res, next) => {
  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (isMutating) {
    const xrw = req.headers['x-requested-with'];
    if (xrw !== 'XMLHttpRequest') {
      res.status(403).json({ error: 'Missing required X-Requested-With header.' });
      return;
    }
    const p = req.path || '';
    if (!p.startsWith('/auth/') && !p.startsWith('/sync/')) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          markSyncMutation();
        }
      });
    }
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'Hussain Enterprise ERP', ts: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api', coreRouter);
app.use('/api', quotationsRouter);
app.use('/api', tradeRouter);
app.use('/api', partiesRouter);
app.use('/api', financeRouter);
app.use('/api', operationsRouter);
app.use('/api', adminRouter);
app.use('/api', syncRouter);

// API 404 handler
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[ERP Server Error]', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

async function start() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hussain Enterprise ERP server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start ERP server:', err);
  process.exit(1);
});
