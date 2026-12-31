import { useState, useMemo, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import type { TraceSessionDetail, FlameNode } from '../../../shared/types';

interface CpuFlameGraphViewProps {
  session: TraceSessionDetail;
}

const CAT_COLORS: Record<FlameNode['category'], string> = {
  root: 'bg-[#D5D6D1] border-[#B4B5AE] text-[#1E201D]',
  mmf: 'bg-[#C9D2DC] border-[#9DAAB8] text-[#1A2026]',
  preprocess: 'bg-[#D4DBCD] border-[#AAB49F] text-[#1D2218]',
  tpu_invoke: 'bg-[#DCF250] border-[#99AC26] text-[#1C1E14]',
  postprocess: 'bg-[#CBD6E2] border-[#99ACBF] text-[#1A222B]',
  runtime: 'bg-[#DFE0D9] border-[#B8B9B2] text-[#1E201D]',
};

function flattenNodes(node: FlameNode): FlameNode[] {
  return [node, ...node.children.flatMap(flattenNodes)];
}

export function CpuFlameGraphView({ session }: CpuFlameGraphViewProps) {
  const root = session.timeline.flameGraph;
  const [focusId, setFocusId] = useState<string>(root?.id ?? '');
  const [selected, setSelected] = useState<FlameNode | null>(root);

  useEffect(() => {
    setFocusId(root?.id ?? '');
    setSelected(root);
  }, [root]);

  const allNodes = useMemo(() => (root ? flattenNodes(root) : []), [root]);
  const focusNode = useMemo(() => {
    if (!root) return null;
    return allNodes.find((n) => n.id === focusId) || root;
  }, [allNodes, focusId, root]);

  const hotspots = useMemo(() => {
    if (!root) return [];
    return [...allNodes]
      .filter((n) => n.id !== root.id)
      .sort((a, b) => b.selfMs - a.selfMs);
  }, [allNodes, root]);

  const rows = useMemo(() => {
    if (!focusNode) return [];
    const levels: { node: FlameNode; leftPct: number; widthPct: number }[][] = [];
    const walk = (node: FlameNode, depth: number, leftPct: number, parentWidthPct: number) => {
      if (!levels[depth]) levels[depth] = [];
      levels[depth].push({ node, leftPct, widthPct: parentWidthPct });
      let cursor = leftPct;
      for (const child of node.children) {
        const ratio = node.totalMs > 0 ? child.totalMs / node.totalMs : 0;
        const w = Math.max(0.5, parentWidthPct * ratio);
        walk(child, depth + 1, cursor, w);
        cursor += w;
      }
    };
    walk(focusNode, 0, 0, 100);
    return levels;
  }, [focusNode]);

  if (!root || !focusNode || !selected) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#E9E8E2] flex flex-col gap-4">
        <div className="border-b border-[#CBCAC2] pb-3">
          <h2 className="font-display text-[17px] font-semibold text-[#1E201D]">
            CPU Flame Graph & Host Hotspot Breakdown
          </h2>
          <p className="text-[12px] text-[#5B5D58] mt-0.5 tabular-nums">
            {session.target.coreArch} · {session.binaryPath} · {session.recordLabel}
          </p>
        </div>

        <div className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-6 max-w-2xl space-y-2.5 text-[12.5px] text-[#353733]">
          <p className="font-semibold text-[#1E201D]">
            No CPU stack samples were emitted during this capture.
          </p>
          <p className="text-[#4F514C] leading-relaxed">
            No synthetic call tree is generated. To populate the flame graph with real host timings,
            emit structured <code className="font-mono text-[11.5px] bg-[#DFDED7] px-1 rounded">[EV_TRACE]</code> JSON
            timing spans from your compiled C/C++ binary (using <code className="font-mono text-[11.5px]">clock_gettime(CLOCK_MONOTONIC)</code>)
            covering <code className="font-mono text-[11.5px]">mmf</code>, <code className="font-mono text-[11.5px]">cpu_pre</code>,{' '}
            <code className="font-mono text-[11.5px]">tpu_tiu</code>, <code className="font-mono text-[11.5px]">tpu_tdma</code>, and{' '}
            <code className="font-mono text-[11.5px]">cpu_post</code>.
          </p>
          <p className="text-[11.5px] text-[#5B5D58] font-mono">
            Source reported: {session.timeline.instrumentationSource}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#E9E8E2] flex flex-col gap-5">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBCAC2] pb-3">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-[#1E201D]">
            CPU Flame Graph & Host Hotspot Breakdown
          </h2>
          <p className="text-[12px] text-[#5B5D58] mt-0.5 tabular-nums">
            {session.target.coreArch} · {session.binaryPath} · {root.samples.toLocaleString()} reported samples ({session.timeline.instrumentationSource})
          </p>
        </div>

        <div className="flex items-center gap-3 text-[12px]">
          <span className="text-[#4A4C47]">
            Focus: <strong className="font-mono text-[#1E201D]">{focusNode.name}</strong>
          </span>
          {focusNode.id !== root.id && (
            <button
              type="button"
              onClick={() => {
                setFocusId(root.id);
                setSelected(root);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] border border-[#C6C5BD] text-[12px] font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Zoom</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive Flame Chart */}
      <div className="border border-[#C6C5BD] bg-[#ECEBE5] p-4 rounded-lg">
        <div className="flex flex-col gap-1.5">
          {rows.map((row, depth) => (
            <div key={depth} className="relative h-[34px] w-full">
              {row.map(({ node, leftPct, widthPct }) => {
                const isSelected = selected.id === node.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => {
                      setSelected(node);
                      setFocusId(node.id);
                    }}
                    title={`${node.name} — Total: ${node.totalMs.toFixed(2)} ms | Self: ${node.selfMs.toFixed(2)} ms`}
                    className={`absolute top-0 bottom-0 px-2 border rounded-[3px] text-left flex items-center justify-between gap-2 overflow-hidden transition-all cursor-pointer ${
                      CAT_COLORS[node.category]
                    } ${isSelected ? 'ring-2 ring-[#1E201D] z-10' : 'hover:brightness-[0.96]'}`}
                    style={{
                      left: `${leftPct}%`,
                      width: `${Math.max(0.8, widthPct)}%`,
                    }}
                  >
                    <span className="font-mono text-[11px] font-medium truncate">
                      {node.name}
                    </span>
                    {widthPct > 12 && (
                      <span className="font-mono text-[10.5px] opacity-80 shrink-0 tabular-nums">
                        {node.totalMs.toFixed(2)} ms
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Selected Node Detail Bar */}
        <div className="mt-4 pt-3 border-t border-[#D2D1C9] flex flex-wrap items-center justify-between gap-4 text-[12px]">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span>
              <span className="text-[#5B5D58]">Selected:</span>{' '}
              <strong className="font-mono text-[#1E201D]">{selected.name}</strong>
            </span>
            <span>
              <span className="text-[#5B5D58]">Total:</span>{' '}
              <strong className="font-mono">{selected.totalMs.toFixed(2)} ms</strong>
            </span>
            <span>
              <span className="text-[#5B5D58]">Self:</span>{' '}
              <strong className="font-mono">{selected.selfMs.toFixed(2)} ms</strong>
            </span>
            <span>
              <span className="text-[#5B5D58]">Samples:</span>{' '}
              <strong className="font-mono">{selected.samples}</strong>
            </span>
          </div>
          <span className="text-[11px] text-[#5B5D58]">
            Click any stack frame to zoom in
          </span>
        </div>
      </div>

      {/* Hotspot Breakdown Table */}
      <div className="border-t border-[#C6C5BD] pt-4">
        <h3 className="text-[13px] font-semibold text-[#1E201D] mb-2">
          Top CPU & Runtime Wait Hotspots (sorted by self time)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead className="border-b border-[#C6C5BD] text-[#3F413D]">
              <tr>
                <th className="py-2 pr-3 font-semibold">Function / Symbol</th>
                <th className="py-2 pr-3 font-semibold">Stage</th>
                <th className="py-2 pr-3 font-semibold text-right">Self Time</th>
                <th className="py-2 pr-3 font-semibold text-right">Total Time</th>
                <th className="py-2 pr-3 font-semibold text-right">Frame Share</th>
                <th className="py-2 font-semibold text-right">Samples</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D5D4CC]">
              {hotspots.map((node) => {
                const share = root.totalMs > 0 ? (node.totalMs / root.totalMs) * 100 : 0;
                return (
                  <tr
                    key={node.id}
                    onClick={() => setSelected(node)}
                    className={`hover:bg-[#E1E0D9] cursor-pointer transition-colors ${
                      selected.id === node.id ? 'bg-[#E1E0D9]' : ''
                    }`}
                  >
                    <td className="py-2 pr-3 font-mono text-[12px] text-[#1E201D]">
                      {node.name}
                    </td>
                    <td className="py-2 pr-3 capitalize text-[#4B4D48]">
                      {node.category.replace('_', ' ')}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {node.selfMs.toFixed(2)} ms
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {node.totalMs.toFixed(2)} ms
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {share.toFixed(1)}%
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {node.samples}
                    </td>
                  </tr>
                );
              })}
              {hotspots.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#5B5D58]">
                    No child frames reported under root span.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
