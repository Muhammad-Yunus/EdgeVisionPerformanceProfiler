import { useState } from 'react';
import { X, Play, Loader2, FolderOpen, Copy, Check } from 'lucide-react';
import type { TargetRecord, ModelRecord, TraceSessionDetail } from '../../shared/types';
import { api } from '../lib/api';
import { FileBrowserModal } from './FileBrowserModal';

interface CaptureModalProps {
  targets: TargetRecord[];
  models: ModelRecord[];
  selectedTargetId: number;
  selectedModelId: number | null;
  onClose: () => void;
  onCaptured: (session: TraceSessionDetail) => void;
}

export function CaptureModal({
  targets,
  models,
  selectedTargetId,
  selectedModelId,
  onClose,
  onCaptured,
}: CaptureModalProps) {
  const defaultTarget = targets.find((t) => t.id === selectedTargetId) || targets[0];
  const defaultModel = models.find((m) => m.id === selectedModelId) || null;

  const [targetId, setTargetId] = useState(defaultTarget?.id ?? 0);
  const [modelId, setModelId] = useState<string>(defaultModel ? String(defaultModel.id) : '');
  const [binaryPath, setBinaryPath] = useState(defaultTarget?.defaultBinaryPath || '');
  const [cvimodelPath, setCvimodelPath] = useState(
    defaultModel?.cvimodelPath || defaultTarget?.defaultModelPath || ''
  );
  const [extraArgsText, setExtraArgsText] = useState('');
  const [label, setLabel] = useState('');
  const [enablePmu, setEnablePmu] = useState(true);
  const [timeoutSec, setTimeoutSec] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedError, setCopiedError] = useState(false);
  const [browseField, setBrowseField] = useState<null | 'binaryPath' | 'cvimodelPath'>(null);

  const handleCopyError = async () => {
    if (!error) return;
    try {
      await navigator.clipboard.writeText(error);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = error;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedError(true);
    window.setTimeout(() => setCopiedError(false), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setCopiedError(false);
    try {
      const extraArgs = extraArgsText
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const res = await api.capture({
        targetId,
        modelId: modelId ? Number(modelId) : undefined,
        binaryPath,
        cvimodelPath: cvimodelPath.trim() || undefined,
        extraArgs: extraArgs.length > 0 ? extraArgs : undefined,
        enablePmu,
        timeoutSec: Math.max(5, Math.min(180, Math.round(timeoutSec || 30))),
        label: label.trim() || undefined,
      });
      if (res.session) {
        onCaptured(res.session);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remote SSH capture failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Capture New Trace Session"
    >
      <div className="w-full max-w-lg max-h-[calc(100vh-2rem)] flex flex-col rounded-xl bg-[#ECEBE5] border border-[#C2C1B8] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#E2E1DA] border-b border-[#C6C5BD] flex items-center justify-between shrink-0">
          <div>
            <h2 className="font-display text-[16px] font-semibold text-[#1E201D]">
              Run Live SSH Capture
            </h2>
            <p className="text-[11.5px] text-[#555752]">
              Executes your compiled C/C++ binary directly on Milk-V Duo S over passwordless ED25519 SSH
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[#D4D3CB] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-[12.5px] overflow-y-auto min-h-0 flex-1">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Target Board</span>
              <select
                value={targetId}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  setTargetId(nextId);
                  const t = targets.find((x) => x.id === nextId);
                  if (t) {
                    setBinaryPath(t.defaultBinaryPath);
                    if (!modelId) setCvimodelPath(t.defaultModelPath);
                  }
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] text-[#1E201D]"
              >
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.coreArch})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Linked Model Metadata</span>
              <select
                value={modelId}
                onChange={(e) => {
                  setModelId(e.target.value);
                  const m = models.find((x) => String(x.id) === e.target.value);
                  if (m) setCvimodelPath(m.cvimodelPath);
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] text-[#1E201D]"
              >
                <option value="">None (telemetry only)</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-medium text-[#2E302C]">Remote Compiled Binary Path</span>
            <div className="relative flex items-center">
              <input
                type="text"
                required
                placeholder="/root/app/your_vision_binary"
                value={binaryPath}
                onChange={(e) => setBinaryPath(e.target.value)}
                className="w-full pl-3 pr-9 py-2 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] text-[#1E201D] focus:outline-none focus:border-[#8FA122]"
              />
              <button
                type="button"
                title="Browse remote Milk-V Duo S over SSH"
                aria-label="Browse remote binary path via SSH"
                onClick={() => setBrowseField('binaryPath')}
                className="absolute right-1.5 w-7 h-7 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </label>

          <label className="block space-y-1">
            <span className="font-medium text-[#2E302C]">Remote .cvimodel Argument (optional)</span>
            <div className="relative flex items-center">
              <input
                type="text"
                placeholder="/root/models/your_model.cvimodel"
                value={cvimodelPath}
                onChange={(e) => setCvimodelPath(e.target.value)}
                className="w-full pl-3 pr-9 py-2 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] text-[#1E201D] focus:outline-none focus:border-[#8FA122]"
              />
              <button
                type="button"
                title="Browse remote Milk-V Duo S over SSH"
                aria-label="Browse remote .cvimodel path via SSH"
                onClick={() => setBrowseField('cvimodelPath')}
                className="absolute right-1.5 w-7 h-7 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Session Label (optional)</span>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. YOLOv8n C906"
                className="w-full px-3 py-2 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] text-[#1E201D]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Extra CLI Args (optional)</span>
              <input
                type="text"
                value={extraArgsText}
                onChange={(e) => setExtraArgsText(e.target.value)}
                placeholder="--frames 100"
                className="w-full px-3 py-2 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] text-[#1E201D]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-[12px] text-[#2F312D]">
              <input
                type="checkbox"
                checked={enablePmu}
                onChange={(e) => setEnablePmu(e.target.checked)}
                className="accent-[#6E7F18]"
              />
              <span>
                Export <code className="font-mono">TPU_ENABLE_PMU=1</code>
              </span>
            </label>

            <label className="flex items-center gap-2 text-[12px] text-[#2F312D]">
              <span className="font-medium">Capture Window (s)</span>
              <input
                type="number"
                min={5}
                max={180}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Number(e.target.value))}
                className="w-18 px-2 py-1 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] text-[#1E201D] text-right tabular-nums"
              />
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md bg-[#F4E1DF] border border-[#D8B4AF] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#EDD2CE] border-b border-[#D8B4AF]">
                <span className="text-[11px] font-semibold text-[#6E2620]">
                  Capture Error Output
                </span>
                <button
                  type="button"
                  onClick={handleCopyError}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F7ECEA] hover:bg-white border border-[#CFA6A0] text-[11px] font-medium text-[#6E2620] cursor-pointer"
                >
                  {copiedError ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-40 overflow-y-auto px-3 py-2 font-mono text-[11.5px] leading-relaxed text-[#8B2B23] whitespace-pre-wrap break-words m-0 select-text">
                {error}
              </pre>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] border border-[#C6C5BD] text-[12.5px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !targetId}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DFF456] hover:bg-[#D3E949] border border-[#9BAE23] text-[12.5px] font-semibold text-[#1B1D14] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{submitting ? 'Running on board...' : 'Run Live Capture'}</span>
            </button>
          </div>
        </form>
      </div>

      {browseField && (
        <FileBrowserModal
          title={
            browseField === 'binaryPath'
              ? 'Select Compiled Binary (Milk-V Duo S)'
              : 'Select .cvimodel Argument (Milk-V Duo S)'
          }
          scope="remote"
          mode="file"
          initialPath={browseField === 'binaryPath' ? binaryPath : cvimodelPath}
          extensions={browseField === 'cvimodelPath' ? ['.cvimodel'] : undefined}
          remoteTarget={{ targetId }}
          onSelect={(selected) => {
            if (browseField === 'binaryPath') setBinaryPath(selected);
            else setCvimodelPath(selected);
          }}
          onClose={() => setBrowseField(null)}
        />
      )}
    </div>
  );
}
