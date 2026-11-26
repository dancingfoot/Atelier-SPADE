import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brush,
  PaintBucket,
  Undo2,
  Redo2,
  Trash2,
  Send,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import {
  CLASS_BY_ID,
  DEFAULT_CLASS_ID,
  SEMANTIC_CLASSES,
  STARTER_TEMPLATES,
  type SemanticClass,
} from '../lib/cocoLabels';
import { renderLabelMapPreviewUrl } from '../lib/semanticSynthesizer';
import { runSpadeOrPreviewInference } from '../lib/useInstallationSocket';
import type { ArtworkRecord, InferenceEngineMode, InstallationConfig } from '../lib/types';

interface TouchscreenKioskProps {
  config: InstallationConfig;
  engineMode: InferenceEngineMode;
  onPublishArtwork: (artwork: ArtworkRecord) => void;
  fullscreen?: boolean;
}

const CATEGORIES: SemanticClass['category'][] = [
  'Atmosphere',
  'Terrain',
  'Water',
  'Flora',
  'Architecture',
];

const BRUSH_SIZES = [
  { label: 'Fine', radius: 5 },
  { label: 'Medium', radius: 12 },
  { label: 'Broad', radius: 24 },
  { label: 'Landscape', radius: 40 },
];

export const TouchscreenKiosk: React.FC<TouchscreenKioskProps> = ({
  config,
  engineMode,
  onPublishArtwork,
  fullscreen = false,
}) => {
  // Exact integer grid dimensions matching multiples of 32 for SPADEGenerator
  const { gridW, gridH, outW, outH } = useMemo(() => {
    if (config.aspectRatio === '1:1') {
      return { gridW: 256, gridH: 256, outW: 512, outH: 512 };
    }
    if (config.aspectRatio === '4:3') {
      return { gridW: 256, gridH: 192, outW: 512, outH: 384 };
    }
    return { gridW: 256, gridH: 144, outW: 512, outH: 288 };
  }, [config.aspectRatio]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<Uint8Array>(new Uint8Array(gridW * gridH).fill(DEFAULT_CLASS_ID));
  const historyRef = useRef<Uint8Array[]>([]);
  const redoRef = useRef<Uint8Array[]>([]);
  const isDrawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const previewTimerRef = useRef<number | null>(null);

  const [selectedClassId, setSelectedClassId] = useState<number>(134); // Mountain
  const [activeCategory, setActiveCategory] = useState<SemanticClass['category'] | 'All'>('All');
  const [tool, setTool] = useState<'brush' | 'fill'>('brush');
  const [brushRadius, setBrushRadius] = useState<number>(12);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [previewMs, setPreviewMs] = useState<number>(0);
  const [previewEngine, setPreviewEngine] = useState<'spade-gpu' | 'browser-synthesizer'>(
    'browser-synthesizer'
  );
  const [isPublishing, setIsPublishing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [artworkTitle, setArtworkTitle] = useState('');
  const [artistName, setArtistName] = useState('');
  const [seed, setSeed] = useState(42);
  const [justSent, setJustSent] = useState(false);

  const paintCanvasFromBuffer = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    const labels = labelsRef.current;
    const imgData = ctx.createImageData(gridW, gridH);
    const data = imgData.data;
    for (let i = 0; i < labels.length; i++) {
      const cls = CLASS_BY_ID.get(labels[i]);
      const p = i * 4;
      data[p] = cls ? cls.rgb[0] : 95;
      data[p + 1] = cls ? cls.rgb[1] : 219;
      data[p + 2] = cls ? cls.rgb[2] : 255;
      data[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }, [gridW, gridH]);

  const schedulePreview = useCallback(
    (customSeed?: number) => {
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = window.setTimeout(async () => {
        const res = await runSpadeOrPreviewInference({
          labels: labelsRef.current,
          srcW: gridW,
          srcH: gridH,
          outW: gridW,
          outH: gridH,
          quality: 'preview',
          spadeEndpoint: config.spadeEndpoint,
          engineMode,
          seed: customSeed ?? seed,
        });
        setPreviewUrl(res.imageDataUrl);
        setPreviewMs(res.inferenceMs);
        setPreviewEngine(res.engine);
        if (res.error) {
          setStatusError(res.error);
        } else {
          setStatusError(null);
        }
      }, 140);
    },
    [gridW, gridH, config.spadeEndpoint, engineMode, seed]
  );

  // Initialize buffer & starter template on mount or aspect ratio change
  useEffect(() => {
    const next = new Uint8Array(gridW * gridH);
    STARTER_TEMPLATES[0].paint(next, gridW, gridH);
    labelsRef.current = next;
    historyRef.current = [];
    redoRef.current = [];
    setCanUndo(false);
    setCanRedo(false);
    paintCanvasFromBuffer();
    schedulePreview();
  }, [gridW, gridH, paintCanvasFromBuffer, schedulePreview]);

  const pushHistory = () => {
    historyRef.current.push(new Uint8Array(labelsRef.current));
    if (historyRef.current.length > 25) historyRef.current.shift();
    redoRef.current = [];
    setCanUndo(historyRef.current.length > 0);
    setCanRedo(false);
  };

  const handleUndo = () => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    redoRef.current.push(new Uint8Array(labelsRef.current));
    labelsRef.current = prev;
    setCanUndo(historyRef.current.length > 0);
    setCanRedo(redoRef.current.length > 0);
    paintCanvasFromBuffer();
    schedulePreview();
  };

  const handleRedo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(new Uint8Array(labelsRef.current));
    labelsRef.current = next;
    setCanUndo(historyRef.current.length > 0);
    setCanRedo(redoRef.current.length > 0);
    paintCanvasFromBuffer();
    schedulePreview();
  };

  const handleClear = () => {
    pushHistory();
    labelsRef.current.fill(DEFAULT_CLASS_ID);
    paintCanvasFromBuffer();
    schedulePreview();
  };

  const applyTemplate = (tplId: string) => {
    const tpl = STARTER_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    pushHistory();
    tpl.paint(labelsRef.current, gridW, gridH);
    paintCanvasFromBuffer();
    schedulePreview();
  };

  const stampCircle = (cx: number, cy: number, radius: number, classId: number) => {
    const labels = labelsRef.current;
    const r2 = radius * radius;
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(gridW - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(gridH - 1, Math.ceil(cy + radius));
    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) {
          labels[y * gridW + x] = classId;
        }
      }
    }
  };

  const floodFill = (startX: number, startY: number, newId: number) => {
    const labels = labelsRef.current;
    const sx = Math.max(0, Math.min(gridW - 1, Math.floor(startX)));
    const sy = Math.max(0, Math.min(gridH - 1, Math.floor(startY)));
    const targetId = labels[sy * gridW + sx];
    if (targetId === newId) return;

    const stack = [sx, sy];
    while (stack.length > 0) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      const idx = y * gridW + x;
      if (labels[idx] !== targetId) continue;
      labels[idx] = newId;
      if (x > 0) stack.push(x - 1, y);
      if (x < gridW - 1) stack.push(x + 1, y);
      if (y > 0) stack.push(x, y - 1);
      if (y < gridH - 1) stack.push(x, y + 1);
    }
  };

  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * gridW;
    const y = ((e.clientY - rect.top) / rect.height) * gridH;
    return { x, y };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pushHistory();
    const pt = getCanvasCoords(e);

    if (tool === 'fill') {
      floodFill(pt.x, pt.y, selectedClassId);
      paintCanvasFromBuffer();
      schedulePreview();
      return;
    }

    isDrawingRef.current = true;
    lastPtRef.current = pt;
    stampCircle(pt.x, pt.y, brushRadius, selectedClassId);
    paintCanvasFromBuffer();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || tool !== 'brush') return;
    const pt = getCanvasCoords(e);
    const prev = lastPtRef.current || pt;
    const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, brushRadius * 0.35)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      stampCircle(prev.x + (pt.x - prev.x) * t, prev.y + (pt.y - prev.y) * t, brushRadius, selectedClassId);
    }
    lastPtRef.current = pt;
    paintCanvasFromBuffer();
  };

  const onPointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPtRef.current = null;
    schedulePreview();
  };

  const handlePublish = async () => {
    setIsPublishing(true);
    setStatusError(null);
    try {
      const res = await runSpadeOrPreviewInference({
        labels: labelsRef.current,
        srcW: gridW,
        srcH: gridH,
        outW,
        outH,
        quality: 'wall',
        spadeEndpoint: config.spadeEndpoint,
        engineMode,
        seed,
      });

      const labelPreviewUrl = renderLabelMapPreviewUrl(labelsRef.current, gridW, gridH);
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `art-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const artwork: ArtworkRecord = {
        id,
        title: artworkTitle.trim() || 'Untitled Landscape Study',
        artist: artistName.trim() || 'Gallery Visitor',
        createdAt: new Date().toISOString(),
        width: outW,
        height: outH,
        imageDataUrl: res.imageDataUrl,
        labelPreviewUrl,
        engine: res.engine,
        inferenceMs: res.inferenceMs,
      };

      onPublishArtwork(artwork);
      setPreviewUrl(res.imageDataUrl);
      setPreviewMs(res.inferenceMs);
      setPreviewEngine(res.engine);
      if (res.error) setStatusError(res.error);
      setJustSent(true);
      window.setTimeout(() => setJustSent(false), 2200);
    } finally {
      setIsPublishing(false);
    }
  };

  const filteredClasses =
    activeCategory === 'All'
      ? SEMANTIC_CLASSES
      : SEMANTIC_CLASSES.filter((c) => c.category === activeCategory);

  const selectedClass = CLASS_BY_ID.get(selectedClassId) || SEMANTIC_CLASSES[0];

  return (
    <div
      className={`bg-white border border-[#E5DFD5] rounded-2xl p-4 sm:p-5 flex flex-col gap-4 ${
        fullscreen ? 'min-h-[calc(100vh-2rem)]' : ''
      }`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFEAE0]">
        <div>
          <h2 className="font-serif text-2xl font-semibold tracking-tight text-[#1C1917]">
            Touchscreen Semantic Canvas
          </h2>
          <p className="text-xs text-[#78716C] mt-0.5">
            Integer class mask ({gridW}×{gridH}, zero anti-aliasing) · Active brush:{' '}
            <span className="font-medium text-[#1C1917]">{selectedClass.name}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {STARTER_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => applyTemplate(tpl.id)}
              className="min-h-[44px] px-3 text-xs font-medium text-[#44403C] bg-[#F7F4EE] hover:bg-[#EDE7DC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Canvas + Live Preview Strip */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 flex flex-col gap-3">
          {/* Drawing Canvas */}
          <div className="relative bg-[#EDE7DC] border border-[#DFD8CA] rounded-xl overflow-hidden">
            <canvas
              ref={canvasRef}
              width={gridW}
              height={gridH}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className="w-full h-auto block touch-canvas pixelated cursor-crosshair"
              style={{ aspectRatio: `${gridW} / ${gridH}` }}
            />
          </div>

          {/* Tool & Brush Size Row (>= 44px touch targets) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTool('brush')}
                className={`min-h-[44px] min-w-[44px] px-3.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tool === 'brush'
                    ? 'bg-[#1C1917] text-white'
                    : 'bg-[#F7F4EE] text-[#44403C] hover:bg-[#EDE7DC]'
                }`}
              >
                <Brush className="w-4 h-4" />
                Brush
              </button>
              <button
                type="button"
                onClick={() => setTool('fill')}
                className={`min-h-[44px] min-w-[44px] px-3.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tool === 'fill'
                    ? 'bg-[#1C1917] text-white'
                    : 'bg-[#F7F4EE] text-[#44403C] hover:bg-[#EDE7DC]'
                }`}
              >
                <PaintBucket className="w-4 h-4" />
                Fill Region
              </button>
            </div>

            <div className="flex items-center gap-1 bg-[#F7F4EE] p-1 rounded-lg">
              {BRUSH_SIZES.map((b) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={() => setBrushRadius(b.radius)}
                  className={`min-h-[38px] px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    brushRadius === b.radius
                      ? 'bg-white text-[#1C1917] shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label="Undo"
                className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-[#F7F4EE] text-[#1C1917] disabled:opacity-35 hover:bg-[#EDE7DC] transition-colors flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                aria-label="Redo"
                className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-[#F7F4EE] text-[#1C1917] disabled:opacity-35 hover:bg-[#EDE7DC] transition-colors flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
              >
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="min-h-[44px] px-3 rounded-lg bg-[#F7F4EE] text-[#57534E] hover:text-[#9A3412] hover:bg-[#EDE7DC] transition-colors flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Clear
              </button>
            </div>
          </div>
        </div>

        {/* Right Side: Live Preview + Attribution + Send to Wall Frame */}
        <div className="xl:col-span-4 flex flex-col gap-3">
          <div className="bg-[#F7F4EE] border border-[#E5DFD5] rounded-xl p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#44403C]">Live Synthesis Preview</span>
              <span className="font-mono tabular-nums text-[11px] text-[#78716C]">
                {previewEngine === 'spade-gpu' ? 'SPADE GPU' : 'Preview'} · {previewMs} ms
              </span>
            </div>

            <div className="relative rounded-lg overflow-hidden bg-[#1C1917] aspect-video flex items-center justify-center">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Live generated preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs text-[#A8A29E]">Synthesizing preview…</span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextSeed = seed + 1;
                  setSeed(nextSeed);
                  schedulePreview(nextSeed);
                }}
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#E5DFD5] text-xs font-medium text-[#44403C] hover:bg-[#FAF8F4] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Vary Style (Seed {seed})
              </button>
            </div>
            {previewEngine === 'browser-synthesizer' && (
              <p className="text-[11px] text-[#78716C] leading-snug">
                Browser fallback preview active. Connect <code className="font-mono text-[#1C1917]">spade_server.py</code> in Server Kit for photorealistic SPADE GPU output.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <input
              type="text"
              value={artworkTitle}
              onChange={(e) => setArtworkTitle(e.target.value)}
              placeholder="Artwork title (optional)"
              maxLength={60}
              className="min-h-[44px] px-3.5 rounded-lg bg-[#FAF8F4] border border-[#E5DFD5] text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#9A3412]"
            />
            <input
              type="text"
              value={artistName}
              onChange={(e) => setArtistName(e.target.value)}
              placeholder="Visitor signature (optional)"
              maxLength={40}
              className="min-h-[44px] px-3.5 rounded-lg bg-[#FAF8F4] border border-[#E5DFD5] text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#9A3412]"
            />
          </div>

          {statusError && (
            <p className="text-xs text-[#9A3412] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
              Local SPADE fallback: {statusError}
            </p>
          )}

          <button
            type="button"
            onClick={handlePublish}
            disabled={isPublishing}
            className="min-h-[52px] w-full px-5 py-3 rounded-xl bg-[#9A3412] hover:bg-[#7C2D12] text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {justSent ? (
              <>
                <Sparkles className="w-4 h-4" />
                Sent to Wall Frame
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                {isPublishing ? 'Rendering High-Res…' : 'Send to Wall Frame'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Semantic Material Palette */}
      <div className="pt-2 border-t border-[#EFEAE0] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#57534E]">Semantic Materials (COCO-Stuff)</span>
          <div className="flex flex-wrap items-center gap-1 bg-[#F7F4EE] p-1 rounded-lg">
            {(['All', ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCategory === cat
                    ? 'bg-white text-[#1C1917] shadow-xs'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-10 gap-2">
          {filteredClasses.map((cls) => {
            const active = cls.id === selectedClassId;
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => setSelectedClassId(cls.id)}
                className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#9A3412] bg-[#FAF5F0] text-[#1C1917]'
                    : 'border-[#E5DFD5] bg-white hover:bg-[#FAF8F4] text-[#44403C]'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-sm shrink-0 border border-black/15"
                  style={{ backgroundColor: cls.color }}
                />
                <span className="text-xs font-medium truncate">{cls.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
