import { config as loadEnv } from 'dotenv';
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { handleDailyRequest, handleRemindersRequest } from './server/reminders.ts';
import { handleVoiceRequest } from './server/voice.ts';

// Runs the app on this computer (npm run dev), or on any host that keeps a Node server running
// (npm run build, then npm start). Vercel and Netlify don't use this file.

const root = path.dirname(fileURLToPath(import.meta.url));
// .env.local wins over .env, the same order Vite uses for the browser settings.
loadEnv({ path: [path.join(root, '.env.local'), path.join(root, '.env')], quiet: true });

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
// On your own computer, nobody else on the network can open the app or read its code. A host has to let
// visitors in. Set HOST to change either.
const HOST = process.env.HOST || (isProduction ? '0.0.0.0' : '127.0.0.1');

/** Lets Express serve a function written for Vercel and Netlify. */
const serve =
  (handle: (request: Request) => Promise<Response>) =>
  async (req: ExpressRequest, res: ExpressResponse) => {
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const answer = await handle(
      new Request(`http://localhost${req.originalUrl}`, {
        method: req.method,
        headers: { authorization: req.get('authorization') ?? '', 'content-length': req.get('content-length') ?? '' },
        ...(hasBody && { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' }),
      }),
    );
    // An upload refused before it was read leaves the connection unusable for the next request.
    if (!req.readableEnded) res.set('Connection', 'close');
    res.status(answer.status).set(Object.fromEntries(answer.headers)).send(await answer.text());
  };

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  const server = createServer(app);

  app.all('/api/voice/parse', serve(handleVoiceRequest));
  app.all('/api/reminders', serve(handleRemindersRequest));
  // Nothing starts these by itself here. A host that runs this file needs its own daily jobs for them.
  app.all('/api/reminders/daily', serve((request) => handleDailyRequest(request, 'morning')));
  app.all('/api/reminders/evening', serve((request) => handleDailyRequest(request, 'evening')));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Shares the app's own port, because one of its own would be open to the whole network.
        hmr: process.env.DISABLE_HMR !== 'true' && { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(root, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: ExpressRequest, res: ExpressResponse) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`Colombo Ledger listening on http://localhost:${PORT}`);
  });
}

void createApp();
