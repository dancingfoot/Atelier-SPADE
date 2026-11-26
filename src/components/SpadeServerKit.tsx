import React, { useState } from 'react';
import { Check, Copy, Download, Server, Cpu } from 'lucide-react';
import {
  EXPORT_TRT_PY,
  REQUIREMENTS_SERVER_TXT,
  SPADE_SERVER_PY,
} from '../lib/spadeServerTemplate';
import type { InferenceEngineMode, InstallationConfig } from '../lib/types';

interface SpadeServerKitProps {
  config: InstallationConfig;
  engineMode: InferenceEngineMode;
  onChangeEngineMode: (mode: InferenceEngineMode) => void;
  onUpdateEndpoint: (endpoint: string) => void;
}

export const SpadeServerKit: React.FC<SpadeServerKitProps> = ({
  config,
  engineMode,
  onChangeEngineMode,
  onUpdateEndpoint,
}) => {
  const [endpointDraft, setEndpointDraft] = useState(config.spadeEndpoint);
  const [healthState, setHealthState] = useState<{
    status: 'idle' | 'checking' | 'online' | 'offline';
    detail: string;
  }>({ status: 'idle', detail: 'Not checked yet' });
  const [activeTab, setActiveTab] = useState<'server' | 'reqs' | 'trt'>('server');
  const [copied, setCopied] = useState(false);

  const testConnection = async () => {
    const clean = endpointDraft.trim().replace(/\/+$/, '');
    onUpdateEndpoint(clean);
    setHealthState({ status: 'checking', detail: 'Pinging /health…' });

    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`${clean}/health`, { signal: controller.signal });
      window.clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        ok: boolean;
        device?: string;
        fp16?: boolean;
        semantic_nc?: number;
      };
      setHealthState({
        status: 'online',
        detail: `Connected (${data.device || 'cuda'}, fp16=${String(data.fp16)}, classes=${
          data.semantic_nc ?? 183
        })`,
      });
    } catch {
      setHealthState({
        status: 'offline',
        detail:
          'No local SPADE server detected at that URL. Using browser preview engine automatically.',
      });
    }
  };

  const activeCode =
    activeTab === 'server'
      ? SPADE_SERVER_PY
      : activeTab === 'reqs'
      ? REQUIREMENTS_SERVER_TXT
      : EXPORT_TRT_PY;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: Connection & Installation Guide */}
      <div className="lg:col-span-5 bg-white border border-[#E5DFD5] rounded-2xl p-6 flex flex-col gap-5">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917]">
            Local SPADE GPU Bridge
          </h2>
          <p className="text-sm text-[#57534E] mt-1 leading-relaxed">
            Run <code className="font-mono text-xs bg-[#F7F4EE] px-1.5 py-0.5 rounded">spade_server.py</code>{' '}
            inside your cloned <code className="font-mono text-xs bg-[#F7F4EE] px-1.5 py-0.5 rounded">dancingfoot/SPADE</code>{' '}
            folder to send touchscreen label buffers directly to your local GPU in FP16.
          </p>
        </div>

        {/* Engine Mode Switch */}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-[#44403C]">Active Inference Mode</label>
          <div className="grid grid-cols-1 gap-1.5 bg-[#F7F4EE] p-1.5 rounded-xl">
            {[
              {
                id: 'auto' as const,
                label: 'Auto (SPADE GPU if online, else Preview)',
              },
              {
                id: 'local-spade' as const,
                label: 'Require Local SPADE GPU Server',
              },
              {
                id: 'browser-preview' as const,
                label: 'Browser Semantic Synthesizer Only',
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeEngineMode(opt.id)}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-left text-xs font-medium transition-colors cursor-pointer ${
                  engineMode === opt.id
                    ? 'bg-white text-[#1C1917] shadow-xs'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Endpoint URL + Test */}
        <div className="flex flex-col gap-2">
          <label htmlFor="spade-endpoint" className="text-xs font-medium text-[#44403C]">
            SPADE Server URL
          </label>
          <div className="flex gap-2">
            <input
              id="spade-endpoint"
              type="url"
              value={endpointDraft}
              onChange={(e) => setEndpointDraft(e.target.value)}
              placeholder="http://localhost:8000"
              className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#FAF8F4] border border-[#E5DFD5] font-mono text-xs text-[#1C1917] focus:outline-none focus:border-[#9A3412]"
            />
            <button
              type="button"
              onClick={testConnection}
              className="min-h-[44px] px-4 rounded-lg bg-[#1C1917] hover:bg-[#292524] text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Server className="w-3.5 h-3.5" />
              Test
            </button>
          </div>
          <p
            className={`text-xs ${
              healthState.status === 'online'
                ? 'text-[#14532D]'
                : healthState.status === 'offline'
                ? 'text-[#9A3412]'
                : 'text-[#78716C]'
            }`}
          >
            {healthState.detail}
          </p>
        </div>

        {/* 3-Step Installation Checklist */}
        <div className="pt-4 border-t border-[#EFEAE0] flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
            <Cpu className="w-4 h-4 text-[#9A3412]" />
            Deployment Steps on Your Installation PC
          </div>
          <ol className="text-xs text-[#57534E] space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              Download <code className="font-mono text-[#1C1917]">spade_server.py</code> into the root of{' '}
              <code className="font-mono text-[#1C1917]">dancingfoot/SPADE</code>.
            </li>
            <li>
              Install FastAPI & Uvicorn:{' '}
              <code className="font-mono bg-[#F7F4EE] px-1.5 py-0.5 rounded text-[#1C1917]">
                pip install fastapi uvicorn pydantic
              </code>
            </li>
            <li>
              Start with your checkpoint:{' '}
              <code className="font-mono bg-[#F7F4EE] px-1.5 py-0.5 rounded text-[#1C1917]">
                SPADE_CHECKPOINT=./checkpoints/coco_pretrained/latest_net_G.pth python spade_server.py
              </code>
            </li>
            <li>
              Open <code className="font-mono text-[#1C1917]">?mode=touch</code> on the touchscreen and{' '}
              <code className="font-mono text-[#1C1917]">?mode=wall</code> fullscreen on the wall TV.
            </li>
          </ol>
        </div>
      </div>

      {/* Right column: Code Inspector + Download */}
      <div className="lg:col-span-7 bg-[#1C1917] text-[#F5F1E8] border border-[#292524] rounded-2xl overflow-hidden flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-1 bg-black/30 p-1 rounded-lg">
            {[
              { id: 'server' as const, label: 'spade_server.py' },
              { id: 'reqs' as const, label: 'requirements_server.txt' },
              { id: 'trt' as const, label: 'export_trt.py' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-md font-mono text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#F5F1E8] text-[#1C1917]'
                    : 'text-[#A8A29E] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <a
              href="/api/download/spade_server.py"
              download="spade_server.py"
              className="min-h-[36px] px-3 rounded-lg bg-[#9A3412] hover:bg-[#7C2D12] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download .py
            </a>
          </div>
        </div>

        <pre className="p-4 overflow-x-auto max-h-[560px] font-mono text-xs leading-relaxed text-[#E7E5E4]">
          <code>{activeCode}</code>
        </pre>
      </div>
    </div>
  );
};
