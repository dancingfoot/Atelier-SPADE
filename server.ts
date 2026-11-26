import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  ArtworkRecord,
  ClientWsEvent,
  InstallationConfig,
  InstallationStatePayload,
  ServerWsEvent,
} from './src/lib/types.ts';
import { SPADE_SERVER_PY } from './src/lib/spadeServerTemplate.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

const state: {
  currentFrame: ArtworkRecord | null;
  gallery: ArtworkRecord[];
  config: InstallationConfig;
} = {
  currentFrame: null,
  gallery: [],
  config: {
    spadeEndpoint: 'http://localhost:8000',
    frameStyle: 'oak',
    showPlacard: true,
    aspectRatio: '16:9',
    autoCycleWall: false,
  },
};

function sanitizeText(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

function broadcast(wss: WebSocketServer, event: ServerWsEvent) {
  const raw = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(raw);
    }
  }
}

function getStatePayload(wss: WebSocketServer): InstallationStatePayload {
  return {
    currentFrame: state.currentFrame,
    gallery: state.gallery,
    config: state.config,
    connectedClients: wss.clients.size,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket) => {
    const initEvent: ServerWsEvent = {
      type: 'init',
      payload: getStatePayload(wss),
    };
    socket.send(JSON.stringify(initEvent));
    broadcast(wss, {
      type: 'presence:updated',
      payload: { connectedClients: wss.clients.size },
    });

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as ClientWsEvent;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'artwork:publish') {
          const item = msg.payload;
          if (!item || typeof item.id !== 'string' || typeof item.imageDataUrl !== 'string') {
            return;
          }
          // Idempotent check
          if (state.gallery.some((existing) => existing.id === item.id)) {
            return;
          }
          const cleanArtwork: ArtworkRecord = {
            id: item.id.slice(0, 64),
            title: sanitizeText(item.title, 80, 'Untitled Study'),
            artist: sanitizeText(item.artist, 48, 'Gallery Visitor'),
            createdAt: sanitizeText(item.createdAt, 40, new Date().toISOString()),
            width: Number(item.width) || 512,
            height: Number(item.height) || 288,
            imageDataUrl: item.imageDataUrl,
            labelPreviewUrl: typeof item.labelPreviewUrl === 'string' ? item.labelPreviewUrl : '',
            engine: item.engine === 'spade-gpu' ? 'spade-gpu' : 'browser-synthesizer',
            inferenceMs: Math.max(0, Number(item.inferenceMs) || 0),
          };
          state.currentFrame = cleanArtwork;
          state.gallery = [cleanArtwork, ...state.gallery].slice(0, 16);
          broadcast(wss, {
            type: 'artwork:published',
            payload: {
              artwork: cleanArtwork,
              gallery: state.gallery,
            },
          });
        } else if (msg.type === 'wall:select') {
          const found = state.gallery.find((a) => a.id === msg.payload?.id);
          if (found) {
            state.currentFrame = found;
            broadcast(wss, {
              type: 'wall:selected',
              payload: { artwork: found },
            });
          }
        } else if (msg.type === 'config:update') {
          const patch = msg.payload || {};
          if (typeof patch.spadeEndpoint === 'string') {
            state.config.spadeEndpoint = patch.spadeEndpoint.trim().slice(0, 200);
          }
          if (
            patch.frameStyle === 'oak' ||
            patch.frameStyle === 'ebony' ||
            patch.frameStyle === 'brass' ||
            patch.frameStyle === 'frameless'
          ) {
            state.config.frameStyle = patch.frameStyle;
          }
          if (typeof patch.showPlacard === 'boolean') {
            state.config.showPlacard = patch.showPlacard;
          }
          if (patch.aspectRatio === '16:9' || patch.aspectRatio === '4:3' || patch.aspectRatio === '1:1') {
            state.config.aspectRatio = patch.aspectRatio;
          }
          if (typeof patch.autoCycleWall === 'boolean') {
            state.config.autoCycleWall = patch.autoCycleWall;
          }
          broadcast(wss, {
            type: 'config:updated',
            payload: { config: state.config },
          });
        }
      } catch {
        // Ignore malformed messages
      }
    });

    socket.on('close', () => {
      broadcast(wss, {
        type: 'presence:updated',
        payload: { connectedClients: wss.clients.size },
      });
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, clients: wss.clients.size });
  });

  app.get('/api/state', (_req, res) => {
    res.json(getStatePayload(wss));
  });

  app.get('/api/download/spade_server.py', (_req, res) => {
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="spade_server.py"');
    res.send(SPADE_SERVER_PY);
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Atelier SPADE server listening on http://localhost:${PORT}`);
  });
}

startServer();
