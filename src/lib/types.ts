export type AppMode = 'studio' | 'touch' | 'wall' | 'kit';

export type FrameStyle = 'oak' | 'ebony' | 'brass' | 'frameless';

export type InferenceEngineMode = 'auto' | 'local-spade' | 'browser-preview';

export interface ArtworkRecord {
  id: string;
  title: string;
  artist: string;
  createdAt: string;
  width: number;
  height: number;
  imageDataUrl: string;
  labelPreviewUrl: string;
  engine: 'spade-gpu' | 'browser-synthesizer';
  inferenceMs: number;
}

export interface InstallationConfig {
  spadeEndpoint: string;
  frameStyle: FrameStyle;
  showPlacard: boolean;
  aspectRatio: '16:9' | '4:3' | '1:1';
  autoCycleWall: boolean;
}

export interface InstallationStatePayload {
  currentFrame: ArtworkRecord | null;
  gallery: ArtworkRecord[];
  config: InstallationConfig;
  connectedClients: number;
}

export type ServerWsEvent =
  | { type: 'init'; payload: InstallationStatePayload }
  | { type: 'artwork:published'; payload: { artwork: ArtworkRecord; gallery: ArtworkRecord[] } }
  | { type: 'wall:selected'; payload: { artwork: ArtworkRecord } }
  | { type: 'config:updated'; payload: { config: InstallationConfig } }
  | { type: 'presence:updated'; payload: { connectedClients: number } };

export type ClientWsEvent =
  | { type: 'artwork:publish'; payload: ArtworkRecord }
  | { type: 'wall:select'; payload: { id: string } }
  | { type: 'config:update'; payload: Partial<InstallationConfig> };
