import type {
  TargetRecord,
  ModelRecord,
  TraceSessionSummary,
  TraceSessionDetail,
  SystemStatus,
  LogEntry,
  LiveTelemetrySnapshot,
  BrowseDirectoryResponse,
} from '../../shared/types';

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getStatus: () => jsonRequest<SystemStatus>('/api/status'),

  getTargets: () => jsonRequest<TargetRecord[]>('/api/targets'),
  createTarget: (payload: Omit<TargetRecord, 'id' | 'createdAt'>) =>
    jsonRequest<TargetRecord>('/api/targets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTarget: (id: number, payload: Partial<Omit<TargetRecord, 'id' | 'createdAt'>>) =>
    jsonRequest<TargetRecord>(`/api/targets/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTarget: (id: number) =>
    jsonRequest<{ deletedId: number }>(`/api/targets/${id}`, { method: 'DELETE' }),
  testSsh: (id: number) =>
    jsonRequest<{ reachable: boolean; message: string; latencyMs?: number; kernelInfo?: string }>(
      `/api/targets/${id}/test-ssh`,
      { method: 'POST' }
    ),
  getLiveTelemetry: (id: number) =>
    jsonRequest<LiveTelemetrySnapshot>(`/api/targets/${id}/live-telemetry`),

  getModels: () => jsonRequest<ModelRecord[]>('/api/models'),
  parseModel: (payload: {
    name?: string;
    cvimodelPath: string;
    mlirPath?: string;
    wslTpuEnvPath?: string;
    wslHostToolsPath?: string;
  }) =>
    jsonRequest<{ source: string; model: ModelRecord }>('/api/models/parse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSessions: () => jsonRequest<TraceSessionSummary[]>('/api/sessions'),
  getSession: (id: number) => jsonRequest<TraceSessionDetail>(`/api/sessions/${id}`),
  deleteSession: (id: number) =>
    jsonRequest<{ deletedId: number }>(`/api/sessions/${id}`, { method: 'DELETE' }),

  capture: (payload: {
    targetId: number;
    modelId?: number;
    binaryPath: string;
    cvimodelPath?: string;
    extraArgs?: string[];
    enablePmu: boolean;
    timeoutSec?: number;
    label?: string;
  }) =>
    jsonRequest<{ session: TraceSessionDetail; mode: 'live-ssh' }>('/api/capture', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getLogs: (sessionId?: number) =>
    jsonRequest<{ sessionId?: number; recordLabel?: string; logs: LogEntry[] }>(
      sessionId ? `/api/logs?sessionId=${sessionId}` : '/api/logs'
    ),

  exportUrl: (sessionId: number, format: 'json' | 'csv') =>
    `/api/sessions/${sessionId}/export?format=${format}`,

  browseLocal: (payload: { path?: string; mode?: 'dir' | 'file' | 'any' }) =>
    jsonRequest<BrowseDirectoryResponse>('/api/fs/local', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  browseRemote: (payload: {
    targetId?: number;
    sshHost?: string;
    sshUser?: string;
    sshPort?: number;
    path?: string;
    mode?: 'dir' | 'file' | 'any';
  }) =>
    jsonRequest<BrowseDirectoryResponse>('/api/fs/remote', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

