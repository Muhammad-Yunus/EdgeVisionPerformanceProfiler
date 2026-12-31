import type { TraceSessionDetail, TraceSessionSummary } from '../../../shared/types';

interface TpuPmuCountersViewProps {
  session: TraceSessionDetail;
  allSessions: TraceSessionSummary[];
  onSelectSession: (id: number) => void;
}

function fmt(value: number | null | undefined, digits = 1, suffix = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}${suffix}`;
}

export function TpuPmuCountersView({
  session,
  allSessions,
  onSelectSession,
}: TpuPmuCountersViewProps) {
  const c = session.countersDetail;
  const hasSplitDdr = session.ddrReadMb !== null && session.ddrWriteMb !== null;
  const hasCombinedDdr = !hasSplitDdr && (session.ddrReadMb !== null || session.ddrWriteMb !== null);
  const totalDdrMb =
    hasSplitDdr || hasCombinedDdr
      ? (session.ddrReadMb ?? 0) + (session.ddrWriteMb ?? 0)
      : null;
  const readSharePct =
    hasSplitDdr && totalDdrMb !== null && totalDdrMb > 0
      ? ((session.ddrReadMb ?? 0) / totalDdrMb) * 100
      : null;

  const hasTiuTdmaPct = c.tiuActivePct !== null && c.tdmaActivePct !== null;
  const hasBwRatio =
    c.ddrPeakBwGbps !== null &&
    c.theoreticalMaxBwGbps !== null &&
    c.theoreticalMaxBwGbps > 0;
  const bwUtilPct = hasBwRatio
    ? Math.min(100, ((c.ddrPeakBwGbps ?? 0) / (c.theoreticalMaxBwGbps ?? 1)) * 100)
    : null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#E9E8E2] flex flex-col gap-5">
      {/* Section Header */}
      <div className="border-b border-[#CBCAC2] pb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-[#1E201D]">
            TPU PMU Hardware Counters ({c.pmuEnabled ? 'TPU_ENABLE_PMU=1' : 'PMU Disabled'})
          </h2>
          <p className="text-[12px] text-[#5B5D58] mt-0.5">
            Real target telemetry for {session.recordLabel} · Unreported counters display as —
          </p>
        </div>
        <span className="font-mono text-[12px] text-[#2F312D] tabular-nums">
          TPU Clock: {fmt(session.tpuFreqMhz, 0, ' MHz')} · Total Cycles: {fmt(session.tpuCycles, 1, 'M')}
        </span>
      </div>

      {/* Primary Ratio Visuals — clean hairline-bordered 2-column split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-[13px] font-semibold text-[#1E201D]">
              TIU Compute vs TDMA Data Movement
            </h3>
            <span className="font-mono text-[12px] font-semibold text-[#1E201D] tabular-nums">
              {session.tpuMs !== null ? `${session.tpuMs.toFixed(2)} ms total` : '—'}
              {hasTiuTdmaPct && (c.tiuActivePct ?? 0) + (c.tdmaActivePct ?? 0) > 100.5
                ? ` · ${((c.tiuActivePct ?? 0) + (c.tdmaActivePct ?? 0)).toFixed(1)}% overlap`
                : ''}
            </span>
          </div>

          {hasTiuTdmaPct ? (
            <div className="h-8 w-full flex rounded-[4px] overflow-hidden border border-[#B0B2A8]">
              <div
                className="bg-[#DCF250] border-r border-[#93A623] flex items-center justify-center font-mono text-[11px] font-semibold text-[#1E2017] tabular-nums truncate px-1"
                style={{ width: `${Math.max(0, Math.min(100, c.tiuActivePct ?? 0))}%` }}
              >
                TIU {c.tiuActivePct?.toFixed(1)}%
              </div>
              <div
                className="bg-[#BDCBD9] flex items-center justify-center font-mono text-[11px] font-semibold text-[#1A2026] tabular-nums truncate px-1"
                style={{ width: `${Math.max(0, Math.min(100, c.tdmaActivePct ?? 0))}%` }}
              >
                TDMA {c.tdmaActivePct?.toFixed(1)}%
              </div>
            </div>
          ) : (
            <div className="h-8 w-full flex items-center justify-center rounded-[4px] border border-dashed border-[#B0B2A8] bg-[#E3E2DB] text-[11.5px] text-[#5B5D58]">
              Not reported in /proc/tpu/usage_profiling or [EV_TRACE]
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 pt-1 text-[12px] tabular-nums">
            <div>
              <p className="text-[#5B5D58]">TIU Active Time / Cycles</p>
              <p className="font-mono font-semibold text-[#1E201D] mt-0.5">
                {fmt(session.tiuMs, 2, ' ms')} ·{' '}
                {c.tiuCycles !== null ? `${(c.tiuCycles / 1_000_000).toFixed(2)}M cyc` : '—'}
              </p>
            </div>
            <div>
              <p className="text-[#5B5D58]">TDMA Active Time / Cycles</p>
              <p className="font-mono font-semibold text-[#1E201D] mt-0.5">
                {fmt(session.tdmaMs, 2, ' ms')} ·{' '}
                {c.tdmaCycles !== null ? `${(c.tdmaCycles / 1_000_000).toFixed(2)}M cyc` : '—'}
              </p>
            </div>
          </div>
        </div>

        <div className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-[13px] font-semibold text-[#1E201D]">
              DDR Traffic & Measured Bandwidth
            </h3>
            <span className="font-mono text-[12px] font-semibold text-[#1E201D] tabular-nums">
              {totalDdrMb !== null ? `${totalDdrMb.toFixed(1)} MB / frame` : '—'}
            </span>
          </div>

          {readSharePct !== null ? (
            <div className="h-8 w-full flex rounded-[4px] overflow-hidden border border-[#B0B2A8]">
              <div
                className="bg-[#94A6B8] border-r border-[#7A8C9E] flex items-center justify-center font-mono text-[11px] font-semibold text-white tabular-nums truncate px-1"
                style={{ width: `${readSharePct}%` }}
              >
                Read {fmt(session.ddrReadMb, 1, ' MB')}
              </div>
              <div
                className="bg-[#CFD4D8] flex items-center justify-center font-mono text-[11px] font-semibold text-[#1E201D] tabular-nums truncate px-1"
                style={{ width: `${100 - readSharePct}%` }}
              >
                Write {fmt(session.ddrWriteMb, 1, ' MB')}
              </div>
            </div>
          ) : hasCombinedDdr && totalDdrMb !== null ? (
            <div className="h-8 w-full flex rounded-[4px] overflow-hidden border border-[#B0B2A8]">
              <div
                className="bg-[#94A6B8] flex items-center justify-center font-mono text-[11px] font-semibold text-white tabular-nums truncate px-2 w-full"
              >
                Combined Traffic {totalDdrMb.toFixed(2)} MB (R/W split not reported)
              </div>
            </div>
          ) : (
            <div className="h-8 w-full flex items-center justify-center rounded-[4px] border border-dashed border-[#B0B2A8] bg-[#E3E2DB] text-[11.5px] text-[#5B5D58]">
              DDR Read/Write byte counters not reported by target
            </div>
          )}

          <div className="space-y-1.5 pt-1 text-[12px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5B5D58]">
                Peak DDR BW{c.theoreticalMaxBwGbps !== null ? ` vs max (${c.theoreticalMaxBwGbps.toFixed(1)} GB/s)` : ''}
              </span>
              <span className="font-mono font-semibold text-[#1E201D]">
                {fmt(c.ddrPeakBwGbps, 2, ' GB/s')}
                {bwUtilPct !== null ? ` (${bwUtilPct.toFixed(0)}%)` : ''}
              </span>
            </div>
            <div className="h-2 w-full bg-[#DAD9D2] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#5C666E]"
                style={{ width: `${bwUtilPct ?? 0}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Run-to-Run Historical Comparison Table */}
      <div className="border-t border-[#C6C5BD] pt-4">
        <h3 className="text-[13px] font-semibold text-[#1E201D] mb-2">
          Historical Run-to-Run PMU Comparison (SQLite)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="border-b border-[#C6C5BD] text-[#3F413D]">
              <tr>
                <th className="py-2 pr-3 font-semibold">Record</th>
                <th className="py-2 pr-3 font-semibold">Board / Core</th>
                <th className="py-2 pr-3 font-semibold">Model</th>
                <th className="py-2 pr-3 font-semibold text-right">FPS</th>
                <th className="py-2 pr-3 font-semibold text-right">Frame</th>
                <th className="py-2 pr-3 font-semibold text-right">TIU / TDMA</th>
                <th className="py-2 pr-3 font-semibold text-right">DDR Total</th>
                <th className="py-2 font-semibold text-right">ION Mem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D5D4CC]">
              {allSessions.map((s) => {
                const isActive = s.id === session.id;
                const sDdr =
                  s.ddrReadMb !== null && s.ddrWriteMb !== null
                    ? `${(s.ddrReadMb + s.ddrWriteMb).toFixed(1)} MB`
                    : s.ddrReadMb !== null
                      ? `${s.ddrReadMb.toFixed(1)} MB`
                      : s.ddrWriteMb !== null
                        ? `${s.ddrWriteMb.toFixed(1)} MB`
                        : '—';
                return (
                  <tr
                    key={s.id}
                    onClick={() => onSelectSession(s.id)}
                    className={`cursor-pointer transition-colors ${
                      isActive ? 'bg-[#DFF456]/35 font-medium' : 'hover:bg-[#E1E0D9]'
                    }`}
                  >
                    <td className="py-2 pr-3 font-mono text-[#1E201D] whitespace-nowrap">
                      {s.recordLabel}
                    </td>
                    <td className="py-2 pr-3 text-[#4B4D48] whitespace-nowrap">
                      {s.targetCoreArch || '—'}
                    </td>
                    <td className="py-2 pr-3 text-[#353733] whitespace-nowrap">
                      {s.modelName || '—'}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {fmt(s.fps, 1)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {fmt(s.avgFrameMs, 1, ' ms')}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {fmt(s.tiuMs, 1)} / {fmt(s.tdmaMs, 1)} ms
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {sDdr}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {fmt(s.ionMemMb, 1, ' MB')}
                    </td>
                  </tr>
                );
              })}
              {allSessions.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-[#5B5D58]">
                    No captured sessions recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Raw PMU Text Output */}
      <div className="border-t border-[#C6C5BD] pt-4">
        <h3 className="text-[13px] font-semibold text-[#1E201D] mb-2">
          Raw /proc/tpu/usage_profiling Readout
        </h3>
        <pre className="bg-[#282A27] text-[#E6E7E1] font-mono text-[11.5px] leading-[1.55] p-4 rounded-lg overflow-x-auto border border-[#444743] whitespace-pre-wrap">
          {c.tpuUsageRaw?.trim() || '(empty — /proc/tpu/usage_profiling returned no output on target)'}
        </pre>
      </div>
    </div>
  );
}
