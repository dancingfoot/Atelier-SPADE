/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { MonitorUp, Wifi, WifiOff } from 'lucide-react';
import { TouchscreenKiosk } from './components/TouchscreenKiosk';
import { WallFrameDisplay } from './components/WallFrameDisplay';
import { SpadeServerKit } from './components/SpadeServerKit';
import { useInstallationSocket } from './lib/useInstallationSocket';
import type { AppMode, InferenceEngineMode, InstallationConfig } from './lib/types';

function readModeFromUrl(): AppMode {
  if (typeof window === 'undefined') return 'studio';
  const param = new URLSearchParams(window.location.search).get('mode');
  if (param === 'touch' || param === 'wall' || param === 'kit' || param === 'studio') {
    return param;
  }
  return 'studio';
}

export default function App() {
  const [mode, setMode] = useState<AppMode>(readModeFromUrl);
  const [engineMode, setEngineMode] = useState<InferenceEngineMode>('auto');

  const {
    connected,
    currentFrame,
    gallery,
    config,
    connectedClients,
    publishArtwork,
    selectWallArtwork,
    updateConfig,
  } = useInstallationSocket();

  useEffect(() => {
    const onPopState = () => setMode(readModeFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateMode = (nextMode: AppMode) => {
    setMode(nextMode);
    const url = new URL(window.location.href);
    if (nextMode === 'studio') {
      url.searchParams.delete('mode');
    } else {
      url.searchParams.set('mode', nextMode);
    }
    window.history.pushState({}, '', url.toString());
  };

  if (mode === 'wall') {
    return (
      <WallFrameDisplay
        artwork={currentFrame}
        gallery={gallery}
        config={config}
        fullscreen
        onSelectFrameStyle={(frameStyle) => updateConfig({ frameStyle })}
        onTogglePlacard={() => updateConfig({ showPlacard: !config.showPlacard })}
        onSelectArtwork={selectWallArtwork}
        onExitFullscreen={() => navigateMode('studio')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F4EE] text-[#1C1917] flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="bg-[#FAF8F4] border-b border-[#E5DFD5]">
        <div className="max-w-[1440px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="?"
            onClick={(e) => {
              e.preventDefault();
              navigateMode('studio');
            }}
            className="font-serif text-2xl font-semibold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            Atelier SPADE
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#57534E]">
            {(
              [
                { id: 'studio', label: 'Studio' },
                { id: 'touch', label: 'Touchscreen' },
                { id: 'wall', label: 'Wall Frame' },
                { id: 'kit', label: 'Server Kit' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateMode(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  mode === item.id
                    ? 'text-[#1C1917] border-[#9A3412]'
                    : 'border-transparent hover:text-[#1C1917]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="?mode=wall"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <MonitorUp className="w-3.5 h-3.5" />
              Open Wall Window
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
        {/* Mobile navigation row */}
        <div className="flex md:hidden items-center gap-1 bg-white border border-[#E5DFD5] p-1 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'studio', label: 'Studio' },
              { id: 'touch', label: 'Touchscreen' },
              { id: 'wall', label: 'Wall Frame' },
              { id: 'kit', label: 'Server Kit' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateMode(item.id)}
              className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                mode === item.id ? 'bg-[#1C1917] text-white' : 'text-[#57534E]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Workspace Operational Toolbar */}
        {mode !== 'touch' && (
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5DFD5]">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#57534E]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#1C1917]">
                {connected ? (
                  <Wifi className="w-3.5 h-3.5 text-[#14532D]" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-[#9A3412]" />
                )}
                {connected ? 'WebSocket Synced' : 'Reconnecting…'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {connectedClients} {connectedClients === 1 ? 'display' : 'displays'} online
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Engine:{' '}
                <strong className="font-medium text-[#1C1917]">
                  {engineMode === 'auto'
                    ? 'Auto (Local GPU / Browser)'
                    : engineMode === 'local-spade'
                    ? 'Local SPADE GPU'
                    : 'Browser Preview'}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#78716C]">Canvas Ratio</span>
              <div className="flex items-center gap-1 bg-white border border-[#E5DFD5] p-1 rounded-lg">
                {(['16:9', '4:3', '1:1'] as InstallationConfig['aspectRatio'][]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => updateConfig({ aspectRatio: ratio })}
                    className={`px-2.5 py-1 rounded-md font-mono text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.aspectRatio === ratio
                        ? 'bg-[#1C1917] text-white'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === 'studio' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7">
              <TouchscreenKiosk
                config={config}
                engineMode={engineMode}
                onPublishArtwork={publishArtwork}
              />
            </div>
            <div className="lg:col-span-5">
              <WallFrameDisplay
                artwork={currentFrame}
                gallery={gallery}
                config={config}
                onSelectFrameStyle={(frameStyle) => updateConfig({ frameStyle })}
                onTogglePlacard={() => updateConfig({ showPlacard: !config.showPlacard })}
                onSelectArtwork={selectWallArtwork}
              />
            </div>
          </div>
        )}

        {mode === 'touch' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => navigateMode('studio')}
                className="text-xs font-medium text-[#57534E] hover:text-[#1C1917] underline underline-offset-4 cursor-pointer"
              >
                Return to Dual Studio
              </button>
              <span className="text-xs text-[#78716C] font-mono tabular-nums">
                {connected ? 'Synced to Wall TV' : 'Reconnecting…'}
              </span>
            </div>
            <TouchscreenKiosk
              config={config}
              engineMode={engineMode}
              onPublishArtwork={publishArtwork}
              fullscreen
            />
          </div>
        )}

        {mode === 'kit' && (
          <SpadeServerKit
            config={config}
            engineMode={engineMode}
            onChangeEngineMode={setEngineMode}
            onUpdateEndpoint={(spadeEndpoint) => updateConfig({ spadeEndpoint })}
          />
        )}
      </main>
    </div>
  );
}
