import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { desc, eq, asc, count } from 'drizzle-orm';
import { db, initDatabase, DATABASE_PATH } from './db/index.js';
import * as schema from './db/schema.js';
import {
  targetCreateSchema,
  targetUpdateSchema,
  parseModelSchema,
  captureSchema,
  browseLocalSchema,
  browseRemoteSchema,
} from './services/validation.js';
import {
  testSshConnection,
  runCaptureSession,
  fetchLiveTelemetry,
} from './services/sshRunner.js';
import { parseModelWithWsl, detectWorkspaceTools } from './services/modelParser.js';
import { listLocalDirectory, listRemoteDirectory } from './services/fsBrowser.js';
import type {
  TraceSessionDetail,
  TimelineData,
  CountersDetailData,
  LogEntry,
  SystemStatus,
} from '../shared/types.js';

initDatabase();

const app = express();
app.use(express.json({ limit: '1mb' }));

function loadSessionDetail(sessionId: number): TraceSessionDetail | null {
  const row = db
    .select()
    .from(schema.traceSessions)
    .where(eq(schema.traceSessions.id, sessionId))
    .get();
  if (!row) return null;

  const target = db
    .select()
    .from(schema.targets)
    .where(eq(schema.targets.id, row.targetId))
    .get();
  if (!target) return null;

  const model = row.modelId
    ? db
        .select()
        .from(schema.models)
        .where(eq(schema.models.id, row.modelId))
        .get() || null
    : null;

  const operators = model
    ? db
        .select()
        .from(schema.modelOperators)
        .where(eq(schema.modelOperators.modelId, model.id))
        .orderBy(asc(schema.modelOperators.orderIdx))
        .all()
    : [];

  return {
    id: row.id,
    targetId: row.targetId,
    modelId: row.modelId,
    binaryPath: row.binaryPath,
    recordLabel: row.recordLabel,
    triggerFrame: row.triggerFrame,
    fps: row.fps,
    avgFrameMs: row.avgFrameMs,
    tpuMs: row.tpuMs,
    cpuMs: row.cpuMs,
    tiuMs: row.tiuMs,
    tdmaMs: row.tdmaMs,
    tpuCycles: row.tpuCycles,
    tpuFreqMhz: row.tpuFreqMhz,
    ionMemMb: row.ionMemMb,
    ddrReadMb: row.ddrReadMb,
    ddrWriteMb: row.ddrWriteMb,
    socTempC: row.socTempC,
    captureMode: row.captureMode,
    createdAt: row.createdAt,
    targetName: target.name,
    targetCoreArch: target.coreArch,
    modelName: model?.name ?? null,
    cvimodelPath: model?.cvimodelPath ?? null,
    timeline: JSON.parse(row.rawTimelineJson) as TimelineData,
    countersDetail: JSON.parse(row.rawCountersJson) as CountersDetailData,
    logs: JSON.parse(row.rawLogs) as LogEntry[],
    rawLogs: row.rawLogs,
    target,
    model,
    operators,
  };
}

// --- Lightweight Health Check (used by Natify & uptime probes) ---
app.get('/api/health', (_req, res) => {
  res.status(200).json({
    ok: true,
    status: 'ok',
    app: 'EdgeVisionPerformanceProfiler',
    timestamp: new Date().toISOString(),
  });
});

// --- Real Environment & Hardware Status ---
app.get('/api/status', async (_req, res) => {
  try {
    const firstTarget = db
      .select()
      .from(schema.targets)
      .orderBy(asc(schema.targets.id))
      .get();

    const targetCount = db.select({ value: count() }).from(schema.targets).get()?.value ?? 0;
    const modelCount = db.select({ value: count() }).from(schema.models).get()?.value ?? 0;
    const sessionCount = db.select({ value: count() }).from(schema.traceSessions).get()?.value ?? 0;

    const ws = await detectWorkspaceTools({
      wslSdkPath: firstTarget?.wslSdkPath,
      wslHostToolsPath: firstTarget?.wslHostToolsPath,
      wslTpuEnvPath: firstTarget?.wslTpuEnvPath,
    });

    const probe = firstTarget
      ? await testSshConnection(firstTarget)
      : { reachable: false, message: 'No target board configured yet.' };

    const status: SystemStatus = {
      sshReachable: probe.reachable,
      sshMessage: probe.message,
      modelToolAvailable: ws.modelToolAvailable,
      modelToolPath: ws.modelToolPath,
      detectedWorkspace: {
        sdkExists: ws.sdkExists,
        hostToolsExists: ws.hostToolsExists,
        tpuEnvExists: ws.tpuEnvExists,
        homeDir: ws.homeDir,
      },
      databasePath: DATABASE_PATH,
      lastCheckedAt: new Date().toISOString(),
      activeTargetHost: firstTarget
        ? `${firstTarget.sshUser}@${firstTarget.sshHost}:${firstTarget.sshPort}`
        : null,
      targetCount,
      modelCount,
      sessionCount,
    };
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to probe host/target status',
    });
  }
});

