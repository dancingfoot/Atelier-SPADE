import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ArtworkRecord,
  ClientWsEvent,
  InferenceEngineMode,
  InstallationConfig,
  ServerWsEvent,
} from './types';
import { synthesizeSemanticLandscape } from './semanticSynthesizer';

const DEFAULT_CONFIG: InstallationConfig = {
  spadeEndpoint: 'http://localhost:8000',
  frameStyle: 'oak',
  showPlacard: true,
  aspectRatio: '16:9',
  autoCycleWall: false,
};

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export async function runSpadeOrPreviewInference(params: {
  labels: Uint8Array;
  srcW: number;
  srcH: number;
  outW: number;
  outH: number;
  quality: 'preview' | 'wall';
  spadeEndpoint: string;
  engineMode: InferenceEngineMode;
  seed?: number;
}): Promise<{
  imageDataUrl: string;
  engine: 'spade-gpu' | 'browser-synthesizer';
  inferenceMs: number;
  error?: string;
}> {
  const { labels, srcW, srcH, outW, outH, quality, spadeEndpoint, engineMode, seed = 42 } = params;

  const shouldTryRemote =
    (engineMode === 'local-spade' || engineMode === 'auto') &&
    spadeEndpoint.trim().length > 0;

  if (shouldTryRemote) {
    const base = spadeEndpoint.replace(/\/+$/, '');
    const controller = new AbortController();
    const timeoutMs = engineMode === 'local-spade' ? 8000 : 1200;
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetch(`${base}/infer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          width: srcW,
          height: srcH,
          labels_b64: uint8ToBase64(labels),
          quality,
          seed,
          output_format: 'jpeg',
        }),
      });
      window.clearTimeout(timer);
      if (resp.ok) {
        const data = (await resp.json()) as {
          imageDataUrl: string;
          inferenceMs: number;
        };
        return {
          imageDataUrl: data.imageDataUrl,
          engine: 'spade-gpu',
          inferenceMs: data.inferenceMs,
        };
      }
      if (engineMode === 'local-spade') {
        throw new Error(`SPADE server returned HTTP ${resp.status}`);
      }
    } catch (err) {
      window.clearTimeout(timer);
      if (engineMode === 'local-spade') {
        const fallback = synthesizeSemanticLandscape(labels, srcW, srcH, outW, outH, seed);
        return {
          ...fallback,
          engine: 'browser-synthesizer',
          error: err instanceof Error ? err.message : 'Unable to reach local SPADE server',
        };
      }
    }
  }

  const res = synthesizeSemanticLandscape(labels, srcW, srcH, outW, outH, seed);
  return {
    ...res,
    engine: 'browser-synthesizer',
  };
}

export function useInstallationSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const [connected, setConnected] = useState(false);
  const [currentFrame, setCurrentFrame] = useState<ArtworkRecord | null>(null);
  const [gallery, setGallery] = useState<ArtworkRecord[]>([]);
  const [config, setConfig] = useState<InstallationConfig>(DEFAULT_CONFIG);
  const [connectedClients, setConnectedClients] = useState(1);

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!unmounted) setConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerWsEvent;
          if (msg.type === 'init') {
            setCurrentFrame(msg.payload.currentFrame);
            setGallery(msg.payload.gallery);
            setConfig(msg.payload.config);
            setConnectedClients(msg.payload.connectedClients);
          } else if (msg.type === 'artwork:published') {
            setCurrentFrame(msg.payload.artwork);
            setGallery(msg.payload.gallery);
          } else if (msg.type === 'wall:selected') {
            setCurrentFrame(msg.payload.artwork);
          } else if (msg.type === 'config:updated') {
            setConfig(msg.payload.config);
          } else if (msg.type === 'presence:updated') {
            setConnectedClients(msg.payload.connectedClients);
          }
        } catch {
          // Ignore malformed server payload
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 1500);
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  const sendEvent = useCallback((evt: ClientWsEvent) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(evt));
    }
  }, []);

  const publishArtwork = useCallback(
    (artwork: ArtworkRecord) => {
      setCurrentFrame(artwork);
      setGallery((prev) =>
        prev.some((item) => item.id === artwork.id) ? prev : [artwork, ...prev].slice(0, 16)
      );
      sendEvent({ type: 'artwork:publish', payload: artwork });
    },
    [sendEvent]
  );

  const selectWallArtwork = useCallback(
    (id: string) => {
      sendEvent({ type: 'wall:select', payload: { id } });
    },
    [sendEvent]
  );

  const updateConfig = useCallback(
    (patch: Partial<InstallationConfig>) => {
      setConfig((prev) => ({ ...prev, ...patch }));
      sendEvent({ type: 'config:update', payload: patch });
    },
    [sendEvent]
  );

  return {
    connected,
    currentFrame,
    gallery,
    config,
    connectedClients,
    publishArtwork,
    selectWallArtwork,
    updateConfig,
  };
}
