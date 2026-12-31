import { useState, useMemo } from 'react';
import { Copy, Check, Search, RefreshCw } from 'lucide-react';
import type { TraceSessionDetail, TargetRecord, LogEntry } from '../../../shared/types';
import { api } from '../../lib/api';

interface LogsViewProps {
  session: TraceSessionDetail | null;
  target: TargetRecord | null;
}

const SOURCES: ('all' | LogEntry['source'])[] = ['all', 'dmesg', 'vi', 'vpss', 'pmu', 'stdout', 'stderr'];

export function LogsView({ session, target }: LogsViewProps) {
  const [source, setSource] = useState<'all' | LogEntry['source']>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [liveLogs, setLiveLogs] = useState<{ label: string; logs: LogEntry[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleRefreshLive = async () => {
    if (!target) {
      setErrMsg('No target board configured. Add a target board in settings first.');
      return;
    }
    setLoading(true);
    setErrMsg(null);
    try {
      const snap = await api.getLiveTelemetry(target.id);
      setLiveLogs({
        label: `Live SSH logs (${snap.targetHost} · ${new Date(snap.capturedAt).toLocaleTimeString()})`,
        logs: snap.logs,
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to fetch live kernel logs via SSH');
    } finally {
      setLoading(false);
    }
  };

  const activeLogs = liveLogs ? liveLogs.logs : session?.logs ?? [];
  const activeSubtitle = liveLogs
    ? liveLogs.label
    : session
      ? `${session.recordLabel} · dmesg, /proc/cvitek/vi, /proc/cvitek/vpss, stdout/stderr, and PMU output`
      : 'Click Refresh Live Logs to read dmesg, /proc/cvitek/vi, and /proc/cvitek/vpss directly from your Milk-V Duo S';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeLogs.filter((entry) => {
      if (source !== 'all' && entry.source !== source) return false;
      if (q && !entry.message.toLowerCase().includes(q) && !entry.source.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeLogs, source, query]);

  const handleCopy = async () => {
    const text = filtered
      .map((l) => `[${l.ts}] [${l.source.toUpperCase()}] [${l.level}] ${l.message}`)
      .join('\n');
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#E9E8E2] flex flex-col gap-4">
      <div className="border-b border-[#CBCAC2] pb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-[#1E201D]">
            MMF / Kernel Logs & Capture Output
          </h2>
          <p className="text-[12px] text-[#5B5D58] mt-0.5">{activeSubtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading || !target}
            onClick={handleRefreshLive}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DFF456] hover:bg-[#D3E949] border border-[#9BAE23] text-[12px] font-semibold text-[#1B1D14] disabled:opacity-55 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Reading...' : 'Refresh Live Logs'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] border border-[#C6C5BD] text-[12px] font-medium text-[#1E201D] disabled:opacity-50 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Logs'}</span>
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="text-[12px] text-[#6E2620] bg-[#F4E1DF] border border-[#D8B4AF] rounded-md px-3 py-2 break-words">
          {errMsg}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#DFDED7] border border-[#C6C5BD] flex-wrap">
          {SOURCES.map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setSource(src)}
              className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium cursor-pointer transition-colors ${
                source === src
                  ? 'bg-white text-[#1E201D] shadow-xs'
                  : 'text-[#4E504B] hover:text-[#1E201D]'
              }`}
            >
              {src === 'all' ? 'All Sources' : src.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#666862] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter log messages..."
            className="pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] text-[12px] text-[#1E201D] w-60 focus:outline-none focus:border-[#8FA122]"
          />
        </div>
      </div>

      {/* Monospace Console */}
      <div className="flex-1 min-h-[300px] overflow-auto bg-[#262825] border border-[#444743] rounded-lg p-4 font-mono text-[12px] leading-[1.65] text-[#E6E7E1]">
        {filtered.map((entry, idx) => (
          <div key={idx} className="flex gap-3 hover:bg-white/5 px-1.5 rounded">
            <span className="text-[#8E9189] shrink-0 tabular-nums">{entry.ts}</span>
            <span
              className={`shrink-0 w-[56px] font-medium ${
                entry.source === 'pmu'
                  ? 'text-[#DFF456]'
                  : entry.source === 'stderr'
                    ? 'text-[#F0B27A]'
                    : 'text-[#A8C2DC]'
              }`}
            >
              [{entry.source}]
            </span>
            <span
              className={`shrink-0 w-[44px] ${
                entry.level === 'WARN'
                  ? 'text-[#F0B27A]'
                  : entry.level === 'DEBUG'
                    ? 'text-[#A0A39B]'
                    : 'text-[#D6D8D1]'
              }`}
            >
              {entry.level}
            </span>
            <span className="break-all text-[#EDEEE9]">{entry.message}</span>
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="text-[#969891]">
            {activeLogs.length === 0
              ? 'No logs loaded yet. Click Refresh Live Logs or run a capture session.'
              : 'No log entries match the selected filters.'}
          </p>
        )}
      </div>
    </div>
  );
}
