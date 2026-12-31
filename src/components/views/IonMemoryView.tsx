import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type {
  TraceSessionDetail,
  TargetRecord,
  LiveTelemetrySnapshot,
} from '../../../shared/types';
import { api } from '../../lib/api';

interface IonMemoryViewProps {
  session: TraceSessionDetail | null;
  target: TargetRecord | null;
}

function fmt(value: number | null | undefined, digits = 1, suffix = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}${suffix}`;
}

export function IonMemoryView({ session, target }: IonMemoryViewProps) {
  const [live, setLive] = useState<LiveTelemetrySnapshot | null>(null);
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
      setLive(snap);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to fetch live ION telemetry via SSH');
    } finally {
      setLoading(false);
    }
  };

  const source = live
    ? {
        ionUsedMb: live.ionUsedMb,
        ionTotalMb: live.ionTotalMb,
        ionPeakMb: live.ionPeakMb,
        ionFragmentationPct: null as number | null,
        vbPoolCount: live.vbPoolCount,
        vbPoolUsedMb: live.vbPoolUsedMb,
        vbPoolTotalMb: live.vbPoolTotalMb,
        ionHeaps: live.ionHeaps,
        ionSummaryRaw: live.ionSummaryRaw,
        vbRaw: live.vbRaw,
        label: `Live SSH snapshot (${live.targetHost} · ${new Date(live.capturedAt).toLocaleTimeString()})`,
      }
    : session
      ? {
          ionUsedMb: session.countersDetail.ionUsedMb,
          ionTotalMb: session.countersDetail.ionTotalMb,
          ionPeakMb: session.countersDetail.ionPeakMb,
          ionFragmentationPct: session.countersDetail.ionFragmentationPct,
          vbPoolCount: session.countersDetail.vbPoolCount,
          vbPoolUsedMb: session.countersDetail.vbPoolUsedMb,
          vbPoolTotalMb: session.countersDetail.vbPoolTotalMb,
          ionHeaps: session.countersDetail.ionHeaps,
          ionSummaryRaw: session.countersDetail.ionSummaryRaw,
          vbRaw: session.countersDetail.vbRaw,
          label: `From ${session.recordLabel} (${session.target.sshHost})`,
        }
      : null;

  const usedPct =
    source && source.ionUsedMb !== null && source.ionTotalMb !== null && source.ionTotalMb > 0
      ? Math.min(100, (source.ionUsedMb / source.ionTotalMb) * 100)
      : null;
  const peakPct =
    source && source.ionPeakMb !== null && source.ionTotalMb !== null && source.ionTotalMb > 0
      ? Math.min(100, (source.ionPeakMb / source.ionTotalMb) * 100)
      : null;
  const vbPct =
    source && source.vbPoolUsedMb !== null && source.vbPoolTotalMb !== null && source.vbPoolTotalMb > 0
      ? Math.min(100, (source.vbPoolUsedMb / source.vbPoolTotalMb) * 100)
      : null;
  const headroom =
    source && source.ionTotalMb !== null && source.ionUsedMb !== null
      ? Math.max(0, source.ionTotalMb - source.ionUsedMb)
      : null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#E9E8E2] flex flex-col gap-5">
      <div className="border-b border-[#CBCAC2] pb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-[#1E201D]">
            ION Carveout Heap & Video Buffer Pools
          </h2>
          <p className="text-[12px] text-[#5B5D58] mt-0.5">
            {source
              ? `${source.label} · /sys/kernel/debug/ion/cvi_carveout_heap_dump/summary & /proc/cvitek/vb`
              : 'Read directly from Milk-V Duo S kernel debugfs/procfs over SSH'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {source && (
            <span className="font-mono text-[12px] text-[#2F312D] tabular-nums">
              Carveout: {fmt(source.ionUsedMb)} / {fmt(source.ionTotalMb, 0, ' MB')}
              {usedPct !== null ? ` (${usedPct.toFixed(1)}%)` : ''}
            </span>
          )}
          <button
            type="button"
            disabled={loading || !target}
            onClick={handleRefreshLive}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DFF456] hover:bg-[#D3E949] border border-[#9BAE23] text-[12px] font-semibold text-[#1B1D14] disabled:opacity-55 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Reading...' : 'Refresh Live Telemetry'}</span>
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="text-[12px] text-[#6E2620] bg-[#F4E1DF] border border-[#D8B4AF] rounded-md px-3 py-2 break-words">
          {errMsg}
        </div>
      )}

      {!source ? (
        <div className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-6 max-w-2xl text-[12.5px] text-[#4B4D48] space-y-2">
          <p className="font-semibold text-[#1E201D]">No ION / VB snapshot loaded yet.</p>
          <p>
            Click <strong>Refresh Live Telemetry</strong> to read real heap dumps directly from{' '}
            <code className="font-mono text-[11.5px]">{target ? `${target.sshUser}@${target.sshHost}:${target.sshPort}` : 'your target board'}</code>,
            or run a capture session.
          </p>
        </div>
      ) : (
        <>
          {/* Heap Capacity Bars */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-4 space-y-3">
              <div className="flex items-baseline justify-between">
                <h3 className="text-[13px] font-semibold text-[#1E201D]">
                  cvi_carveout_heap Utilization
                </h3>
                <span className="font-mono text-[12px] text-[#3A3C38] tabular-nums">
                  Fragmentation: {fmt(source.ionFragmentationPct, 1, '%')}
                </span>
              </div>
              <div className="relative h-6 w-full bg-[#D9D8D1] rounded-[4px] overflow-hidden border border-[#BDBCB4]">
                {usedPct !== null && (
                  <div
                    className="h-full bg-[#8D9FB1]"
                    style={{ width: `${usedPct}%` }}
                  />
                )}
                {peakPct !== null && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 border-r-2 border-dashed border-[#2A2C28]"
                    style={{ left: `${peakPct}%` }}
                    title={`Peak alloc: ${fmt(source.ionPeakMb, 1, ' MB')}`}
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-[11.5px] text-[#4E504B] tabular-nums">
                <span>Current: {fmt(source.ionUsedMb, 1, ' MB')}</span>
                <span>Peak: {fmt(source.ionPeakMb, 1, ' MB')}</span>
                <span>Headroom: {fmt(headroom, 1, ' MB')}</span>
              </div>
            </div>

            <div className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-4 space-y-3">
              <div className="flex items-baseline justify-between">
                <h3 className="text-[13px] font-semibold text-[#1E201D]">
                  MMF Video Buffer (VB) Pools
                </h3>
                <span className="font-mono text-[12px] text-[#3A3C38] tabular-nums">
                  {source.vbPoolCount} parsed pools
                </span>
              </div>
              <div className="h-6 w-full bg-[#D9D8D1] rounded-[4px] overflow-hidden border border-[#BDBCB4]">
                {vbPct !== null && (
                  <div
                    className="h-full bg-[#DCF250] border-r border-[#91A322]"
                    style={{ width: `${vbPct}%` }}
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-[11.5px] text-[#4E504B] tabular-nums">
                <span>In-flight Buffers: {fmt(source.vbPoolUsedMb, 1, ' MB')}</span>
                <span>Reserved: {fmt(source.vbPoolTotalMb, 1, ' MB')}</span>
              </div>
            </div>
          </div>

          {/* Allocation Table */}
          <div className="border-t border-[#C6C5BD] pt-4">
            <h3 className="text-[13px] font-semibold text-[#1E201D] mb-2">
              Parsed ION Buffer Allocations
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="border-b border-[#C6C5BD] text-[#3F413D]">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Client / Buffer</th>
                    <th className="py-2 pr-3 font-semibold">Pool</th>
                    <th className="py-2 pr-3 font-semibold">Phys Address</th>
                    <th className="py-2 pr-3 font-semibold text-right">Used / Size</th>
                    <th className="py-2 pr-3 font-semibold text-right">Peak</th>
                    <th className="py-2 pr-3 font-semibold text-right">Blocks</th>
                    <th className="py-2 font-semibold text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5D4CC]">
                  {source.ionHeaps.map((heap, idx) => (
                    <tr key={`${heap.name}-${idx}`} className="hover:bg-[#E1E0D9] transition-colors">
                      <td className="py-2 pr-3 font-mono text-[#1E201D]">{heap.name}</td>
                      <td className="py-2 pr-3 text-[#4B4D48]">{heap.pool}</td>
                      <td className="py-2 pr-3 font-mono text-[#353733] tabular-nums">{heap.physAddr}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {heap.usedMb.toFixed(1)} / {heap.sizeMb.toFixed(1)} MB
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{heap.peakMb.toFixed(1)} MB</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{heap.allocs}</td>
                      <td className="py-2 text-right text-[#353733]">{heap.status}</td>
                    </tr>
                  ))}
                  {source.ionHeaps.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[#5B5D58]">
                        No structured allocation rows parsed from raw ION summary. Inspect raw dump below.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Raw Kernel Dumps */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 border-t border-[#C6C5BD] pt-4">
            <div>
              <h3 className="text-[12.5px] font-semibold text-[#1E201D] mb-2">
                /sys/kernel/debug/ion/cvi_carveout_heap_dump/summary
              </h3>
              <pre className="bg-[#282A27] text-[#E6E7E1] font-mono text-[11px] leading-[1.55] p-3.5 rounded-lg overflow-x-auto border border-[#444743] whitespace-pre-wrap">
                {source.ionSummaryRaw?.trim() || '(empty — not readable or unavailable on target)'}
              </pre>
            </div>
            <div>
              <h3 className="text-[12.5px] font-semibold text-[#1E201D] mb-2">
                /proc/cvitek/vb
              </h3>
              <pre className="bg-[#282A27] text-[#E6E7E1] font-mono text-[11px] leading-[1.55] p-3.5 rounded-lg overflow-x-auto border border-[#444743] whitespace-pre-wrap">
                {source.vbRaw?.trim() || '(empty — not readable or unavailable on target)'}
              </pre>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
