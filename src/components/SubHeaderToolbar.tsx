import { useState, useRef, useEffect } from 'react';
import {
  Camera,
  ChevronDown,
  Download,
  Search,
  Settings2,
} from 'lucide-react';
import type {
  TargetRecord,
  TraceSessionSummary,
  TraceSessionDetail,
  SystemStatus,
} from '../../shared/types';
import { api } from '../lib/api';

interface SubHeaderToolbarProps {
  targets: TargetRecord[];
  selectedTargetId: number | null;
  onSelectTarget: (targetId: number) => void;
  sessions: TraceSessionSummary[];
  activeSession: TraceSessionDetail | null;
  onSelectSession: (sessionId: number) => void;
  status: SystemStatus | null;
  onOpenCapture: () => void;
  onOpenSettings: () => void;
  onZoomFit: () => void;
}

function fmt(val: number | null | undefined, digits = 1, unit = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(digits)}${unit}`;
}

export function SubHeaderToolbar({
  targets,
  selectedTargetId,
  onSelectTarget,
  sessions,
  activeSession,
  onSelectSession,
  status,
  onOpenCapture,
  onOpenSettings,
  onZoomFit,
}: SubHeaderToolbarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const ddrTotal =
    activeSession &&
    (activeSession.ddrReadMb !== null || activeSession.ddrWriteMb !== null)
      ? `${((activeSession.ddrReadMb ?? 0) + (activeSession.ddrWriteMb ?? 0)).toFixed(1)} MB`
      : '—';

  const isLive = Boolean(status?.sshReachable);
  const activeTarget = targets.find((t) => t.id === selectedTargetId) || targets[0];

  return (
    <div className="px-4 py-2 bg-[#E9E8E2] border-b border-[#CBCAC2] flex items-center justify-between gap-3 shrink-0 overflow-x-auto">
      {/* Left selectors + Trigger */}
      <div className="flex items-center gap-2 min-w-0 shrink-0">
        {/* Board Selector */}
        <div className="relative flex items-center shrink-0">
          <select
            aria-label="Select target board"
            value={selectedTargetId ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              if (id > 0) onSelectTarget(id);
            }}
            disabled={targets.length === 0}
            title={
              activeTarget
                ? `Board: ${activeTarget.name} · ${activeTarget.coreArch}`
                : 'No target board configured'
            }
            className="appearance-none bg-[#DFDED7] hover:bg-[#D7D6CE] disabled:opacity-60 text-[#1E201D] text-[12px] font-medium pl-3 pr-7 py-1.5 rounded-full border border-[#C6C5BD] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#A7BD29] w-[195px] 2xl:w-[255px] truncate"
          >
            {targets.length === 0 ? (
              <option value="">No board configured</option>
            ) : (
              targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.coreArch}
                </option>
              ))
            )}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#555752] pointer-events-none absolute right-2.5" />
        </div>

        {/* Record Dropdown */}
        <div className="relative flex items-center shrink-0">
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full absolute left-3 pointer-events-none ${
              activeSession ? 'bg-[#6A8C14]' : 'bg-[#8D908A]'
            }`}
          />
          <select
            aria-label="Select saved trace session"
            value={activeSession?.id ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              if (id > 0) onSelectSession(id);
            }}
            disabled={sessions.length === 0}
            className="appearance-none bg-[#DFDED7] hover:bg-[#D7D6CE] disabled:opacity-60 text-[#1E201D] text-[12px] font-medium pl-7 pr-7 py-1.5 rounded-full border border-[#C6C5BD] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#A7BD29] w-[195px] truncate tabular-nums"
          >
            {sessions.length === 0 ? (
              <option value="">No captures yet</option>
            ) : (
              sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.recordLabel}
                </option>
              ))
            )}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#555752] pointer-events-none absolute right-2.5" />
        </div>

        <span className="text-[12px] text-[#353733] font-medium whitespace-nowrap pl-0.5 tabular-nums shrink-0">
          Trigger: {activeSession?.triggerFrame != null ? `Frame #${activeSession.triggerFrame}` : '—'}
        </span>
      </div>

      {/* Compact Inline Metrics Strip (strictly real computed metrics, — when unreported) */}
      <div className="flex items-center gap-3 2xl:gap-4 text-[11px] shrink-0 px-2 border-x border-[#D2D1C9]/70">
        <MetricItem label="FPS:" value={fmt(activeSession?.fps, 1)} />
        <MetricItem label="Avg Frame:" value={fmt(activeSession?.avgFrameMs, 1, ' ms')} />
        <MetricItem label="TPU:" value={fmt(activeSession?.tpuMs, 1, ' ms')} />
        <MetricItem label="CPU:" value={fmt(activeSession?.cpuMs, 1, ' ms')} />
        <MetricItem label="ION Mem:" value={fmt(activeSession?.ionMemMb, 1, ' MB')} />
        <MetricItem label="DDR Traffic:" value={ddrTotal} />
        <MetricItem
          label="Temp:"
          value={
            activeSession?.socTempC != null ? `${Math.round(activeSession.socTempC)}°C` : '—'
          }
        />
      </div>

      {/* Right Action Buttons */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenSettings}
          title={
            isLive
              ? `SSH connected to ${status?.activeTargetHost}`
              : status?.sshMessage || 'Configure target board & WSL2 paths'
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#E4E3DC] hover:bg-[#D7D6CE] border border-[#C6C5BD] text-[11.5px] font-medium text-[#353733] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#A7BD29]"
        >
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full ${isLive ? 'bg-[#5B8512]' : 'bg-[#8E908A]'}`}
          />
          <Settings2 className="w-3.5 h-3.5 stroke-[1.7]" />
          <span>{isLive ? 'Board Online' : 'Board Offline'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenCapture}
          disabled={targets.length === 0}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] disabled:opacity-50 border border-[#C6C5BD] text-[11.5px] font-medium text-[#1E201D] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#A7BD29]"
        >
          <Camera className="w-3.5 h-3.5 stroke-[1.7]" />
          <span>Capture New</span>
        </button>

        <button
          type="button"
          onClick={onZoomFit}
          disabled={!activeSession || activeSession.timeline.durationMs <= 0}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] disabled:opacity-50 border border-[#C6C5BD] text-[11.5px] font-medium text-[#1E201D] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#A7BD29]"
        >
          <Search className="w-3.5 h-3.5 stroke-[1.7]" />
          <span>Zoom Fit</span>
        </button>

        <div className="relative" ref={exportRef}>
          <button
            type="button"
            disabled={!activeSession}
            onClick={() => setExportOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] disabled:opacity-50 border border-[#C6C5BD] text-[11.5px] font-medium text-[#1E201D] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#A7BD29]"
          >
            <Download className="w-3.5 h-3.5 stroke-[1.7]" />
            <span>Export Trace</span>
          </button>

          {exportOpen && activeSession && (
            <div className="absolute right-0 mt-1.5 w-44 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] shadow-lg py-1 z-40">
              <a
                href={api.exportUrl(activeSession.id, 'json')}
                onClick={() => setExportOpen(false)}
                className="block px-3 py-2 text-[12px] text-[#1E201D] hover:bg-[#E4E3DB] transition-colors"
              >
                Download Trace JSON
              </a>
              <a
                href={api.exportUrl(activeSession.id, 'csv')}
                onClick={() => setExportOpen(false)}
                className="block px-3 py-2 text-[12px] text-[#1E201D] hover:bg-[#E4E3DB] transition-colors"
              >
                Download Operators CSV
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col leading-[1.16] whitespace-nowrap">
      <span className="text-[10px] text-[#5B5D58]">{label}</span>
      <span className="font-mono text-[11.5px] font-semibold text-[#1E201D] tabular-nums">
        {value}
      </span>
    </div>
  );
}
