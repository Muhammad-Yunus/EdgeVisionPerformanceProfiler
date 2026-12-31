import { useEffect, useState, useCallback } from 'react';
import { Cpu, Plus, RefreshCw, Play, FolderInput, Terminal } from 'lucide-react';
import type {
  ProfilerTab,
  TargetRecord,
  ModelRecord,
  TraceSessionSummary,
  TraceSessionDetail,
  SystemStatus,
} from '../shared/types';
import { api } from './lib/api';
import { TopHeader } from './components/TopHeader';
import { SubHeaderToolbar } from './components/SubHeaderToolbar';
import { TraceTimelineView } from './components/views/TraceTimelineView';
import { CpuFlameGraphView } from './components/views/CpuFlameGraphView';
import { TpuPmuCountersView } from './components/views/TpuPmuCountersView';
import { IonMemoryView } from './components/views/IonMemoryView';
import { ModelGraphView } from './components/views/ModelGraphView';
import { LogsView } from './components/views/LogsView';
import { CaptureModal } from './components/CaptureModal';
import { TargetSettingsModal } from './components/TargetSettingsModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<ProfilerTab>('timeline');
  const [targets, setTargets] = useState<TargetRecord[]>([]);
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [sessions, setSessions] = useState<TraceSessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<TraceSessionDetail | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<number | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 25]);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [settingsMode, setSettingsMode] = useState<'add' | 'edit' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4000);
  }, []);

  const refreshStatus = useCallback(async () => {
    setRefreshingStatus(true);
    try {
      const st = await api.getStatus();
      setStatus(st);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh backend status');
    } finally {
      setRefreshingStatus(false);
    }
  }, [showToast]);

  const loadSession = useCallback(async (id: number) => {
    const detail = await api.getSession(id);
    setActiveSession(detail);
    setSelectedTargetId(detail.targetId);
    if (detail.modelId !== null) setSelectedModelId(detail.modelId);
    setZoomRange([0, Math.max(0.1, detail.timeline.durationMs)]);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [tList, mList, sList, st] = await Promise.all([
          api.getTargets(),
          api.getModels(),
          api.getSessions(),
          api.getStatus().catch(() => null),
        ]);
        if (!alive) return;
        setTargets(tList);
        setModels(mList);
        setSessions(sList);
        if (st) setStatus(st);
        if (tList[0]) setSelectedTargetId(tList[0].id);
        if (mList[0]) setSelectedModelId(mList[0].id);

        if (sList[0]) {
          await loadSession(sList[0].id);
        }
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Unable to load profiler backend data');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadSession]);

  const handleSelectTarget = (targetId: number) => {
    setSelectedTargetId(targetId);
    const matchingSession = sessions.find((s) => s.targetId === targetId);
    if (matchingSession && matchingSession.id !== activeSession?.id) {
      loadSession(matchingSession.id).catch(() => {});
    }
  };

  const handleZoomFit = () => {
    if (activeSession && activeSession.timeline.durationMs > 0) {
      setZoomRange([0, activeSession.timeline.durationMs]);
    }
  };

  const handleCaptured = async (session: TraceSessionDetail) => {
    const updatedSessions = await api.getSessions();
    setSessions(updatedSessions);
    setActiveSession(session);
    setSelectedTargetId(session.targetId);
    if (session.modelId !== null) setSelectedModelId(session.modelId);
    setZoomRange([0, Math.max(0.1, session.timeline.durationMs)]);
    setActiveTab('timeline');
    showToast(`Captured real trace ${session.recordLabel} via live SSH.`);
    refreshStatus().catch(() => {});
  };

  const handleModelParsed = (model: ModelRecord, source: string) => {
    setModels((prev) => {
      const idx = prev.findIndex((m) => m.id === model.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = model;
        return copy;
      }
      return [model, ...prev];
    });
    setSelectedModelId(model.id);
    if (activeSession && activeSession.modelId === model.id) {
      setActiveSession({
        ...activeSession,
        model,
        operators: model.operators || activeSession.operators,
      });
    }
    showToast(`Parsed ${model.name} (${source}).`);
    refreshStatus().catch(() => {});
  };

  const handleTargetSaved = (saved: TargetRecord, isNew: boolean) => {
    setTargets((prev) => {
      if (isNew) return [saved, ...prev];
      return prev.map((t) => (t.id === saved.id ? saved : t));
    });
    setSelectedTargetId(saved.id);
    showToast(
      isNew
        ? `Added target ${saved.sshUser}@${saved.sshHost}:${saved.sshPort}.`
        : `Updated ${saved.sshUser}@${saved.sshHost}:${saved.sshPort}.`
    );
    refreshStatus().catch(() => {});
  };

  const handleTargetDeleted = async (deletedId: number) => {
    const [tList, sList] = await Promise.all([api.getTargets(), api.getSessions()]);
    setTargets(tList);
    setSessions(sList);
    if (selectedTargetId === deletedId) {
      setSelectedTargetId(tList[0]?.id ?? null);
    }
    if (activeSession?.targetId === deletedId) {
      setActiveSession(null);
      if (sList[0]) {
        await loadSession(sList[0].id);
      }
    }
    showToast('Target board removed from SQLite.');
    refreshStatus().catch(() => {});
  };

  const activeTarget = targets.find((t) => t.id === selectedTargetId) || targets[0] || null;
  const activeModel =
    models.find((m) => m.id === selectedModelId) ||
    activeSession?.model ||
    models[0] ||
    null;

  const renderMainContent = () => {
    if (loading) {
      return (
        <div className="flex-1 flex items-center justify-center text-[13px] text-[#555752]">
          Connecting to profiler backend…
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-[13px] text-[#6E2620]">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-[#DFDED7] border border-[#C6C5BD] text-[#1E201D] font-medium cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      );
    }

    // Standalone tabs that work directly against live SSH / WSL2 tools before any saved session
    if (activeTab === 'ion') {
      return <IonMemoryView session={activeSession} target={activeTarget} />;
    }
    if (activeTab === 'model') {
      return (
        <ModelGraphView
          target={activeTarget}
          models={models}
          activeModel={activeModel}
          onSelectModel={(m) => setSelectedModelId(m.id)}
          onModelParsed={handleModelParsed}
        />
      );
    }
    if (activeTab === 'logs') {
      return <LogsView session={activeSession} target={activeTarget} />;
    }

    // Session-backed tabs (timeline, flamegraph, pmu)
    if (!activeSession) {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto p-6 bg-[#E9E8E2] flex items-center justify-center">
          <div className="w-full max-w-3xl border border-[#C6C5BD] bg-[#ECEBE5] rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D2D1C9] pb-4">
              <div>
                <h2 className="font-display text-[19px] font-semibold text-[#1E201D]">
                  Ready for Real Target Profiling
                </h2>
                <p className="text-[12.5px] text-[#555752] mt-1">
                  Zero mock or seed data is loaded. Connect your Milk-V Duo S over ED25519 SSH and parse models from your WSL2 workspace.
                </p>
              </div>
              <button
                type="button"
                disabled={refreshingStatus}
                onClick={refreshStatus}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] border border-[#C6C5BD] text-[12px] font-medium text-[#1E201D] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </div>

            {/* Live Environment Diagnostics */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
              <DiagRow
                label="Target Board SSH"
                ok={Boolean(status?.sshReachable)}
                detail={
                  status
                    ? status.sshReachable
                      ? `Connected: ${status.activeTargetHost || activeTarget?.sshHost}`
                      : status.sshMessage
                    : 'Not checked yet'
                }
              />
              <DiagRow
                label="WSL2 ~/milkv-duo-sdk"
                ok={Boolean(status?.detectedWorkspace?.sdkExists)}
                detail={
                  status?.detectedWorkspace?.sdkExists
                    ? `Found under ${status.detectedWorkspace.homeDir}`
                    : `Not found in ${status?.detectedWorkspace?.homeDir || 'host filesystem'}`
                }
              />
              <DiagRow
                label="WSL2 ~/milkv-host-tools"
                ok={Boolean(status?.detectedWorkspace?.hostToolsExists)}
                detail={
                  status?.detectedWorkspace?.hostToolsExists
                    ? `Found under ${status.detectedWorkspace.homeDir}`
                    : `Not found in ${status?.detectedWorkspace?.homeDir || 'host filesystem'}`
                }
              />
              <DiagRow
                label="WSL2 ~/tpu_env & model_tool"
                ok={Boolean(status?.detectedWorkspace?.tpuEnvExists || status?.modelToolAvailable)}
                detail={
                  status?.modelToolAvailable
                    ? `model_tool: ${status.modelToolPath}`
                    : status?.detectedWorkspace?.tpuEnvExists
                      ? `tpu_env found (model_tool not on PATH yet)`
                      : `Not found in ${status?.detectedWorkspace?.homeDir || 'host filesystem'}`
                }
              />
            </div>

            {/* Real SQLite counts */}
            <div className="flex flex-wrap items-center gap-4 text-[11.5px] font-mono text-[#4B4D48] bg-[#E2E1DA] border border-[#CCCBC3] rounded-lg px-3.5 py-2 tabular-nums">
              <span>Targets: {targets.length}</span>
              <span>Parsed Models: {models.length}</span>
              <span>Saved Captures: {sessions.length}</span>
              {status?.databasePath && (
                <span className="truncate">DB: {status.databasePath}</span>
              )}
            </div>

            {/* Primary Actions */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSettingsMode(activeTarget ? 'edit' : 'add')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] border border-[#C6C5BD] text-[12.5px] font-medium text-[#1E201D] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{activeTarget ? 'Configure Target Board' : 'Add Target Board'}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('model')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] border border-[#C6C5BD] text-[12.5px] font-medium text-[#1E201D] cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5" />
                <span>Parse Model (.cvimodel / .mlir)</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('ion')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DFDED7] hover:bg-[#D5D4CC] border border-[#C6C5BD] text-[12.5px] font-medium text-[#1E201D] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Inspect Live ION / Logs</span>
              </button>

              <button
                type="button"
                disabled={!activeTarget}
                onClick={() => setCaptureOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DFF456] hover:bg-[#D3E949] border border-[#9BAE23] text-[12.5px] font-semibold text-[#1B1D14] disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Live Capture</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (activeTab === 'timeline') {
      return (
        <TraceTimelineView
          key={activeSession.id}
          session={activeSession}
          zoomRange={zoomRange}
          onZoomChange={setZoomRange}
        />
      );
    }
    if (activeTab === 'flamegraph') {
      return <CpuFlameGraphView session={activeSession} />;
    }
    return (
      <TpuPmuCountersView
        session={activeSession}
        allSessions={sessions}
        onSelectSession={(id) => loadSession(id).catch((e) => showToast(e.message))}
      />
    );
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#2B2D2A] p-1 box-border">
      {/* Layer 1: Thin uniform neon lime-green outer border */}
      <div className="w-full h-full rounded-[20px] border-[4px] border-[#C7F233] overflow-hidden bg-[#6E716F] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
        {/* Layer 2: Unified medium-gray shell wrapping LEFT, RIGHT, TOP, and BOTTOM of entire workspace */}
        <div className="relative w-full h-full rounded-[16px] bg-[#6E716F] p-[12px] flex flex-col box-border overflow-hidden">
          {/* Circular white SoC/chip button positioned in gray shell at top: 16px, left: 16px */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('timeline');
              handleZoomFit();
              setSettingsMode(activeTarget ? 'edit' : 'add');
            }}
            title="Milk-V Duo S (SG2000) — Open target settings & reset view"
            className="absolute top-[16px] left-[16px] w-[34px] h-[34px] rounded-full bg-white text-[#1A1C19] z-30 flex items-center justify-center shrink-0 hover:bg-[#F4F4EE] transition-colors shadow-[0_2px_6px_rgba(0,0,0,0.2)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C7F233]"
          >
            <Cpu className="w-[17px] h-[17px] stroke-[1.75]" />
          </button>

          <TopHeader
            activeTab={activeTab}
            onSelectTab={setActiveTab}
          />

          {/* Layer 3: Inner rounded off-white workspace card framed inside #6E716F gray shell */}
          <main className="flex-1 min-h-0 flex flex-col bg-[#EAE9E2] overflow-hidden rounded-b-[16px]">
            <SubHeaderToolbar
              targets={targets}
              selectedTargetId={selectedTargetId}
              onSelectTarget={handleSelectTarget}
              sessions={sessions}
              activeSession={activeSession}
              onSelectSession={(id) => loadSession(id).catch((e) => showToast(e.message))}
              status={status}
              onOpenCapture={() => {
                if (!activeTarget) {
                  setSettingsMode('add');
                  return;
                }
                setCaptureOpen(true);
              }}
              onOpenSettings={() => setSettingsMode(activeTarget ? 'edit' : 'add')}
              onZoomFit={handleZoomFit}
            />

            {renderMainContent()}
          </main>
        </div>
      </div>

      {/* Subtle transient notification toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#262825] text-[#F1F1EC] border border-[#494C47] text-[12px] shadow-xl max-w-md"
        >
          {toast}
        </div>
      )}

      {captureOpen && targets.length > 0 && (
        <CaptureModal
          targets={targets}
          models={models}
          selectedTargetId={selectedTargetId ?? targets[0].id}
          selectedModelId={activeSession?.modelId ?? selectedModelId}
          onClose={() => setCaptureOpen(false)}
          onCaptured={handleCaptured}
        />
      )}

      {settingsMode && (
        <TargetSettingsModal
          target={settingsMode === 'edit' ? activeTarget : null}
          onClose={() => setSettingsMode(null)}
          onSaved={handleTargetSaved}
          onDeleted={settingsMode === 'edit' ? handleTargetDeleted : undefined}
        />
      )}
    </div>
  );
}

function DiagRow({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="border border-[#C9C8C0] bg-[#F2F1EB] rounded-lg px-3 py-2.5 flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${ok ? 'bg-[#5B8512]' : 'bg-[#8E908A]'}`}
      />
      <div className="min-w-0">
        <p className="font-semibold text-[#1E201D]">{label}</p>
        <p className="text-[11.5px] text-[#555752] font-mono break-words">{detail}</p>
      </div>
    </div>
  );
}