// --- Targets CRUD ---
app.get('/api/targets', (_req, res) => {
  const rows = db.select().from(schema.targets).orderBy(asc(schema.targets.id)).all();
  res.json(rows);
});

app.post('/api/targets', (req, res) => {
  const parsed = targetCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid target data' });
    return;
  }
  const inserted = db
    .insert(schema.targets)
    .values({
      ...parsed.data,
      createdAt: new Date().toISOString(),
    })
    .returning()
    .get();
  res.status(201).json(inserted);
});

app.put('/api/targets/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid target id' });
    return;
  }
  const parsed = targetUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid target data' });
    return;
  }
  const updated = db
    .update(schema.targets)
    .set(parsed.data)
    .where(eq(schema.targets.id, id))
    .returning()
    .get();
  if (!updated) {
    res.status(404).json({ error: 'Target not found' });
    return;
  }
  res.json(updated);
});

app.delete('/api/targets/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid target id' });
    return;
  }
  const deleted = db
    .delete(schema.targets)
    .where(eq(schema.targets.id, id))
    .returning()
    .get();
  if (!deleted) {
    res.status(404).json({ error: 'Target not found' });
    return;
  }
  res.json({ deletedId: id });
});

app.post('/api/targets/:id/test-ssh', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid target id' });
    return;
  }
  const target = db.select().from(schema.targets).where(eq(schema.targets.id, id)).get();
  if (!target) {
    res.status(404).json({ error: 'Target not found' });
    return;
  }
  const result = await testSshConnection(target);
  res.json(result);
});

app.get('/api/targets/:id/live-telemetry', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid target id' });
    return;
  }
  const target = db.select().from(schema.targets).where(eq(schema.targets.id, id)).get();
  if (!target) {
    res.status(404).json({ error: 'Target not found' });
    return;
  }
  try {
    const snapshot = await fetchLiveTelemetry(target);
    res.json(snapshot);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to fetch live telemetry over SSH',
    });
  }
});

// --- Filesystem Browser (WSL2 / Local & Remote SSH) ---
app.post('/api/fs/local', async (req, res) => {
  const parsed = browseLocalSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid local browse path' });
    return;
  }
  try {
    const listing = await listLocalDirectory(parsed.data.path, parsed.data.mode);
    res.json(listing);
  } catch (err) {
    res.status(422).json({
      error: err instanceof Error ? err.message : 'Unable to read local/WSL2 directory',
    });
  }
});

app.post('/api/fs/remote', async (req, res) => {
  const parsed = browseRemoteSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid remote browse request' });
    return;
  }

  let sshTarget: { sshHost: string; sshUser: string; sshPort: number } | null = null;
  if (parsed.data.sshHost && parsed.data.sshUser) {
    sshTarget = {
      sshHost: parsed.data.sshHost,
      sshUser: parsed.data.sshUser,
      sshPort: parsed.data.sshPort ?? 22,
    };
  } else if (parsed.data.targetId) {
    const row = db
      .select()
      .from(schema.targets)
      .where(eq(schema.targets.id, parsed.data.targetId))
      .get();
    if (!row) {
      res.status(404).json({ error: 'Target board not found' });
      return;
    }
    sshTarget = {
      sshHost: row.sshHost,
      sshUser: row.sshUser,
      sshPort: row.sshPort,
    };
  }

  if (!sshTarget) {
    res.status(400).json({ error: 'Specify targetId or SSH host/user to browse remote Milk-V Duo S.' });
    return;
  }

  try {
    const listing = await listRemoteDirectory(sshTarget, parsed.data.path, parsed.data.mode);
    res.json(listing);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to browse remote board over SSH',
    });
  }
});

