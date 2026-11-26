import React from 'react';
import { Frame, Maximize2, ArrowLeft } from 'lucide-react';
import type { ArtworkRecord, FrameStyle, InstallationConfig } from '../lib/types';

interface WallFrameDisplayProps {
  artwork: ArtworkRecord | null;
  gallery: ArtworkRecord[];
  config: InstallationConfig;
  fullscreen?: boolean;
  onSelectFrameStyle: (style: FrameStyle) => void;
  onTogglePlacard: () => void;
  onSelectArtwork: (id: string) => void;
  onExitFullscreen?: () => void;
}

const FRAME_OPTIONS: { id: FrameStyle; label: string }[] = [
  { id: 'oak', label: 'Warm Oak' },
  { id: 'ebony', label: 'Matte Ebony' },
  { id: 'brass', label: 'Brushed Brass' },
  { id: 'frameless', label: 'Frameless TV' },
];

export const WallFrameDisplay: React.FC<WallFrameDisplayProps> = ({
  artwork,
  gallery,
  config,
  fullscreen = false,
  onSelectFrameStyle,
  onTogglePlacard,
  onSelectArtwork,
  onExitFullscreen,
}) => {
  const frameClasses = (() => {
    switch (config.frameStyle) {
      case 'oak':
        return 'p-3 sm:p-5 bg-gradient-to-br from-[#8C6239] via-[#714D2C] to-[#593B1F] shadow-2xl border border-[#422B15]';
      case 'ebony':
        return 'p-3 sm:p-5 bg-gradient-to-br from-[#292524] via-[#1C1917] to-[#0C0A09] shadow-2xl border border-[#000000]';
      case 'brass':
        return 'p-2 sm:p-3 bg-gradient-to-br from-[#C5A059] via-[#9C7A3C] to-[#6E5322] shadow-2xl border border-[#5A4218]';
      case 'frameless':
      default:
        return 'p-0 bg-black shadow-2xl';
    }
  })();

  const matClasses =
    config.frameStyle === 'frameless'
      ? 'p-0 bg-black'
      : 'p-4 sm:p-7 bg-[#F5F1E8] shadow-[inset_0_2px_10px_rgba(0,0,0,0.22)]';

  const formattedTime = artwork
    ? new Date(artwork.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <div
      className={`${
        fullscreen
          ? 'min-h-screen w-full bg-[#161513] text-[#F5F1E8] flex flex-col items-center justify-center p-6 sm:p-12 relative group'
          : 'bg-[#1D1B19] text-[#F5F1E8] rounded-2xl p-5 sm:p-7 flex flex-col gap-5'
      }`}
    >
      {/* Top Controls (always shown in Studio, hover-revealed in Fullscreen TV mode) */}
      <div
        className={
          fullscreen
            ? 'fixed top-4 left-4 right-4 z-30 flex items-center justify-between opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 pointer-events-none'
            : 'flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3'
        }
      >
        <div className="flex items-center gap-2 pointer-events-auto">
          {fullscreen && onExitFullscreen ? (
            <button
              type="button"
              onClick={onExitFullscreen}
              className="min-h-[40px] px-3.5 rounded-lg bg-black/75 backdrop-blur-md text-white text-xs font-medium flex items-center gap-1.5 border border-white/15 hover:bg-black cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Studio
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <Frame className="w-4 h-4 text-[#D6CEBE]" />
              <span className="font-serif text-xl font-semibold text-white">Wall TV Frame</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          <div className="flex items-center gap-1 bg-black/40 p-1 rounded-lg border border-white/10">
            {FRAME_OPTIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFrameStyle(f.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.frameStyle === f.id
                    ? 'bg-[#F5F1E8] text-[#1C1917]'
                    : 'text-[#D6CEBE] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onTogglePlacard}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              config.showPlacard
                ? 'bg-white/15 border-white/25 text-white'
                : 'bg-transparent border-white/15 text-[#A8A29E] hover:text-white'
            }`}
          >
            {config.showPlacard ? 'Placard On' : 'Placard Off'}
          </button>

          {!fullscreen && (
            <a
              href="?mode=wall"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#9A3412] hover:bg-[#7C2D12] text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Open TV Window
            </a>
          )}
        </div>
      </div>

      {/* Physical Gallery Frame Simulation */}
      <div className={`w-full flex flex-col items-center ${fullscreen ? 'max-w-5xl' : ''}`}>
        <div className={`w-full transition-all duration-300 ${frameClasses}`}>
          <div className={`w-full ${matClasses}`}>
            <div className="relative w-full aspect-video bg-[#0C0A09] overflow-hidden flex items-center justify-center">
              {artwork ? (
                <img
                  key={artwork.id}
                  src={artwork.imageDataUrl}
                  alt={artwork.title}
                  className="w-full h-full object-cover animate-[fadeIn_420ms_ease-out]"
                />
              ) : (
                <div className="text-center px-6 py-12">
                  <p className="font-serif text-2xl text-[#D6CEBE]">Awaiting Visitor Composition</p>
                  <p className="text-xs text-[#78716C] mt-2">
                    Draw on the touchscreen kiosk and tap Send to Wall Frame.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Museum Wall Placard */}
        {config.showPlacard && artwork && (
          <div className="mt-5 w-full max-w-md bg-[#FAF8F4] text-[#1C1917] px-5 py-3.5 border border-[#E5DFD5] shadow-md flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h3 className="font-serif text-lg font-semibold leading-tight truncate">
                {artwork.title}
              </h3>
              <p className="text-xs text-[#57534E] mt-0.5 truncate">
                {artwork.artist} · {formattedTime}
              </p>
            </div>
            <div className="text-right shrink-0 font-mono tabular-nums text-[11px] text-[#78716C]">
              <div>
                {artwork.width}×{artwork.height}
              </div>
              <div>
                {artwork.engine === 'spade-gpu' ? 'SPADE' : 'Preview'} · {artwork.inferenceMs}ms
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Recent Framed Editions Filmstrip (Studio mode only) */}
      {!fullscreen && gallery.length > 0 && (
        <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#A8A29E]">Wall History ({gallery.length})</span>
            <span className="text-xs text-[#78716C]">Click any frame to display on TV</span>
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
            {gallery.map((item) => {
              const isSelected = artwork?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectArtwork(item.id)}
                  className={`shrink-0 w-28 rounded-lg overflow-hidden border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#EA580C] ring-2 ring-[#EA580C]/40'
                      : 'border-white/15 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={item.imageDataUrl}
                    alt={item.title}
                    className="w-full h-16 object-cover"
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
