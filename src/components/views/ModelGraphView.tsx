import { useState, useMemo, useEffect } from 'react';
import { ArrowUpDown, Search, FolderInput, FolderOpen } from 'lucide-react';
import type { TargetRecord, ModelRecord } from '../../../shared/types';
import { api } from '../../lib/api';
import { FileBrowserModal } from '../FileBrowserModal';

interface ModelGraphViewProps {
  target: TargetRecord | null;
  models: ModelRecord[];
  activeModel: ModelRecord | null;
  onSelectModel: (model: ModelRecord) => void;
  onModelParsed: (model: ModelRecord, source: string) => void;
}

type SortKey = 'orderIdx' | 'operatorName' | 'opType' | 'macs' | 'tensorMemMb';

export function ModelGraphView({
  target,
  models,
  activeModel,
  onSelectModel,
  onModelParsed,
}: ModelGraphViewProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'tpu' | 'cpu'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('macs');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [cvimodelPath, setCvimodelPath] = useState(
    activeModel?.cvimodelPath || target?.defaultModelPath || ''
  );
  const [mlirPath, setMlirPath] = useState(activeModel?.mlirPath || '');
  const [modelName, setModelName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseStatus, setParseStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [browseField, setBrowseField] = useState<null | 'cvimodelPath' | 'mlirPath'>(null);

  useEffect(() => {
    if (activeModel) {
      setCvimodelPath(activeModel.cvimodelPath);
      setMlirPath(activeModel.mlirPath || '');
    } else if (target?.defaultModelPath && !cvimodelPath) {
      setCvimodelPath(target.defaultModelPath);
    }
  }, [activeModel?.id]);

  const operators = activeModel?.operators ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return operators
      .filter((op) => {
        if (filterMode === 'tpu' && op.isCpuFallback) return false;
        if (filterMode === 'cpu' && !op.isCpuFallback) return false;
        if (q && !op.operatorName.toLowerCase().includes(q) && !op.opType.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const mul = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'operatorName' || sortKey === 'opType') {
          return a[sortKey].localeCompare(b[sortKey]) * mul;
        }
        return (a[sortKey] - b[sortKey]) * mul;
      });
  }, [operators, query, filterMode, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'orderIdx' || key === 'operatorName' || key === 'opType' ? 'asc' : 'desc');
    }
  };

  const handleParse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cvimodelPath.trim() && !mlirPath.trim()) {
      setParseStatus({ ok: false, text: 'Provide a local/WSL2 .cvimodel path or *_tpu.mlir path.' });
      return;
    }
    setParsing(true);
    setParseStatus(null);
    try {
      const res = await api.parseModel({
        name: modelName.trim() || undefined,
        cvimodelPath: cvimodelPath.trim() || mlirPath.trim(),
        mlirPath: mlirPath.trim() || undefined,
        wslTpuEnvPath: target?.wslTpuEnvPath || '~/tpu_env',
        wslHostToolsPath: target?.wslHostToolsPath || '~/milkv-host-tools',
      });
      setParseStatus({
        ok: true,
        text: `Parsed ${res.model.name} (${res.model.operators?.length ?? 0} real operators) via ${res.source}.`,
      });
      setModelName('');
      onModelParsed(res.model, res.source);
    } catch (err) {
      setParseStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to parse model file',
      });
    } finally {
      setParsing(false);
    }
  };

  const fallbackCount = operators.filter((o) => o.isCpuFallback).length;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#E9E8E2] flex flex-col gap-4">
      {/* Header + model selector */}
      <div className="border-b border-[#CBCAC2] pb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-[#1E201D]">
            Static Model Operator Graph{activeModel ? ` (${activeModel.name})` : ''}
          </h2>
          <p className="text-[12px] text-[#5B5D58] mt-0.5 tabular-nums">
            {activeModel
              ? `Input: ${activeModel.inputShape} · Dtype: ${activeModel.dtype} · Total MACs: ${activeModel.totalMacs.toFixed(1)}M · Static Mem: ${activeModel.staticMemMb.toFixed(1)} MB · ${fallbackCount} CPU fallbacks`
              : 'Parse a real .cvimodel via model_tool or a TPU-MLIR *_tpu.mlir file from your WSL2 workspace'}
          </p>
        </div>

        {models.length > 0 && (
          <select
            aria-label="Select parsed model"
            value={activeModel?.id ?? ''}
            onChange={(e) => {
              const next = models.find((m) => String(m.id) === e.target.value);
              if (next) onSelectModel(next);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] text-[12px] text-[#1E201D]"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.operators?.length ?? 0} ops)
              </option>
            ))}
          </select>
        )}
      </div>

      {/* WSL2 Real Parser Form */}
      <form
        onSubmit={handleParse}
        className="border border-[#C6C5BD] bg-[#ECEBE5] rounded-lg p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end"
      >
        <label className="lg:col-span-4 block space-y-1">
          <span className="text-[11px] font-medium text-[#3D3F3A]">
            .cvimodel Path (WSL2 / local filesystem for model_tool)
          </span>
          <div className="relative flex items-center">
            <input
              type="text"
              value={cvimodelPath}
              onChange={(e) => setCvimodelPath(e.target.value)}
              placeholder="~/models/yolov8n_int8.cvimodel"
              className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] font-mono text-[11.5px] text-[#1E201D] focus:outline-none focus:border-[#8FA122]"
            />
            <button
              type="button"
              title="Browse WSL2 / local .cvimodel file"
              aria-label="Browse local .cvimodel file"
              onClick={() => setBrowseField('cvimodelPath')}
              className="absolute right-1.5 w-6 h-6 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
          </div>
        </label>
        <label className="lg:col-span-4 block space-y-1">
          <span className="text-[11px] font-medium text-[#3D3F3A]">
            *_tpu.mlir Path (optional, direct MLIR tensor parser)
          </span>
          <div className="relative flex items-center">
            <input
              type="text"
              value={mlirPath}
              onChange={(e) => setMlirPath(e.target.value)}
              placeholder="~/tpu_env/work/model_tpu.mlir"
              className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] font-mono text-[11.5px] text-[#1E201D] focus:outline-none focus:border-[#8FA122]"
            />
            <button
              type="button"
              title="Browse WSL2 / local *_tpu.mlir file"
              aria-label="Browse local *_tpu.mlir file"
              onClick={() => setBrowseField('mlirPath')}
              className="absolute right-1.5 w-6 h-6 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
          </div>
        </label>
        <label className="lg:col-span-2 block space-y-1">
          <span className="text-[11px] font-medium text-[#3D3F3A]">Model Label</span>
          <input
            type="text"
            value={modelName}
            onChange={(e) => setModelName(e.target.value)}
            placeholder="optional"
            className="w-full px-3 py-1.5 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] text-[12px] text-[#1E201D] focus:outline-none focus:border-[#8FA122]"
          />
        </label>
        <div className="lg:col-span-2">
          <button
            type="submit"
            disabled={parsing}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DFF456] hover:bg-[#D4EA4A] border border-[#A3B626] text-[12px] font-semibold text-[#1E2017] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <FolderInput className="w-3.5 h-3.5" />
            <span>{parsing ? 'Parsing...' : 'Parse Model'}</span>
          </button>
        </div>
      </form>

      {parseStatus && (
        <p
          className={`text-[12px] rounded-md px-3 py-2 border break-words ${
            parseStatus.ok
              ? 'bg-[#E9F2C6] border-[#B2C747] text-[#28300F]'
              : 'bg-[#F4E1DF] border-[#D8B4AF] text-[#6E2620]'
          }`}
        >
          {parseStatus.text}
        </p>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#666862] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search operator or layer type..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F4EE] border border-[#C6C5BD] text-[12px] text-[#1E201D] w-60 focus:outline-none focus:border-[#8FA122]"
            />
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#DFDED7] border border-[#C6C5BD]">
            {(['all', 'tpu', 'cpu'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium cursor-pointer transition-colors ${
                  filterMode === mode
                    ? 'bg-white text-[#1E201D] shadow-xs'
                    : 'text-[#4E504B] hover:text-[#1E201D]'
                }`}
              >
                {mode === 'all' ? 'All Ops' : mode === 'tpu' ? 'TPU Only' : 'CPU Fallback'}
              </button>
            ))}
          </div>
        </div>

        <span className="text-[11.5px] text-[#5B5D58] font-mono tabular-nums">
          {filtered.length} / {operators.length} operators
        </span>
      </div>

      {/* Full Searchable Operator Table */}
      <div className="flex-1 min-h-[220px] overflow-auto border border-[#C6C5BD] rounded-lg bg-[#ECEBE5]">
        <table className="w-full text-left border-collapse text-[12px]">
          <thead className="sticky top-0 bg-[#E2E1DA] border-b border-[#C6C5BD] text-[#2B2D29]">
            <tr>
              <SortHeader label="#" sortKey="orderIdx" activeKey={sortKey} onSort={handleSort} />
              <SortHeader label="Operator" sortKey="operatorName" activeKey={sortKey} onSort={handleSort} />
              <SortHeader label="Type" sortKey="opType" activeKey={sortKey} onSort={handleSort} />
              <th className="py-2 pr-3 font-semibold">Kernel / Stride</th>
              <th className="py-2 pr-3 font-semibold">Input Shape</th>
              <th className="py-2 pr-3 font-semibold">Output Shape</th>
              <th className="py-2 pr-3 font-semibold">DType</th>
              <SortHeader label="MACs / Ops" sortKey="macs" activeKey={sortKey} onSort={handleSort} align="right" />
              <SortHeader label="Tensor Mem" sortKey="tensorMemMb" activeKey={sortKey} onSort={handleSort} align="right" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D5D4CC]">
            {filtered.map((op) => (
              <tr
                key={op.id}
                className={`transition-colors ${
                  op.isCpuFallback ? 'bg-[#EFE5D2]/55 hover:bg-[#EAE0CA]' : 'hover:bg-[#E2E1DA]'
                }`}
              >
                <td className="py-2 pl-3 pr-2 font-mono text-[#5B5D58] tabular-nums">{op.orderIdx}</td>
                <td className="py-2 pr-3 font-mono text-[#1E201D]">{op.operatorName}</td>
                <td className="py-2 pr-3 text-[#353733]">{op.opType}</td>
                <td className="py-2 pr-3 font-mono text-[11.5px] text-[#454742]">{op.kernelStride}</td>
                <td className="py-2 pr-3 font-mono text-[11.5px] text-[#454742] tabular-nums">{op.inputShape}</td>
                <td className="py-2 pr-3 font-mono text-[11.5px] text-[#454742] tabular-nums">{op.outputShape}</td>
                <td className="py-2 pr-3 font-mono text-[11.5px] text-[#353733]">{op.dtype}</td>
                <td className="py-2 pr-3 text-right font-mono tabular-nums">
                  {op.macs > 0 ? `${op.macs.toFixed(1)}M` : '—'}
                </td>
                <td className="py-2 pr-3 text-right font-mono tabular-nums">
                  {op.tensorMemMb.toFixed(2)} MB
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="py-10 text-center text-[#5B5D58]">
                  {activeModel
                    ? 'No operators match the current search filter.'
                    : 'No model parsed yet. Enter a real .cvimodel or *_tpu.mlir path above to inspect operators.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {browseField && (
        <FileBrowserModal
          title={
            browseField === 'cvimodelPath'
              ? 'Select .cvimodel File (WSL2 / Local)'
              : 'Select *_tpu.mlir File (WSL2 / Local)'
          }
          scope="local"
          mode="file"
          initialPath={
            browseField === 'cvimodelPath'
              ? cvimodelPath || target?.wslTpuEnvPath || '~'
              : mlirPath || target?.wslTpuEnvPath || '~'
          }
          extensions={browseField === 'cvimodelPath' ? ['.cvimodel'] : ['.mlir']}
          onSelect={(selected) => {
            if (browseField === 'cvimodelPath') setCvimodelPath(selected);
            else setMlirPath(selected);
          }}
          onClose={() => setBrowseField(null)}
        />
      )}
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  activeKey,
  onSort,
  align = 'left',
}: {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey;
  onSort: (k: SortKey) => void;
  align?: 'left' | 'right';
}) {
  return (
    <th className={`py-2 ${align === 'right' ? 'text-right pr-3' : 'pl-3 first:pl-3 pr-3'} font-semibold`}>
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