// --- Models & Real WSL2 Static Parser ---
app.get('/api/models', (_req, res) => {
  const modelRows = db.select().from(schema.models).orderBy(asc(schema.models.id)).all();
  const withOps = modelRows.map((m) => ({
    ...m,
    operators: db
      .select()
      .from(schema.modelOperators)
      .where(eq(schema.modelOperators.modelId, m.id))
      .orderBy(asc(schema.modelOperators.orderIdx))
      .all(),
  }));
  res.json(withOps);
});

app.post('/api/models/parse', async (req, res) => {
  const parsed = parseModelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid model path' });
    return;
  }

  try {
    const result = await parseModelWithWsl({
      name: parsed.data.name,
      cvimodelPath: parsed.data.cvimodelPath,
      mlirPath: parsed.data.mlirPath || undefined,
      wslTpuEnvPath: parsed.data.wslTpuEnvPath,
      wslHostToolsPath: parsed.data.wslHostToolsPath,
    });

    const created = db
      .insert(schema.models)
      .values({
        name: result.name,
        cvimodelPath: parsed.data.cvimodelPath,
        mlirPath: parsed.data.mlirPath || null,
        inputShape: result.inputShape,
        dtype: result.dtype,
        totalMacs: result.totalMacs,
        staticMemMb: result.staticMemMb,
        parsedJson: JSON.stringify(result.parsedJson),
        createdAt: new Date().toISOString(),
      })
      .returning()
      .get();

    const ops = result.operators.map((op) =>
      db
        .insert(schema.modelOperators)
        .values({
          modelId: created.id,
          ...op,
        })
        .returning()
        .get()
    );

    res.status(201).json({
      source: result.source,
      model: { ...created, operators: ops },
    });
  } catch (err) {
    res.status(422).json({
      error: err instanceof Error ? err.message : 'Model parsing failed',
    });
  }
});

// --- Trace Sessions ---
app.get('/api/sessions', (_req, res) => {
  const rows = db
    .select()
    .from(schema.traceSessions)
    .orderBy(desc(schema.traceSessions.id))
    .all();

  const targetsMap = new Map(
    db.select().from(schema.targets).all().map((t) => [t.id, t])
  );
  const modelsMap = new Map(
    db.select().from(schema.models).all().map((m) => [m.id, m])
  );

  res.json(
    rows.map((r) => ({
      id: r.id,
      targetId: r.targetId,
      modelId: r.modelId,
      binaryPath: r.binaryPath,
      recordLabel: r.recordLabel,
      triggerFrame: r.triggerFrame,
      fps: r.fps,
      avgFrameMs: r.avgFrameMs,
      tpuMs: r.tpuMs,
      cpuMs: r.cpuMs,
      tiuMs: r.tiuMs,
      tdmaMs: r.tdmaMs,
      tpuCycles: r.tpuCycles,
      tpuFreqMhz: r.tpuFreqMhz,
      ionMemMb: r.ionMemMb,
      ddrReadMb: r.ddrReadMb,
      ddrWriteMb: r.ddrWriteMb,
      socTempC: r.socTempC,
      captureMode: r.captureMode,
      createdAt: r.createdAt,
      targetName: targetsMap.get(r.targetId)?.name,
      targetCoreArch: targetsMap.get(r.targetId)?.coreArch,
      modelName: r.modelId ? modelsMap.get(r.modelId)?.name ?? null : null,
      cvimodelPath: r.modelId ? modelsMap.get(r.modelId)?.cvimodelPath ?? null : null,
    }))
  );
});

app.get('/api/sessions/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid session id' });
    return;
  }
  const detail = loadSessionDetail(id);
  if (!detail) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(detail);
});

app.delete('/api/sessions/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid session id' });
    return;
  }
  const deleted = db
    .delete(schema.traceSessions)
    .where(eq(schema.traceSessions.id, id))
    .returning()
    .get();
  if (!deleted) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json({ deletedId: id });
});

