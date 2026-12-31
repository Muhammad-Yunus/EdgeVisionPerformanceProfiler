import { useState, useMemo, useRef, useCallback } from 'react';
import { ChevronDown, ChevronRight, ArrowUpDown, RotateCcw } from 'lucide-react';
import type {
  TraceSessionDetail,
  TimelineSpan,
  CounterPoint,
} from '../../../shared/types';

interface TraceTimelineViewProps {
  session: TraceSessionDetail;
  zoomRange: [number, number];
  onZoomChange: (range: [number, number]) => void;
}

type OpSortKey = 'operatorName' | 'opType' | 'macs' | 'tensorMemMb';

export function TraceTimelineView({
  session,
  zoomRange,
  onZoomChange,
}: TraceTimelineViewProps) {
  const { timeline } = session;
  const hasTimeline = timeline.durationMs > 0;
  const [cursorMs, setCursorMs] = useState<number>(timeline.cursorDefaultMs);
  const [selectedSpan, setSelectedSpan] = useState<TimelineSpan | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sortKey, setSortKey] = useState<OpSortKey>('macs');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const timelineAreaRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef<'cursor' | 'pan' | null>(null);
  const panOriginRef = useRef<{ x: number; start: number; end: number }>({
    x: 0,
    start: 0,
    end: Math.max(1, timeline.durationMs),
  });

  const [viewStart, viewEnd] = zoomRange;
  const viewSpan = Math.max(0.5, viewEnd - viewStart);

  const pct = useCallback(
    (tMs: number) => ((tMs - viewStart) / viewSpan) * 100,
    [viewStart, viewSpan]
  );

  const msFromClientX = useCallback(
    (clientX: number) => {
      const rect = timelineAreaRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return viewStart;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Number((viewStart + ratio * viewSpan).toFixed(2));
    },
    [viewStart, viewSpan]
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!timelineAreaRef.current || !hasTimeline) return;
    e.preventDefault();
    const anchorMs = msFromClientX(e.clientX);
    const factor = e.deltaY > 0 ? 1.18 : 0.84;
    const nextSpan = Math.max(1, Math.min(timeline.durationMs, viewSpan * factor));
    const anchorRatio = (anchorMs - viewStart) / viewSpan;
    let nextStart = anchorMs - anchorRatio * nextSpan;
    let nextEnd = nextStart + nextSpan;
    if (nextStart < 0) {
      nextStart = 0;
      nextEnd = nextSpan;
    }
    if (nextEnd > timeline.durationMs) {
      nextEnd = timeline.durationMs;
      nextStart = Math.max(0, nextEnd - nextSpan);
    }
    onZoomChange([Number(nextStart.toFixed(2)), Number(nextEnd.toFixed(2))]);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !hasTimeline) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.shiftKey) {
      isDraggingRef.current = 'pan';
      panOriginRef.current = { x: e.clientX, start: viewStart, end: viewEnd };
    } else {
      isDraggingRef.current = 'cursor';
      setCursorMs(msFromClientX(e.clientX));
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !timelineAreaRef.current) return;
    if (isDraggingRef.current === 'cursor') {
      setCursorMs(msFromClientX(e.clientX));
    } else {
      const dx = e.clientX - panOriginRef.current.x;
      const dt = -(dx / timelineAreaRef.current.clientWidth) * (panOriginRef.current.end - panOriginRef.current.start);
      const span = panOriginRef.current.end - panOriginRef.current.start;
      let nextStart = panOriginRef.current.start + dt;
      let nextEnd = nextStart + span;
      if (nextStart < 0) {
        nextStart = 0;
        nextEnd = span;
      }
      if (nextEnd > timeline.durationMs) {
        nextEnd = timeline.durationMs;
        nextStart = Math.max(0, nextEnd - span);
      }
      onZoomChange([Number(nextStart.toFixed(2)), Number(nextEnd.toFixed(2))]);
    }
  };

  const handlePointerUp = () => {
    isDraggingRef.current = null;
  };

  const toggleGroup = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const majorStep = viewSpan <= 8 ? 1 : viewSpan <= 16 ? 2.5 : viewSpan <= 40 ? 5 : 10;
  const minorStep = majorStep / 10;
  const majorTicks = useMemo(() => {
    if (!hasTimeline) return [];
    const arr: number[] = [];
    const first = Math.ceil(viewStart / majorStep) * majorStep;
    for (let t = first; t <= viewEnd + 0.001; t += majorStep) {
      arr.push(Number(t.toFixed(2)));
    }
    return arr;
  }, [hasTimeline, viewStart, viewEnd, majorStep]);

  const minorTicks = useMemo(() => {
    if (!hasTimeline) return [];
    const arr: number[] = [];
    const first = Math.ceil(viewStart / minorStep) * minorStep;
    for (let t = first; t <= viewEnd + 0.001; t += minorStep) {
      arr.push(Number(t.toFixed(2)));
    }
    return arr;
  }, [hasTimeline, viewStart, viewEnd, minorStep]);

  const mmfSpans = timeline.spans.filter((s) => s.track === 'mmf');
  const preSpans = timeline.spans.filter((s) => s.track === 'cpu_pre');
  const tiuSpans = timeline.spans.filter((s) => s.track === 'tpu_tiu');
  const tdmaSpans = timeline.spans.filter((s) => s.track === 'tpu_tdma');
  const postSpans = timeline.spans.filter((s) => s.track === 'cpu_post');

  const hasTpuWindow =
    timeline.tpuWindowStartMs !== null &&
    timeline.tpuWindowEndMs !== null &&
    timeline.tpuWindowEndMs > timeline.tpuWindowStartMs;
  const tpuBandLeft = hasTpuWindow ? Math.max(0, pct(timeline.tpuWindowStartMs!)) : 0;
  const tpuBandRight = hasTpuWindow ? Math.min(100, pct(timeline.tpuWindowEndMs!)) : 0;
  const tpuBandWidth = Math.max(0, tpuBandRight - tpuBandLeft);
  const cursorPct = hasTimeline ? pct(cursorMs) : -1;

  const activeCounter = useMemo(() => {
    const pts = timeline.counters;
    if (pts.length === 0) return null;
    return pts.reduce((best, cur) =>
      Math.abs(cur.tMs - cursorMs) < Math.abs(best.tMs - cursorMs) ? cur : best
    );
  }, [timeline.counters, cursorMs]);

  const sortedOps = useMemo(() => {
    const copy = [...session.operators];
    copy.sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'operatorName' || sortKey === 'opType') {
        return a[sortKey].localeCompare(b[sortKey]) * mul;
      }
      return (a[sortKey] - b[sortKey]) * mul;
    });
    return copy;
  }, [session.operators, sortKey, sortDir]);

  const handleSort = (key: OpSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'operatorName' || key === 'opType' ? 'asc' : 'desc');
    }
  };

  const tiuPct =
    session.tiuMs != null && session.tpuMs != null && session.tpuMs > 0
      ? `${((session.tiuMs / session.tpuMs) * 100).toFixed(1)}%`
      : null;
  const tdmaPct =
    session.tdmaMs != null && session.tpuMs != null && session.tpuMs > 0
      ? `${((session.tdmaMs / session.tpuMs) * 100).toFixed(1)}%`
      : null;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#E9E8E2]">
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden border-b border-[#C6C5BD] flex flex-col">
        <div className="relative flex flex-1">
          {/* Left Labels Column */}
          <div className="w-[218px] xl:w-[228px] shrink-0 bg-[#E4E3DC] border-r border-[#C6C5BD] flex flex-col z-10">
            <div className="h-[52px] border-b border-[#CBCAC2] shrink-0 flex items-end pb-1.5 px-2.5 text-[10px] text-[#5B5D58] truncate">
              {timeline.instrumentationSource}
            </div>

            <button
              type="button"
              onClick={() => toggleGroup('mmf')}
              className="h-[32px] px-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#1E201D] border-b border-[#D2D1C9] hover:bg-[#DBD9D1] text-left cursor-pointer"
            >
              {collapsed.mmf ? <ChevronRight className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" />}
              <span className="truncate">Sophgo MMF (VI → VPSS)</span>
            </button>
            {!collapsed.mmf && (
              <div className="h-[34px] pl-7 pr-2 flex items-center text-[11.5px] text-[#353733] border-b border-[#D2D1C9]">
                <span className="truncate">VB Capture Stream</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => toggleGroup('cpu_pre')}
              className="h-[38px] px-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#1E201D] border-b border-[#D2D1C9] hover:bg-[#DBD9D1] text-left cursor-pointer"
            >
              {collapsed.cpu_pre ? <ChevronRight className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" />}
              <span className="truncate">CPU Thread #0 (Pre-proc)</span>
            </button>

            <button
              type="button"
              onClick={() => toggleGroup('tpu')}
              className="h-[30px] px-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#1E201D] border-b border-[#D2D1C9] hover:bg-[#DBD9D1] text-left cursor-pointer"
            >
              {collapsed.tpu ? <ChevronRight className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" />}
              <span className="truncate">TPU Hardware (TIU + TDMA)</span>
            </button>
            {!collapsed.tpu && (
              <div className="h-[74px] border-b border-[#D2D1C9] flex flex-col justify-around pl-7 pr-2 text-[11px] text-[#5B5D58]">
                <span>TIU Engine</span>
                <span>TDMA DMA</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => toggleGroup('cpu_post')}
              className="h-[36px] px-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#1E201D] border-b border-[#D2D1C9] hover:bg-[#DBD9D1] text-left cursor-pointer"
            >
              {collapsed.cpu_post ? <ChevronRight className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" />}
              <span className="truncate">CPU Thread #1 (Post-proc)</span>
            </button>

            <button
              type="button"
              onClick={() => toggleGroup('counters')}
              className="h-[30px] px-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#1E201D] border-b border-[#D2D1C9] hover:bg-[#DBD9D1] text-left cursor-pointer"
            >
              {collapsed.counters ? <ChevronRight className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-[#5B5D58] shrink-0" />}
              <span className="truncate">HW Counters & ION Mem</span>
            </button>
            {!collapsed.counters && (
              <div className="flex flex-col flex-1 min-h-[108px]">
                <div className="h-[36px] pl-7 pr-2 flex items-center text-[11px] text-[#2F312D] border-b border-[#D5D4CC] tabular-nums">
                  TPU Core Util % ({activeCounter?.tpuUtilPct != null ? `${activeCounter.tpuUtilPct}%` : '—'})
                </div>
                <div className="h-[36px] pl-7 pr-2 flex items-center text-[11px] text-[#2F312D] border-b border-[#D5D4CC] tabular-nums">
                  ION Carveout ({activeCounter?.ionAllocMb != null ? `${activeCounter.ionAllocMb.toFixed(1)} MB` : session.ionMemMb != null ? `${session.ionMemMb.toFixed(1)} MB` : '—'})
                </div>
                <div className="h-[36px] pl-7 pr-2 flex items-center text-[11px] text-[#2F312D] tabular-nums">
                  DDR Bandwidth ({activeCounter?.ddrBwGbps != null ? `${activeCounter.ddrBwGbps.toFixed(2)} GB/s` : '—'})
                </div>
              </div>
            )}
          </div>

          {/* Right Synchronized Time Canvas */}
          <div className="flex-1 min-w-0 bg-[#ECEBE5] px-4 overflow-hidden flex flex-col">
            <div
              ref={timelineAreaRef}
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative flex-1 min-w-0 cursor-crosshair flex flex-col"
            >
              <div className="absolute inset-0 pointer-events-none z-0">
                {majorTicks.map((tick) => (
                  <div
                    key={tick}
                    className="absolute inset-y-0 border-l border-[#D5D4CC]"
                    style={{ left: `${pct(tick)}%` }}
                  />
                ))}
              </div>

              {tpuBandWidth > 0 && (
                <div
                  aria-hidden="true"
                  className="absolute top-[52px] bottom-0 pointer-events-none z-[1]"
                  style={{
                    left: `${tpuBandLeft}%`,
                    width: `${tpuBandWidth}%`,
                    background: 'rgba(220, 240, 92, 0.22)',
                    borderLeft: '1px solid rgba(167, 189, 41, 0.72)',
                    borderRight: '1px solid rgba(167, 189, 41, 0.72)',
                  }}
                />
              )}

              {/* Time Ruler */}
              <div className="relative h-[52px] border-b border-[#CBCAC2] shrink-0 z-10 bg-[#ECEBE5]/85">
                {!hasTimeline ? (
                  <div className="h-full flex items-center text-[11.5px] text-[#6A6C66]">
                    No stage or PMU timing window was emitted by this binary run.
                  </div>
                ) : (
                  <>
                    {minorTicks.map((t) => (
                      <div
                        key={`mn-${t}`}
                        className="absolute top-[20px] h-[6px] border-l border-[#BAB9B1]"
                        style={{ left: `${pct(t)}%` }}
                      />
                    ))}
                    {majorTicks.map((t) => {
                      const left = pct(t);
                      const labelTransform =
                        left < 4 ? 'translateX(0)' : left > 96 ? 'translateX(-100%)' : 'translateX(-50%)';
                      return (
                        <div key={`mj-${t}`} className="absolute top-0 h-[27px]" style={{ left: `${left}%` }}>
                          <div className="h-[11px] top-[16px] relative border-l border-[#8D8D86]" />
                          <span
                            className="font-mono text-[10.5px] font-medium text-[#2F312D] whitespace-nowrap block relative -top-[10px] tabular-nums"
                            style={{ transform: labelTransform }}
                          >
                            {t.toFixed(1)} ms
                          </span>
                        </div>
                      );
                    })}
                    {tpuBandWidth > 0 && (
                      <div
                        className="absolute bottom-[1px] h-[23px] bg-[#DFF456] border border-[#A7BD29] flex items-center justify-between px-2 text-[11px] font-medium text-[#1F211B] overflow-hidden"
                        style={{ left: `${tpuBandLeft}%`, width: `${tpuBandWidth}%` }}
                      >
                        <span className="font-mono text-[10px] tabular-nums shrink-0">
                          {timeline.tpuWindowStartMs!.toFixed(1)} ms
                        </span>
                        <span className="font-semibold truncate px-2">
                          CVI_NN_Forward · TPU Execution [{session.tpuMs?.toFixed(1)} ms]
                        </span>
                        <span className="font-mono text-[10px] tabular-nums shrink-0">
                          {timeline.tpuWindowEndMs!.toFixed(1)} ms
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Track 1: MMF */}
              <div className="relative h-[32px] border-b border-[#D2D1C9] z-10" />
              {!collapsed.mmf && (
                <div className="relative h-[34px] border-b border-[#D2D1C9] z-10 flex items-center">
                  {mmfSpans.length === 0 ? (
                    <span className="text-[10.5px] text-[#7A7C76] px-1">No [EV_TRACE] MMF span reported</span>
                  ) : (
                    mmfSpans.map((sp) => (
                      <TimelineBar
                        key={sp.id}
                        span={sp}
                        pct={pct}
                        selected={selectedSpan?.id === sp.id}
                        onSelect={setSelectedSpan}
                        className="top-[4px] h-[26px] bg-[#D1D4D8] border-[#B2B6BC] text-[#1D1F1C]"
                      />
                    ))
                  )}
                </div>
              )}

              {/* Track 2: CPU Pre-proc */}
              <div className="relative h-[38px] border-b border-[#D2D1C9] z-10 flex items-center">
                {!collapsed.cpu_pre &&
                  (preSpans.length === 0 ? (
                    <span className="text-[10.5px] text-[#7A7C76] px-1">No [EV_TRACE] cpu_pre spans reported</span>
                  ) : (
                    preSpans.map((sp) => (
                      <TimelineBar
                        key={sp.id}
                        span={sp}
                        pct={pct}
                        selected={selectedSpan?.id === sp.id}
                        onSelect={setSelectedSpan}
                        className="top-[6px] h-[26px] bg-[#D1D4D8] border-[#B2B6BC] text-[#1D1F1C]"
                      />
                    ))
                  ))}
              </div>

              {/* Track 3: TPU Hardware */}
              <div className="relative h-[30px] border-b border-[#D2D1C9] z-10" />
              {!collapsed.tpu && (
                <div className="relative h-[74px] border-b border-[#D2D1C9] z-10 flex items-center">
                  {tiuSpans.length === 0 && tdmaSpans.length === 0 ? (
                    <span className="text-[10.5px] text-[#7A7C76] px-1">
                      Enable TPU_ENABLE_PMU=1 on target binary to record real TIU/TDMA durations
                    </span>
                  ) : (
                    <>
                      {tiuSpans.map((sp) => (
                        <TimelineBar
                          key={sp.id}
                          span={sp}
                          pct={pct}
                          selected={selectedSpan?.id === sp.id}
                          onSelect={setSelectedSpan}
                          className="top-[7px] h-[28px] bg-[#DCF250] border-[#8FA122] text-[#1B1D16]"
                        />
                      ))}
                      {tdmaSpans.map((sp) => (
                        <TimelineBar
                          key={sp.id}
                          span={sp}
                          pct={pct}
                          selected={selectedSpan?.id === sp.id}
                          onSelect={setSelectedSpan}
                          className="top-[40px] h-[28px] bg-[#BDCBD9] border-[#96A9BC] text-[#1A1F24]"
                        />
                      ))}
                    </>
                  )}
                </div>
              )}

              {/* Track 4: CPU Post-proc */}
              <div className="relative h-[36px] border-b border-[#D2D1C9] z-10 flex items-center">
                {!collapsed.cpu_post &&
                  (postSpans.length === 0 ? (
                    <span className="text-[10.5px] text-[#7A7C76] px-1">No [EV_TRACE] cpu_post spans reported</span>
                  ) : (
                    postSpans.map((sp) => (
                      <TimelineBar
                        key={sp.id}
                        span={sp}
                        pct={pct}
                        selected={selectedSpan?.id === sp.id}
                        onSelect={setSelectedSpan}
                        className="top-[5px] h-[26px] bg-[#D1D4D8] border-[#B2B6BC] text-[#1D1F1C]"
                      />
                    ))
                  ))}
              </div>

              {/* Track 5: Sparklines */}
              <div className="relative h-[30px] border-b border-[#D2D1C9] z-10" />
              {!collapsed.counters && (
                <div className="relative flex flex-col flex-1 min-h-[108px] z-10">
                  <CounterRow
                    points={timeline.counters}
                    viewStart={viewStart}
                    viewEnd={viewEnd}
                    maxVal={100}
                    accessor={(c) => c.tpuUtilPct}
                    stroke="#6B7175"
                    fill="rgba(107,113,117,0.08)"
                    emptyLabel="No sampled TPU utilization series emitted"
                  />
                  <CounterRow
                    points={timeline.counters}
                    viewStart={viewStart}
                    viewEnd={viewEnd}
                    maxVal={Math.max(16, session.countersDetail.ionTotalMb ?? 128)}
                    accessor={(c) => c.ionAllocMb}
                    stroke="#8B99A8"
                    fill="rgba(139,153,168,0.14)"
                    emptyLabel={
                      session.ionMemMb != null
                        ? `Single snapshot from debugfs: ${session.ionMemMb.toFixed(2)} MB`
                        : 'No ION time-series samples emitted'
                    }
                  />
                  <CounterRow
                    points={timeline.counters}
                    viewStart={viewStart}
                    viewEnd={viewEnd}
                    maxVal={Math.max(1, session.countersDetail.ddrPeakBwGbps ?? 6.4)}
                    accessor={(c) => c.ddrBwGbps}
                    stroke="#9AA0A3"
                    fill="rgba(154,160,163,0.12)"
                    emptyLabel="No DDR bandwidth time-series samples emitted"
                    borderBottom={false}
                  />
                </div>
              )}

              {hasTimeline && cursorPct >= 0 && cursorPct <= 100 && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 z-20 pointer-events-none"
                  style={{ left: `${cursorPct}%` }}
                >
                  <div className="relative -translate-x-1/2 mt-[12px] px-1.5 py-[1px] rounded-[3px] bg-[#2D302D] text-[#F5F5F0] font-mono text-[10px] font-medium whitespace-nowrap tabular-nums shadow-sm">
                    {cursorMs.toFixed(1)} ms
                  </div>
                  <div className="w-px h-full bg-[#242624]" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Split 2-Column Inspector Panel */}
      <div className="h-[208px] shrink-0 grid grid-cols-1 lg:grid-cols-2 bg-[#E9E8E2] border-t border-[#C8C7BF]">
        <div className="px-5 py-3 border-b lg:border-b-0 lg:border-r border-[#C8C7BF] flex flex-col min-w-0 justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-[13px] font-semibold text-[#1E201D] truncate">
                {selectedSpan
                  ? `Selection Details · ${selectedSpan.label}`
                  : 'Selection Details · CVI_NN_Forward [TPU PMU Summary]'}
              </h2>
              {selectedSpan && (
                <button
                  type="button"
                  onClick={() => setSelectedSpan(null)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#4E504B] hover:text-[#1E201D] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {!selectedSpan ? (
              <div className="space-y-1.5 text-[12.5px] leading-[1.4] text-[#242623]">
                <p>
                  <span className="font-semibold">Operator Graph:</span>{' '}
                  <span>{session.model ? session.model.name : 'Not linked'}</span>
                </p>
                <p className="tabular-nums">
                  <span className="font-semibold">TIU Active:</span>{' '}
                  {session.tiuMs != null ? `${session.tiuMs.toFixed(2)} ms${tiuPct ? ` (${tiuPct})` : ''}` : '—'}
                  <span className="mx-2 text-[#8C8E88]">|</span>
                  <span className="font-semibold">TDMA:</span>{' '}
                  {session.tdmaMs != null ? `${session.tdmaMs.toFixed(2)} ms${tdmaPct ? ` (${tdmaPct})` : ''}` : '—'}
                </p>
                <p className="tabular-nums">
                  <span className="font-semibold">TPU Cycles:</span>{' '}
                  {session.tpuCycles != null ? `${session.tpuCycles.toFixed(2)}M` : '—'}
                  <span className="mx-2 text-[#8C8E88]">|</span>
                  <span className="font-semibold">Freq:</span>{' '}
                  {session.tpuFreqMhz != null ? `${session.tpuFreqMhz} MHz` : '—'}
                </p>
                <p className="tabular-nums">
                  <span className="font-semibold">DDR Read/Write:</span>{' '}
                  {session.ddrReadMb != null ? `${session.ddrReadMb.toFixed(2)} MB` : '—'} /{' '}
                  {session.ddrWriteMb != null ? `${session.ddrWriteMb.toFixed(2)} MB` : '—'}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 text-[12.5px] leading-[1.4] text-[#242623]">
                <p className="tabular-nums">
                  <span className="font-semibold">Window:</span> {selectedSpan.startMs.toFixed(2)} ms →{' '}
                  {(selectedSpan.startMs + selectedSpan.durationMs).toFixed(2)} ms ({selectedSpan.durationMs.toFixed(2)} ms)
                </p>
                {selectedSpan.details &&
                  Object.entries(selectedSpan.details).map(([k, v]) => (
                    <p key={k} className="truncate">
                      <span className="font-semibold">{k.replace(/_/g, ' ')}:</span>{' '}
                      <span className="tabular-nums">{String(v)}</span>
                    </p>
                  ))}
              </div>
            )}
          </div>
          <p className="text-[11px] text-[#60625C] pt-1 truncate">
            Binary: <span className="font-mono">{session.binaryPath}</span>
          </p>
        </div>

        <div className="px-5 pt-3 pb-3 flex flex-col min-w-0 min-h-0">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-[13px] font-semibold text-[#1E201D]">
              Static Model Operators (model_tool / MLIR)
            </h2>
            <span className="text-[11px] text-[#5B5D58] tabular-nums">
              {session.operators.length} ops
              {session.model ? ` · ${session.model.staticMemMb.toFixed(2)} MB static` : ''}
            </span>
          </div>

          <div className="relative h-[149px] shrink-0">
            <div className="h-full overflow-y-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="sticky top-0 z-10 bg-[#E9E8E2] border-b border-[#C6C5BD]">
                  <tr className="h-[28px] text-[#2A2C28]">
                    <SortableTh label="Operator" sortKey="operatorName" activeKey={sortKey} onSort={handleSort} />
                    <SortableTh label="Type" sortKey="opType" activeKey={sortKey} onSort={handleSort} />
                    <SortableTh label="MACs / Ops" sortKey="macs" activeKey={sortKey} onSort={handleSort} align="right" />
                    <SortableTh label="Tensor Mem" sortKey="tensorMemMb" activeKey={sortKey} onSort={handleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5D4CC]">
                  {sortedOps.map((op) => (
                    <tr
                      key={op.id}
                      className={`h-[30px] hover:bg-[#E1E0D9] transition-colors ${
                        op.isCpuFallback ? 'text-[#5A3F1A]' : 'text-[#1E201D]'
                      }`}
                    >
                      <td className="py-1 pr-2 font-mono text-[11.5px] truncate max-w-[205px]" title={op.operatorName}>
                        {op.operatorName}
                      </td>
                      <td className="py-1 pr-2 whitespace-nowrap text-[11.5px]">{op.opType}</td>
                      <td className="py-1 pr-2 text-right font-mono text-[11.5px] tabular-nums whitespace-nowrap">
                        {op.macs > 0 ? `${op.macs.toFixed(2)}M` : '—'}
                      </td>
                      <td className="py-1 text-right font-mono text-[11.5px] tabular-nums whitespace-nowrap">
                        {op.tensorMemMb.toFixed(2)} MB
                      </td>
                    </tr>
                  ))}
                  {sortedOps.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-[11.5px] text-[#6A6C66]">
                        No parsed model linked. Parse a real .cvimodel or *_tpu.mlir file in the Model Graph tab.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-[#E9E8E2] to-transparent"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function TimelineBar({
  span,
  pct,
  selected,
  onSelect,
  className,
}: {
  span: TimelineSpan;
  pct: (t: number) => number;
  selected: boolean;
  onSelect: (span: TimelineSpan) => void;
  className: string;
}) {
  const rawLeft = pct(span.startMs);
  const rawRight = pct(span.startMs + span.durationMs);
  const left = Math.max(-2, rawLeft);
  const width = Math.max(1.2, Math.min(102, rawRight) - left);
  if (rawRight < 0 || rawLeft > 100) return null;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSelect(span);
      }}
      title={`${span.label} ${span.sublabel ?? ''} (${span.startMs.toFixed(2)} ms → ${(span.startMs + span.durationMs).toFixed(2)} ms)`}
      className={`absolute rounded-[3px] border px-1.5 flex flex-col justify-center leading-[1.08] text-left cursor-pointer overflow-hidden ${className} ${
        selected ? 'ring-2 ring-[#1E201D] z-20' : 'hover:brightness-[0.97]'
      }`}
      style={{ left: `${left}%`, width: `${width}%` }}
    >
      <span className="text-[10.5px] font-medium truncate whitespace-nowrap">{span.label}</span>
      {span.sublabel && (
        <span className="text-[9.5px] opacity-80 truncate whitespace-nowrap tabular-nums">
          {span.sublabel}
        </span>
      )}
    </button>
  );
}

function SortableTh({
  label,
  sortKey,
  activeKey,
  onSort,
  align = 'left',
}: {
  label: string;
  sortKey: OpSortKey;
  activeKey: OpSortKey;
  onSort: (k: OpSortKey) => void;
  align?: 'left' | 'right';
}) {
  return (
    <th className={`py-1.5 font-semibold ${align === 'right' ? 'text-right pr-2 last:pr-0' : 'text-left pr-2'}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 cursor-pointer hover:text-black ${
          activeKey === sortKey ? 'text-black' : 'text-[#3A3C38]'
        }`}
      >
        <span>{label}</span>
        <ArrowUpDown className="w-2.5 h-2.5 opacity-60" />
      </button>
    </th>
  );
}

function CounterRow({
  points,
  viewStart,
  viewEnd,
  maxVal,
  accessor,
  stroke,
  fill,
  emptyLabel,
  borderBottom = true,
}: {
  points: CounterPoint[];
  viewStart: number;
  viewEnd: number;
  maxVal: number;
  accessor: (p: CounterPoint) => number | null;
  stroke: string;
  fill: string;
  emptyLabel: string;
  borderBottom?: boolean;
}) {
  const valid = points.filter((p) => accessor(p) !== null);
  const span = Math.max(0.1, viewEnd - viewStart);
  const w = 1000;
  const h = 36;
  const padTop = 5;
  const padBottom = 4;
  const usableH = h - padTop - padBottom;

  return (
    <div className={`relative h-[36px] flex items-center ${borderBottom ? 'border-b border-[#D5D4CC]' : ''}`}>
      {valid.length < 2 ? (
        <span className="text-[10.5px] text-[#7A7C76] px-1">{emptyLabel}</span>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full h-full block">
          {(() => {
            const coords = valid.map((p) => {
              const x = ((p.tMs - viewStart) / span) * w;
              const val = accessor(p) ?? 0;
              const y = h - padBottom - (Math.min(maxVal, Math.max(0, val)) / maxVal) * usableH;
              return { x, y };
            });
            const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
            const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h} L${coords[0].x.toFixed(1)},${h} Z`;
            return (
              <>
                <path d={areaPath} fill={fill} />
                <path d={linePath} fill="none" stroke={stroke} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              </>
            );
          })()}
        </svg>
      )}
    </div>
  );
}
