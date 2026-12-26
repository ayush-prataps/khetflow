import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { sameSiteOnly } from './access.ts';
import { errorHandler } from './errors.ts';
import { api } from './routes/index.ts';

const screens = path.resolve('dist');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    // No "upgrade-insecure-requests" here: it leaves a blank page on phones over plain http.
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use('/api', sameSiteOnly, express.json({ limit: '200kb' }), api);
  if (existsSync(screens)) {
    app.use(express.static(screens));
    app.get('/{*page}', (_req, res) => res.sendFile(path.join(screens, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