app.get('/api/sessions/:id/export', (req, res) => {
  const id = Number(req.params.id);
  const format = String(req.query.format || 'json').toLowerCase();
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid session id' });
    return;
  }
  const detail = loadSessionDetail(id);
  if (!detail) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  if (format === 'csv') {
    const header = 'operator,type,kernel_stride,input_shape,output_shape,dtype,macs_m,tensor_mem_mb,cpu_fallback';
    const csvRows = detail.operators.map((op) =>
      [
        `"${op.operatorName.replace(/"/g, '""')}"`,
        `"${op.opType.replace(/"/g, '""')}"`,
        `"${op.kernelStride.replace(/"/g, '""')}"`,
        `"${op.inputShape}"`,
        `"${op.outputShape}"`,
        op.dtype,
        op.macs,
        op.tensorMemMb,
        op.isCpuFallback ? 'true' : 'false',
      ].join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="edge-vision-record-${id}.csv"`);
    res.send([header, ...csvRows].join('\n'));
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="edge-vision-record-${id}.json"`);
  res.json(detail);
});

app.get('/api/logs', (req, res) => {
  const sessionId = Number(req.query.sessionId);
  const targetRow = Number.isInteger(sessionId) && sessionId > 0
    ? db.select().from(schema.traceSessions).where(eq(schema.traceSessions.id, sessionId)).get()
    : db.select().from(schema.traceSessions).orderBy(desc(schema.traceSessions.id)).get();

  if (!targetRow) {
    res.json({ logs: [] });
    return;
  }
  res.json({
    sessionId: targetRow.id,
    recordLabel: targetRow.recordLabel,
    logs: JSON.parse(targetRow.rawLogs) as LogEntry[],
  });
});

// --- Real SSH Hardware Capture ONLY (zero offline fallback) ---
app.post('/api/capture', async (req, res) => {
  const parsed = captureSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid capture request' });
    return;
  }

  const target = db
    .select()
    .from(schema.targets)
    .where(eq(schema.targets.id, parsed.data.targetId))
    .get();
  if (!target) {
    res.status(404).json({ error: 'Selected target board not found' });
    return;
  }

  const model = parsed.data.modelId
    ? db.select().from(schema.models).where(eq(schema.models.id, parsed.data.modelId)).get()
    : undefined;

  const existingCount = db.select({ value: count() }).from(schema.traceSessions).get()?.value ?? 0;
  const nextNumber = existingCount + 1;

  try {
    const result = await runCaptureSession({
      target,
      binaryPath: parsed.data.binaryPath,
      cvimodelPath: parsed.data.cvimodelPath || undefined,
      extraArgs: parsed.data.extraArgs,
      enablePmu: parsed.data.enablePmu,
    });

    const durationTag =
      result.avgFrameMs !== null ? ` (${result.avgFrameMs.toFixed(1)} ms frame)` : '';
    const recordTitle = parsed.data.label
      ? `${parsed.data.label}${durationTag}`
      : `Record #${String(nextNumber).padStart(3, '0')}${durationTag}`;

    const inserted = db
      .insert(schema.traceSessions)
      .values({
        targetId: target.id,
        modelId: model?.id ?? null,
        binaryPath: parsed.data.binaryPath,
        recordLabel: recordTitle,
        triggerFrame: result.triggerFrame,
        fps: result.fps,
        avgFrameMs: result.avgFrameMs,
        tpuMs: result.tpuMs,
        cpuMs: result.cpuMs,
        tiuMs: result.tiuMs,
        tdmaMs: result.tdmaMs,
        tpuCycles: result.tpuCycles,
        tpuFreqMhz: result.tpuFreqMhz,
        ionMemMb: result.ionMemMb,
        ddrReadMb: result.ddrReadMb,
        ddrWriteMb: result.ddrWriteMb,
        socTempC: result.socTempC,
        captureMode: result.mode,
        rawTimelineJson: JSON.stringify(result.timeline),
        rawCountersJson: JSON.stringify(result.countersDetail),
        rawLogs: JSON.stringify(result.logs),
        createdAt: new Date().toISOString(),
      })
      .returning()
      .get();

    const detail = loadSessionDetail(inserted.id);
    res.status(201).json({ session: detail, mode: result.mode });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Remote SSH capture failed',
    });
  }
});

async function start() {
  const port = Number(
    process.env.EDGEVISIONPERFORMANCEPROFILER_PORT || process.env.PORT || 3000
  );
  const host = process.env.HOST || '0.0.0.0';
  const distDir = path.resolve(import.meta.dirname, '..', 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'index.html'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, host, () => {
    console.log(`Edge Vision — Performance Profiler running on http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Edge Vision server:', err);
  process.exit(1);
});
