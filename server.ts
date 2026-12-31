import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { app } from './server/index.js';

// --- Lightweight Health Check (used by Natify & uptime probes) ---
app.get('/api/health', (_req, res) => {
  res.status(200).json({
    ok: true,
    status: 'ok',
    app: 'EdgeVisionPerformanceProfiler',
    timestamp: new Date().toISOString(),
  });
});

async function start() {
  const port = Number(
    process.env.EDGEVISIONPERFORMANCEPROFILER_PORT || process.env.PORT || 3000
  );
  const host = process.env.HOST || '0.0.0.0';
  const distDir = path.resolve(import.meta.dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' &&
    fs.existsSync(path.join(distDir, 'index.html'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, host, () => {
    console.log(`Edge Vision — Performance Profiler running on http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Edge Vision server:', err);
  process.exit(1);
});
