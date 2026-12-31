export type ProfilerTab =
  | 'timeline'
  | 'flamegraph'
  | 'pmu'
  | 'ion'
  | 'model'
  | 'logs';

export interface TargetRecord {
  id: number;
  name: string;
  sshHost: string;
  sshUser: string;
  sshPort: number;
  coreArch: string;
  wslSdkPath: string;
  wslHostToolsPath: string;
  wslTpuEnvPath: string;
  defaultBinaryPath: string;
  defaultModelPath: string;
  ionHeapMb: number;
  createdAt: string;
}

export interface ModelOperatorRecord {
  id: number;
  modelId: number;
  orderIdx: number;
  operatorName: string;
  opType: string;
  kernelStride: string;
  inputShape: string;
  outputShape: string;
  dtype: string;
  macs: number;
  tensorMemMb: number;
  isCpuFallback: boolean;
}

export interface ModelRecord {
  id: number;
  name: string;
  cvimodelPath: string;
  mlirPath: string | null;
  inputShape: string;
  dtype: string;
  totalMacs: number;
  staticMemMb: number;
  parsedJson: string | null;
  createdAt: string;
  operators?: ModelOperatorRecord[];
}

export interface TimelineSpan {
  id: string;
  track: 'mmf' | 'cpu_pre' | 'tpu_tiu' | 'tpu_tdma' | 'cpu_post';
  label: string;
  sublabel?: string;
  startMs: number;
  durationMs: number;
  kind: 'mmf' | 'cpu' | 'tiu' | 'tdma';
  details?: Record<string, string | number>;
}

export interface CounterPoint {
  tMs: number;
  tpuUtilPct: number | null;
  ionAllocMb: number | null;
  ddrBwGbps: number | null;
}

export interface FlameNode {
  id: string;
  name: string;
  category: 'root' | 'mmf' | 'preprocess' | 'tpu_invoke' | 'postprocess' | 'runtime';
  selfMs: number;
  totalMs: number;
  samples: number;
  children: FlameNode[];
}

export interface TimelineData {
  durationMs: number;
  tpuWindowStartMs: number | null;
  tpuWindowEndMs: number | null;
  cursorDefaultMs: number;
  ionHeapMb: number;
  spans: TimelineSpan[];
  counters: CounterPoint[];
  flameGraph: FlameNode | null;
  instrumentationSource: string;
}

export interface IonHeapBlock {
  name: string;
  pool: string;
  physAddr: string;
  sizeMb: number;
  usedMb: number;
  allocs: number;
  peakMb: number;
  status: string;
}

export interface CountersDetailData {
  pmuEnabled: boolean;
  tiuCycles: number | null;
  tdmaCycles: number | null;
  tiuActivePct: number | null;
  tdmaActivePct: number | null;
  tpuPeakUtilPct: number | null;
  ddrReadBytes: number | null;
  ddrWriteBytes: number | null;
  ddrPeakBwGbps: number | null;
  ddrAvgBwGbps: number | null;
  theoreticalMaxBwGbps: number | null;
  ionTotalMb: number | null;
  ionUsedMb: number | null;
  ionPeakMb: number | null;
  ionFragmentationPct: number | null;
  vbPoolCount: number;
  vbPoolUsedMb: number | null;
  vbPoolTotalMb: number | null;
  ionHeaps: IonHeapBlock[];
  ionSummaryRaw: string;
  vbRaw: string;
  tpuUsageRaw: string;
}

export interface LogEntry {
  ts: string;
  source: 'dmesg' | 'vi' | 'vpss' | 'stdout' | 'stderr' | 'pmu';
  level: 'INFO' | 'WARN' | 'DEBUG';
  message: string;
}

export interface TraceSessionSummary {
  id: number;
  targetId: number;
  modelId: number | null;
  binaryPath: string;
  recordLabel: string;
  triggerFrame: number | null;
  fps: number | null;
  avgFrameMs: number | null;
  tpuMs: number | null;
  cpuMs: number | null;
  tiuMs: number | null;
  tdmaMs: number | null;
  tpuCycles: number | null;
  tpuFreqMhz: number | null;
  ionMemMb: number | null;
  ddrReadMb: number | null;
  ddrWriteMb: number | null;
  socTempC: number | null;
  captureMode: string;
  createdAt: string;
  targetName?: string;
  targetCoreArch?: string;
  modelName?: string | null;
  cvimodelPath?: string | null;
}

export interface TraceSessionDetail extends TraceSessionSummary {
  timeline: TimelineData;
  countersDetail: CountersDetailData;
  logs: LogEntry[];
  rawLogs: string;
  target: TargetRecord;
  model: ModelRecord | null;
  operators: ModelOperatorRecord[];
}

export interface LiveTelemetrySnapshot {
  capturedAt: string;
  targetHost: string;
  socTempC: number | null;
  tpuUsageRaw: string;
  ionSummaryRaw: string;
  vbRaw: string;
  ionHeaps: IonHeapBlock[];
  ionUsedMb: number | null;
  ionTotalMb: number | null;
  ionPeakMb: number | null;
  vbPoolCount: number;
  vbPoolUsedMb: number | null;
  vbPoolTotalMb: number | null;
  logs: LogEntry[];
}

export interface SystemStatus {
  sshReachable: boolean;
  sshMessage: string;
  modelToolAvailable: boolean;
  modelToolPath: string | null;
  detectedWorkspace: {
    sdkExists: boolean;
    hostToolsExists: boolean;
    tpuEnvExists: boolean;
    homeDir: string;
  };
  databasePath: string;
  lastCheckedAt: string;
  activeTargetHost: string | null;
  targetCount: number;
  modelCount: number;
  sessionCount: number;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  type: 'dir' | 'file' | 'symlink';
  sizeBytes: number | null;
  executable: boolean;
}

export interface BrowseDirectoryResponse {
  scope: 'local' | 'remote';
  hostLabel: string;
  currentPath: string;
  parentPath: string | null;
  homePath: string;
  entries: DirectoryEntry[];
  notice: string | null;
}

