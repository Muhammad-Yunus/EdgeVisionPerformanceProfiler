import type {
  TargetRecord,
  TimelineData,
  TimelineSpan,
  CounterPoint,
  CountersDetailData,
  IonHeapBlock,
  LogEntry,
  LiveTelemetrySnapshot,
} from '../../shared/types.js';
import { shellSingleQuote } from './validation.js';
import { runSshCommand } from './wslBridge.js';

export interface SshProbeResult {
  reachable: boolean;
  message: string;
  latencyMs?: number;
  kernelInfo?: string;
}

export interface CaptureOutput {
  mode: 'live-ssh';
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
  timeline: TimelineData;
  countersDetail: CountersDetailData;
  logs: LogEntry[];
}

export async function testSshConnection(
  target: Pick<TargetRecord, 'sshHost' | 'sshUser' | 'sshPort'>
): Promise<SshProbeResult> {
  const started = Date.now();
  try {
    const { stdout } = await runSshCommand(
      target,
      'uname -sr && cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || true',
      { timeoutMs: 5500, maxBuffer: 64 * 1024 }
    );
    const lines = stdout.trim().split('\n').filter(Boolean);
    return {
      reachable: true,
      latencyMs: Date.now() - started,
      kernelInfo: lines[0] || 'Linux',
      message: `Connected to ${target.sshUser}@${target.sshHost}:${target.sshPort}`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Connection failed';
    return {
      reachable: false,
      latencyMs: Date.now() - started,
      message: reason.includes('ENOENT')
        ? 'SSH client binary not found on this host.'
        : `Cannot reach ${target.sshUser}@${target.sshHost}:${target.sshPort} via passwordless SSH (${reason.split('\n')[0]}).`,
    };
  }
}

const TELEMETRY_SNIPPET = [
  'echo "===TPU_PROFILING==="',
  'cat /proc/tpu/usage_profiling 2>/dev/null || true',
  'echo "===ION_SUMMARY==="',
  'cat /sys/kernel/debug/ion/cvi_carveout_heap_dump/summary 2>/dev/null || true',
  'echo "===VB_INFO==="',
  'cat /proc/cvitek/vb 2>/dev/null || true',
  'echo "===VI_INFO==="',
  'cat /proc/cvitek/vi 2>/dev/null | head -n 60 || true',
  'echo "===VPSS_INFO==="',
  'cat /proc/cvitek/vpss 2>/dev/null | head -n 60 || true',
  'echo "===THERMAL==="',
  'cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || true',
  'echo "===DMESG==="',
  'dmesg 2>/dev/null | tail -n 80 || true',
].join('; ');

export async function fetchLiveTelemetry(
  target: TargetRecord
): Promise<LiveTelemetrySnapshot> {
  const { stdout, stderr } = await runSshCommand(
    target,
    TELEMETRY_SNIPPET,
    { timeoutMs: 12000, maxBuffer: 2 * 1024 * 1024 }
  );

  const sections = splitTelemetrySections(stdout);
  const ion = parseIonSummary(sections.ionRaw, target.ionHeapMb);
  const vb = parseVbInfo(sections.vbRaw);
  const tempC = parseThermal(sections.thermalRaw);
  const nowTs = new Date().toISOString().slice(11, 23);

  const logs: LogEntry[] = [
    ...sections.viRaw.split('\n').filter(Boolean).map((m) => ({
      ts: nowTs, source: 'vi' as const, level: 'INFO' as const, message: m,
    })),
    ...sections.vpssRaw.split('\n').filter(Boolean).map((m) => ({
      ts: nowTs, source: 'vpss' as const, level: 'INFO' as const, message: m,
    })),
    ...sections.dmesgRaw.split('\n').filter(Boolean).map((m) => ({
      ts: nowTs,
      source: 'dmesg' as const,
      level: /error|fail|warn|timeout/i.test(m) ? ('WARN' as const) : ('INFO' as const),
      message: m,
    })),
    ...stderr.split('\n').filter(Boolean).map((m) => ({
      ts: nowTs, source: 'stderr' as const, level: 'WARN' as const, message: m,
    })),
  ];

  return {
    capturedAt: new Date().toISOString(),
    targetHost: `${target.sshUser}@${target.sshHost}:${target.sshPort}`,
    socTempC: tempC,
    tpuUsageRaw: sections.tpuRaw,
    ionSummaryRaw: sections.ionRaw,
    vbRaw: sections.vbRaw,
    ionHeaps: ion.heaps,
    ionUsedMb: ion.usedMb,
    ionTotalMb: ion.totalMb,
    ionPeakMb: ion.peakMb,
    vbPoolCount: vb.poolCount,
    vbPoolUsedMb: vb.usedMb,
    vbPoolTotalMb: vb.totalMb,
    logs,
  };
}

export async function runCaptureSession(opts: {
  target: TargetRecord;
  binaryPath: string;
  cvimodelPath?: string;
  extraArgs?: string[];
  enablePmu: boolean;
  timeoutSec?: number;
}): Promise<CaptureOutput> {
  const probe = await testSshConnection(opts.target);
  if (!probe.reachable) {
    throw new Error(probe.message);
  }

  const args: string[] = [];
  if (opts.cvimodelPath) args.push(shellSingleQuote(opts.cvimodelPath));
  if (opts.extraArgs) {
    for (const a of opts.extraArgs) args.push(shellSingleQuote(a));
  }

  const binDir = opts.binaryPath.includes('/')
    ? opts.binaryPath.slice(0, opts.binaryPath.lastIndexOf('/')) || '/'
    : '.';
  const libCandidates = Array.from(
    new Set([
      '/mnt/system/lib',
      '/mnt/system/usr/lib',
      '/mnt/system/usr/lib/3rd',
      binDir,
      `${binDir === '/' ? '' : binDir}/lib`,
      `${binDir === '/' ? '' : binDir}/libs`,
      '/mnt/data/lib',
      '/usr/local/lib',
      '/usr/lib',
      '/lib',
    ])
  );

  // Non-interactive SSH skips /etc/profile; construct LD_LIBRARY_PATH matching Milk-V Duo S runner.sh
  const envSetup = [
    'EV_LD=""',
    ...libCandidates.map(
      (d) => `[ -d ${shellSingleQuote(d)} ] && EV_LD="\${EV_LD:+$EV_LD:}"${shellSingleQuote(d)}`
    ),
    'if [ -n "${LD_LIBRARY_PATH:-}" ]; then EV_LD="${EV_LD:+$EV_LD:}$LD_LIBRARY_PATH"; fi',
    'export LD_LIBRARY_PATH="$EV_LD"',
    ...(opts.enablePmu ? ['export TPU_ENABLE_PMU=1'] : []),
    `cd ${shellSingleQuote(binDir)} 2>/dev/null || true`,
    `if [ -f ${shellSingleQuote(`${binDir === '/' ? '' : binDir}/pinmux_setup.sh`)} ]; then sh ${shellSingleQuote(`${binDir === '/' ? '' : binDir}/pinmux_setup.sh`)} >/dev/null 2>&1 || true; fi`,
  ].join('; ');

  const remoteTimeoutSec = Math.max(5, Math.min(180, Math.round(opts.timeoutSec ?? 30)));
  const binCmd = `${shellSingleQuote(opts.binaryPath)}${args.length ? ' ' + args.join(' ') : ''}`;
  const binBase = opts.binaryPath.includes('/')
    ? opts.binaryPath.slice(opts.binaryPath.lastIndexOf('/') + 1)
    : opts.binaryPath;

  // SG2000-safe lifecycle (aligned with Milk-V Duo S runner.sh):
  // - Stop any prior instance using SIGUSR1 (VENC-only release) -> SIGKILL; NEVER send SIGTERM/SIGINT
  //   which triggers double-release hangs on SG2000.
  // - Capture stdout/stderr to temp files so background children never hold SSH pipes open.
  // - Detect kernel-stuck processes that survive SIGKILL and report clearly instead of hanging.
  const remoteCmd = [
    envSetup,
    `EV_BIN_NAME=${shellSingleQuote(binBase)}`,
    'EV_OUT="/tmp/.ev_out_$$.log"',
    'EV_ERR="/tmp/.ev_err_$$.log"',
    'EV_TO_FLAG="/tmp/.ev_to_$$"',
    'EV_STUCK=0',
    'EV_TIMED_OUT=0',
    'BIN_PID=""',
    'WATCH_PID=""',
    'rm -f "$EV_OUT" "$EV_ERR" "$EV_TO_FLAG"',
    // Safely stop existing stray instance of the same binary (SIGUSR1 -> wait 2.5s -> SIGKILL)
    'if command -v pidof >/dev/null 2>&1; then EV_PREV="$(pidof "$EV_BIN_NAME" 2>/dev/null || true)"; if [ -n "$EV_PREV" ]; then kill -USR1 $EV_PREV 2>/dev/null || true; i=0; while [ "$i" -lt 25 ]; do EV_ALIVE=0; for p in $EV_PREV; do kill -0 "$p" 2>/dev/null && EV_ALIVE=1; done; [ "$EV_ALIVE" -eq 0 ] && break; sleep 0.1 2>/dev/null || { sleep 1; i=$((i + 9)); }; i=$((i + 1)); done; kill -KILL $EV_PREV 2>/dev/null || true; sleep 0.5 2>/dev/null || sleep 1; EV_STILL=""; for p in $EV_PREV; do kill -0 "$p" 2>/dev/null && EV_STILL="$EV_STILL $p"; done; if [ -n "$EV_STILL" ]; then echo "===EV_META==="; echo "exit_code=7"; echo "timed_out=0"; echo "kernel_stuck=1"; echo "stuck_pid=$EV_STILL"; exit 0; fi; fi; fi',
    'EV_RUN=""',
    'command -v stdbuf >/dev/null 2>&1 && EV_RUN="stdbuf -oL -eL"',
    `trap 'rm -f "$EV_TO_FLAG"; [ -n "$WATCH_PID" ] && kill "$WATCH_PID" 2>/dev/null || true; if [ -n "$BIN_PID" ]; then kill -USR1 "$BIN_PID" 2>/dev/null || true; sleep 1; kill -KILL "$BIN_PID" 2>/dev/null || true; fi' HUP INT TERM`,
    'T_START=$(date +%s%N 2>/dev/null || echo 0)',
    `DUOS_MQTT_HOST="\${DUOS_MQTT_HOST:-127.0.0.1}" DUOS_MQTT_PORT="\${DUOS_MQTT_PORT:-1883}" $EV_RUN ${binCmd} >"$EV_OUT" 2>"$EV_ERR" </dev/null &`,
    'BIN_PID=$!',
    `(i=0; while [ "$i" -lt ${remoteTimeoutSec} ]; do kill -0 "$BIN_PID" 2>/dev/null || exit 0; sleep 1; i=$((i + 1)); done; : > "$EV_TO_FLAG"; kill -USR1 "$BIN_PID" 2>/dev/null || true; j=0; while [ "$j" -lt 25 ]; do kill -0 "$BIN_PID" 2>/dev/null || exit 0; sleep 0.1 2>/dev/null || { sleep 1; j=$((j + 9)); }; j=$((j + 1)); done; kill -KILL "$BIN_PID" 2>/dev/null || true) </dev/null >/dev/null 2>&1 &`,
    'WATCH_PID=$!',
    // Wait up to remoteTimeoutSec + 5s in case process survives SIGKILL (D-state kernel stuck)
    'EV_WAIT=0',
    `EV_MAX_WAIT=$((${remoteTimeoutSec} + 6))`,
    'while kill -0 "$BIN_PID" 2>/dev/null && [ "$EV_WAIT" -lt "$EV_MAX_WAIT" ]; do sleep 1; EV_WAIT=$((EV_WAIT + 1)); done',
    'if kill -0 "$BIN_PID" 2>/dev/null; then EV_STUCK=1; EV_TIMED_OUT=1; EXIT_CODE=7; else wait "$BIN_PID" 2>/dev/null; EXIT_CODE=$?; fi',
    'kill "$WATCH_PID" 2>/dev/null || true',
    'BIN_PID=""',
    'WATCH_PID=""',
    '[ -f "$EV_TO_FLAG" ] && EV_TIMED_OUT=1',
    'T_END=$(date +%s%N 2>/dev/null || echo 0)',
    'tail -c 262144 "$EV_OUT" 2>/dev/null || true',
    'echo ""',
    'echo "===EV_STDERR==="',
    'tail -c 65536 "$EV_ERR" 2>/dev/null || true',
    'echo ""',
    'rm -f "$EV_OUT" "$EV_ERR" "$EV_TO_FLAG"',
    'echo "===EV_META==="',
    'echo "exit_code=$EXIT_CODE"',
    'echo "timed_out=$EV_TIMED_OUT"',
    'echo "kernel_stuck=$EV_STUCK"',
    'echo "wall_start_ns=$T_START"',
    'echo "wall_end_ns=$T_END"',
    TELEMETRY_SNIPPET,
  ].join('; ');

  let stdout = '';
  let stderr = '';
  try {
    const res = await runSshCommand(
      opts.target,
      remoteCmd,
      { timeoutMs: (remoteTimeoutSec + 15) * 1000, maxBuffer: 4 * 1024 * 1024 }
    );
    stdout = res.stdout;
    stderr = res.stderr;
  } catch (err) {
    const e = err as {
      killed?: boolean;
      signal?: string | null;
      code?: number | string | null;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    const outTail = String(e.stdout || '').trim().split('\n').filter(Boolean).slice(-5).join(' | ');
    const errTail = String(e.stderr || '').trim().split('\n').filter(Boolean).slice(-5).join(' | ');
    const details = errTail || outTail;
    if (e.killed || e.signal === 'SIGTERM') {
      throw new Error(
        `SSH capture timed out after ${remoteTimeoutSec + 15}s waiting for ${opts.binaryPath}. Pass a frame limit in Extra CLI Args (e.g. --frames 100) or verify the binary does not stall on hardware.${details ? `\nLast output: ${details}` : ''}`
      );
    }
    const cleanMsg = (e.message || 'SSH execution failed').split('\n').filter((l) => !l.startsWith('Command failed:')).join(' | ').trim();
    throw new Error(
      `SSH capture failed (code ${e.code ?? 'unknown'})${details ? `: ${details}` : cleanMsg ? `: ${cleanMsg}` : ''}`
    );
  }

  const sections = splitTelemetrySections(stdout);
  const meta = parseMetaSection(sections.metaRaw);
  const combinedStderr = [stderr.trim(), sections.stderrRaw.trim()].filter(Boolean).join('\n');

  if (meta.kernelStuck === 1) {
    const pidHint = meta.stuckPid ? ` (pid=${meta.stuckPid})` : '';
    throw new Error(
      `${binBase}${pidHint} survived SIGUSR1 and SIGKILL (kernel-stuck on SG2000 / exFAT). Reboot the Milk-V Duo S board and retry.`
    );
  }

  const wallElapsedMs =
    meta.wallStartNs && meta.wallEndNs && meta.wallEndNs > meta.wallStartNs
      ? Number(((meta.wallEndNs - meta.wallStartNs) / 1_000_000).toFixed(2))
      : null;

  const pmu = parseTpuPmu(sections.beforeMeta, sections.tpuRaw);
  const ion = parseIonSummary(sections.ionRaw, opts.target.ionHeapMb);
  const vb = parseVbInfo(sections.vbRaw);
  const tempC = parseThermal(sections.thermalRaw);
  const stageMarkers = parseStructuredStageMarkers(sections.beforeMeta);

  const hasRealCaptureData =
    stageMarkers.spans.length > 0 ||
    pmu.tpuMs !== null ||
    pmu.tiuMs !== null ||
    pmu.tdmaMs !== null ||
    pmu.tpuFreqMhz !== null ||
    pmu.tpuCyclesM !== null ||
    pmu.ddrReadMb !== null ||
    pmu.avgBwGbps !== null;

  const stoppedAfterWindow = meta.timedOut === 1;

  if (stoppedAfterWindow && !hasRealCaptureData) {
    const errTail = combinedStderr.split('\n').filter(Boolean).slice(-15).join('\n');
    const outTail = sections.beforeMeta.trim().split('\n').filter(Boolean).slice(-15).join('\n');
    const detailBlocks = [
      errTail ? `[stderr]\n${errTail}` : '',
      outTail ? `[stdout]\n${outTail}` : '',
    ].filter(Boolean).join('\n\n');
    throw new Error(
      `Remote binary did not exit within ${remoteTimeoutSec}s and emitted no PMU or [EV_TRACE] telemetry.\nNote: Stopped with SIGUSR1 -> SIGKILL (never SIGTERM/SIGINT). Check stderr/stdout below or increase Capture Window (s).\n${detailBlocks ? `\n${detailBlocks}` : ''}`
    );
  }
  if (!stoppedAfterWindow && meta.exitCode !== null && meta.exitCode !== 0) {
    const errPreview = (combinedStderr || sections.beforeMeta.trim()).split('\n').filter(Boolean).slice(-15).join('\n');
    throw new Error(
      `Remote binary exited with code ${meta.exitCode}${errPreview ? `:\n${errPreview}` : ''}`
    );
  }

  // Derive strictly truthful aggregate metrics (null when not emitted by target)
  const avgFrameMs =
    stageMarkers.frameMs ?? pmu.totalFrameMs ?? null;
  const tiuMs = pmu.tiuMs;
  const tdmaMs = pmu.tdmaMs;
  const tpuMs =
    pmu.tpuMs ??
    (tiuMs !== null && tdmaMs !== null ? Number((tiuMs + tdmaMs).toFixed(2)) : null);
  const cpuMs =
    avgFrameMs !== null && tpuMs !== null && avgFrameMs >= tpuMs
      ? Number((avgFrameMs - tpuMs).toFixed(2))
      : stageMarkers.cpuTotalMs;
  const fps =
    pmu.fps ?? (avgFrameMs !== null && avgFrameMs > 0 ? Number((1000 / avgFrameMs).toFixed(1)) : null);

  // Build timeline spans strictly from real emitted stage markers and real PMU summaries
  const spans: TimelineSpan[] = [...stageMarkers.spans];
  let tpuWindowStartMs: number | null = stageMarkers.tpuStartMs;
  let tpuWindowEndMs: number | null = stageMarkers.tpuEndMs;

  if (tpuMs !== null && !spans.some((s) => s.track === 'tpu_tiu' || s.track === 'tpu_tdma')) {
    const start = tpuWindowStartMs ?? 0;
    tpuWindowStartMs = start;
    tpuWindowEndMs = Number((start + tpuMs).toFixed(2));
    if (tiuMs !== null) {
      spans.push({
        id: 'pmu-tiu-agg',
        track: 'tpu_tiu',
        label: 'TIU Compute Active (PMU)',
        sublabel: `(${tiuMs.toFixed(2)} ms)`,
        startMs: start,
        durationMs: tiuMs,
        kind: 'tiu',
        details: {
          Source: 'TPU_ENABLE_PMU=1 hardware aggregate',
          Duration: `${tiuMs.toFixed(2)} ms`,
          ...(pmu.tpuFreqMhz ? { Frequency: `${pmu.tpuFreqMhz} MHz` } : {}),
          ...(pmu.tiuCycles !== null ? { Cycles: `${pmu.tiuCycles.toLocaleString()}` } : {}),
          ...(pmu.tiuActivePct !== null ? { Utilization: `${pmu.tiuActivePct.toFixed(2)}%` } : {}),
        },
      });
    }
    if (tdmaMs !== null) {
      spans.push({
        id: 'pmu-tdma-agg',
        track: 'tpu_tdma',
        label: 'TDMA Transfer Active (PMU)',
        sublabel: `(${tdmaMs.toFixed(2)} ms)`,
        startMs: start,
        durationMs: tdmaMs,
        kind: 'tdma',
        details: {
          Source: 'TPU_ENABLE_PMU=1 hardware aggregate',
          Duration: `${tdmaMs.toFixed(2)} ms`,
          ...(pmu.tdmaCycles !== null ? { Cycles: `${pmu.tdmaCycles.toLocaleString()}` } : {}),
          ...(pmu.tdmaActivePct !== null ? { Utilization: `${pmu.tdmaActivePct.toFixed(2)}%` } : {}),
          ...(pmu.ddrReadMb !== null ? { Inference_Data: `${pmu.ddrReadMb.toFixed(2)} MB` } : {}),
          ...(pmu.avgBwGbps !== null ? { Inference_BW: `${pmu.avgBwGbps.toFixed(2)} GB/s` } : {}),
        },
      });
    }
    if (tiuMs === null && tdmaMs === null) {
      spans.push({
        id: 'pmu-tpu-total',
        track: 'tpu_tiu',
        label: 'CVI_NN_Forward (measured)',
        sublabel: `(${tpuMs.toFixed(2)} ms)`,
        startMs: start,
        durationMs: tpuMs,
        kind: 'tiu',
        details: { Source: 'Measured TPU invocation window' },
      });
    }
  }

  const maxSpanEnd = spans.reduce(
    (max, s) => Math.max(max, s.startMs + s.durationMs),
    avgFrameMs ?? tpuMs ?? wallElapsedMs ?? 0
  );
  const durationMs = maxSpanEnd > 0 ? Number((Math.ceil(maxSpanEnd / 5) * 5).toFixed(1)) : 0;

  // Build real counter series ONLY from real samples emitted by stdout/proc
  const counters: CounterPoint[] =
    stageMarkers.counters.length > 0 ? stageMarkers.counters : pmu.counterSamples;
  const totalBytesRead = pmu.ddrReadMb !== null ? Math.round(pmu.ddrReadMb * 1024 * 1024) : null;
  const totalBytesWrite = pmu.ddrWriteMb !== null ? Math.round(pmu.ddrWriteMb * 1024 * 1024) : null;
  const tiuActivePct =
    pmu.tiuActivePct ??
    (tpuMs !== null && tpuMs > 0 && tiuMs !== null
      ? Number(((tiuMs / tpuMs) * 100).toFixed(1))
      : null);
  const tdmaActivePct =
    pmu.tdmaActivePct ??
    (tpuMs !== null && tpuMs > 0 && tdmaMs !== null
      ? Number(((tdmaMs / tpuMs) * 100).toFixed(1))
      : null);

  const windowSuffix = stoppedAfterWindow ? ` (${remoteTimeoutSec}s bounded capture)` : '';
  const timeline: TimelineData = {
    durationMs,
    tpuWindowStartMs,
    tpuWindowEndMs,
    cursorDefaultMs: tpuWindowStartMs !== null && tpuWindowEndMs !== null
      ? Number(((tpuWindowStartMs + tpuWindowEndMs) / 2).toFixed(2))
      : 0,
    ionHeapMb: ion.totalMb ?? opts.target.ionHeapMb,
    spans,
    counters,
    flameGraph: stageMarkers.flameGraph,
    instrumentationSource:
      stageMarkers.spans.length > 0
        ? `Binary [EV_TRACE] stage timestamps + TPU PMU${windowSuffix}`
        : pmu.tpuMs !== null || pmu.tiuMs !== null || pmu.tdmaMs !== null
          ? `TPU_ENABLE_PMU=1 hardware aggregate${windowSuffix}`
          : wallElapsedMs !== null
            ? `Wall-clock binary run (${wallElapsedMs.toFixed(1)} ms)`
            : 'Kernel telemetry snapshot',
  };

  const countersDetail: CountersDetailData = {
    pmuEnabled: opts.enablePmu,
    tiuCycles: pmu.tiuCycles,
    tdmaCycles: pmu.tdmaCycles,
    tiuActivePct,
    tdmaActivePct,
    tpuPeakUtilPct: pmu.peakUtilPct,
    ddrReadBytes: totalBytesRead,
    ddrWriteBytes: totalBytesWrite,
    ddrPeakBwGbps: pmu.peakBwGbps,
    ddrAvgBwGbps: pmu.avgBwGbps,
    theoreticalMaxBwGbps: null,
    ionTotalMb: ion.totalMb,
    ionUsedMb: ion.usedMb,
    ionPeakMb: ion.peakMb,
    ionFragmentationPct: ion.fragmentationPct,
    vbPoolCount: vb.poolCount,
    vbPoolUsedMb: vb.usedMb,
    vbPoolTotalMb: vb.totalMb,
    ionHeaps: ion.heaps,
    ionSummaryRaw: sections.ionRaw,
    vbRaw: sections.vbRaw,
    tpuUsageRaw: [sections.tpuRaw, pmu.matchedLines.join('\n')].filter(Boolean).join('\n').trim(),
  };

  const nowTs = new Date().toISOString().slice(11, 23);
  const logs: LogEntry[] = [
    ...(stoppedAfterWindow
      ? [{
          ts: nowTs,
          source: 'pmu' as const,
          level: 'INFO' as const,
          message: `Bounded ${remoteTimeoutSec}s capture window completed; continuous binary stopped cleanly on board after emitting real PMU metrics.`,
        }]
      : []),
    ...sections.beforeMeta
      .split('\n')
      .filter(Boolean)
      .slice(-200)
      .map((line) => ({
        ts: nowTs,
        source: /\[?PMU\]?|TIU|TDMA|CVI_NN|inference|cv181x_tpu_clock|paralellism/i.test(line)
          ? ('pmu' as const)
          : ('stdout' as const),
        level: /error|fail|warn/i.test(line) ? ('WARN' as const) : ('INFO' as const),
        message: line,
      })),
    ...combinedStderr
      .split('\n')
      .filter(Boolean)
      .slice(-80)
      .map((line) => ({
        ts: nowTs,
        source: 'stderr' as const,
        level: 'WARN' as const,
        message: line,
      })),
    ...sections.viRaw.split('\n').filter(Boolean).map((line) => ({
      ts: nowTs,
      source: 'vi' as const,
      level: 'INFO' as const,
      message: line,
    })),
    ...sections.vpssRaw.split('\n').filter(Boolean).map((line) => ({
      ts: nowTs,
      source: 'vpss' as const,
      level: 'INFO' as const,
      message: line,
    })),
    ...sections.dmesgRaw.split('\n').filter(Boolean).map((line) => ({
      ts: nowTs,
      source: 'dmesg' as const,
      level: /error|fail|warn/i.test(line) ? ('WARN' as const) : ('DEBUG' as const),
      message: line,
    })),
  ];

  return {
    mode: 'live-ssh',
    triggerFrame: stageMarkers.triggerFrame ?? pmu.triggerFrame,
    fps,
    avgFrameMs,
    tpuMs,
    cpuMs,
    tiuMs,
    tdmaMs,
    tpuCycles: pmu.tpuCyclesM,
    tpuFreqMhz: pmu.tpuFreqMhz,
    ionMemMb: ion.usedMb,
    ddrReadMb: pmu.ddrReadMb,
    ddrWriteMb: pmu.ddrWriteMb,
    socTempC: tempC,
    timeline,
    countersDetail,
    logs,
  };
}

function splitTelemetrySections(stdout: string) {
  const markers = [
    '===EV_STDERR===',
    '===EV_META===',
    '===TPU_PROFILING===',
    '===ION_SUMMARY===',
    '===VB_INFO===',
    '===VI_INFO===',
    '===VPSS_INFO===',
    '===THERMAL===',
    '===DMESG===',
  ];

  const getSection = (marker: string): string => {
    const startIdx = stdout.indexOf(marker);
    if (startIdx < 0) return '';
    const after = startIdx + marker.length;
    let end = stdout.length;
    for (const m of markers) {
      if (m === marker) continue;
      const idx = stdout.indexOf(m, after);
      if (idx >= 0 && idx < end) end = idx;
    }
    return stdout.slice(after, end).trim();
  };

  let firstMarkerIdx = stdout.length;
  for (const m of markers) {
    const idx = stdout.indexOf(m);
    if (idx >= 0 && idx < firstMarkerIdx) firstMarkerIdx = idx;
  }

  return {
    beforeMeta: stdout.slice(0, firstMarkerIdx).trim(),
    stderrRaw: getSection('===EV_STDERR==='),
    metaRaw: getSection('===EV_META==='),
    tpuRaw: getSection('===TPU_PROFILING==='),
    ionRaw: getSection('===ION_SUMMARY==='),
    vbRaw: getSection('===VB_INFO==='),
    viRaw: getSection('===VI_INFO==='),
    vpssRaw: getSection('===VPSS_INFO==='),
    thermalRaw: getSection('===THERMAL==='),
    dmesgRaw: getSection('===DMESG==='),
  };
}

function parseMetaSection(raw: string) {
  const num = (key: string): number | null => {
    const m = raw.match(new RegExp(`${key}=(-?[0-9]+)`));
    return m ? Number(m[1]) : null;
  };
  const stuckMatch = raw.match(/stuck_pid=([0-9 ]+)/);
  return {
    exitCode: num('exit_code'),
    timedOut: num('timed_out'),
    kernelStuck: num('kernel_stuck'),
    stuckPid: stuckMatch ? stuckMatch[1].trim() : null,
    wallStartNs: num('wall_start_ns'),
    wallEndNs: num('wall_end_ns'),
  };
}

function parseThermal(raw: string): number | null {
  const val = Number(raw.trim().split('\n')[0]);
  if (!Number.isFinite(val) || val <= 0) return null;
  return val > 1000 ? Number((val / 1000).toFixed(1)) : Number(val.toFixed(1));
}

function parseIonSummary(raw: string, configuredHeapMb: number) {
  const heaps: IonHeapBlock[] = [];
  let usedKb: number | null = null;
  let totalKb: number | null = null;
  let peakKb: number | null = null;
  let fragmentationPct: number | null = null;

  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('---') || /^client\s+pid/i.test(line)) continue;

    const totalMatch = line.match(/^total\s+([0-9]+)\s*(KB|B|MB)?/i);
    if (totalMatch && !/heap|carveout/i.test(line)) {
      usedKb = toKb(Number(totalMatch[1]), totalMatch[2]);
      continue;
    }
    const heapTotalMatch = line.match(/(?:carveout\s+)?heap\s+total\s+([0-9]+)\s*(KB|B|MB)?/i);
    if (heapTotalMatch) {
      totalKb = toKb(Number(heapTotalMatch[1]), heapTotalMatch[2]);
      continue;
    }
    const peakMatch = line.match(/peak(?:\s+allocated)?\s+([0-9]+)\s*(KB|B|MB)?/i);
    if (peakMatch) {
      peakKb = toKb(Number(peakMatch[1]), peakMatch[2]);
      continue;
    }
    const fragMatch = line.match(/fragmentation(?:\s+index)?\s+([0-9]+(?:\.[0-9]+)?)\s*%/i);
    if (fragMatch) {
      fragmentationPct = Number(fragMatch[1]);
      continue;
    }

    // Real kernel summary line: "<client> <pid> <size> [KB|B]"
    const clientMatch = line.match(/^([a-zA-Z0-9._-]+)\s+(\d+)\s+(\d+)\s*(KB|B|MB)?/i);
    if (clientMatch) {
      const sizeKb = toKb(Number(clientMatch[3]), clientMatch[4] || 'B');
      const sizeMb = Number((sizeKb / 1024).toFixed(2));
      heaps.push({
        name: `${clientMatch[1]} (pid ${clientMatch[2]})`,
        pool: 'cvi_carveout',
        physAddr: '—',
        sizeMb,
        usedMb: sizeMb,
        allocs: 1,
        peakMb: sizeMb,
        status: 'Active',
      });
    }
  }

  const usedMb =
    usedKb !== null
      ? Number((usedKb / 1024).toFixed(2))
      : heaps.length > 0
        ? Number(heaps.reduce((s, h) => s + h.usedMb, 0).toFixed(2))
        : null;
  const totalMb =
    totalKb !== null
      ? Number((totalKb / 1024).toFixed(2))
      : configuredHeapMb > 0
        ? configuredHeapMb
        : null;
  const peakMb = peakKb !== null ? Number((peakKb / 1024).toFixed(2)) : usedMb;

  return { heaps, usedMb, totalMb, peakMb, fragmentationPct };
}

function toKb(value: number, unit?: string): number {
  const u = (unit || 'B').toUpperCase();
  if (u === 'MB') return value * 1024;
  if (u === 'KB') return value;
  return value / 1024;
}

function parseVbInfo(raw: string) {
  let poolCount = 0;
  let totalBytes = 0;
  let usedBytes = 0;

  for (const line of raw.split('\n')) {
    const poolMatch = line.match(/BlkSize\s*[:=]\s*(\d+)/i);
    const cntMatch = line.match(/BlkCnt\s*[:=]\s*(\d+)/i);
    const usedMatch = line.match(/Used\s*[:=]\s*(\d+)/i);
    if (poolMatch && cntMatch) {
      poolCount += 1;
      const blkSize = Number(poolMatch[1]);
      const blkCnt = Number(cntMatch[1]);
      totalBytes += blkSize * blkCnt;
      if (usedMatch) usedBytes += blkSize * Number(usedMatch[1]);
    }
  }

  return {
    poolCount,
    totalMb: poolCount > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(2)) : null,
    usedMb: poolCount > 0 ? Number((usedBytes / (1024 * 1024)).toFixed(2)) : null,
  };
}

function parseTpuPmu(stdout: string, tpuRaw: string) {
  const combined = `${stdout}\n${tpuRaw}`;
  const matchedLines = combined
    .split('\n')
    .filter((l) =>
      /TIU|TDMA|CVI_NN|PMU|DDR\s*(?:read|write)|cycles|freq|cv181x_tpu_clock|infere?n?ce|parall?ell?ism/i.test(l)
    );

  // Extract last numeric match so repeated blocks from continuous runs yield the latest real measurement
  const grabLastNum = (text: string, re: RegExp): number | null => {
    const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
    const matches = Array.from(text.matchAll(new RegExp(re.source, flags)));
    if (matches.length === 0) return null;
    const val = Number(matches[matches.length - 1][1].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  };

  // Parse real Sophgo CV181x/SG2000 `inference total info` blocks into real per-inference CounterPoints
  const cvBlocks = combined.split(/=+\s*inference\s+total\s+info\s*=+/i).slice(1);
  const counterSamples: CounterPoint[] = [];
  let cumulativeMs = 0;
  for (const blk of cvBlocks) {
    const slice = blk.slice(0, 600);
    const infMs = grabLastNum(slice, /inference_ms[:\s]+([0-9]+(?:\.[0-9]+)?)\s*ms/i);
    const tiuPct = grabLastNum(slice, /tiu_exe_percent[:\s]+([0-9]+(?:\.[0-9]+)?)\s*%/i);
    const tdmaPct = grabLastNum(slice, /tdma_exe_percent[:\s]+([0-9]+(?:\.[0-9]+)?)\s*%/i);
    const bwMatch = slice.match(/inference_bw[:\s]+([0-9]+(?:\.[0-9]+)?)\s*(GB|MB|KB)\/s/i);
    const bwGbps = bwMatch ? bwToGbps(Number(bwMatch[1]), bwMatch[2]) : null;
    if (infMs !== null || tiuPct !== null || tdmaPct !== null || bwGbps !== null) {
      if (infMs !== null) cumulativeMs = Number((cumulativeMs + infMs).toFixed(2));
      const peakPct =
        tiuPct !== null || tdmaPct !== null
          ? Number(Math.min(100, Math.max(tiuPct ?? 0, tdmaPct ?? 0)).toFixed(1))
          : null;
      counterSamples.push({
        tMs: cumulativeMs || counterSamples.length,
        tpuUtilPct: peakPct,
        ionAllocMb: null,
        ddrBwGbps: bwGbps,
      });
    }
  }

  // Prefer values from the latest Sophgo CV181x block when present, falling back to generic patterns
  const tiuMs =
    grabLastNum(combined, /tiu_exe_ms[:\s]+([0-9]+(?:\.[0-9]+)?)\s*ms/i) ??
    grabLastNum(combined, /TIU[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*ms/i);
  const tdmaMs =
    grabLastNum(combined, /tdma_exe_ms[:\s]+([0-9]+(?:\.[0-9]+)?)\s*ms/i) ??
    grabLastNum(combined, /TDMA[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*ms/i);
  const tpuMs =
    grabLastNum(combined, /inference_ms[:\s]+([0-9]+(?:\.[0-9]+)?)\s*ms/i) ??
    grabLastNum(combined, /(?:CVI_NN_Forward|tpu(?:_time)?|inference)[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*ms/i);
  const totalFrameMs = grabLastNum(combined, /(?:total_frame|frame_time|avg_frame)[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*ms/i);
  const fps = grabLastNum(combined, /([0-9]+(?:\.[0-9]+)?)\s*FPS/i);
  const tpuFreqMhz =
    grabLastNum(combined, /cv181x_tpu_clock[:\s]+([0-9]+)\s*mhz/i) ??
    grabLastNum(combined, /(?:TPU\s*(?:Clock|Freq)|freq)[^0-9\n]*([0-9]+)\s*MHz/i);

  const cvTiuTick = grabLastNum(combined, /tiu_exe_tick[:\s]+([0-9]+)\s*t?/i);
  const cvTdmaTick = grabLastNum(combined, /tdma_exe_tick[:\s]+([0-9]+)\s*t?/i);
  const cvInfTick = grabLastNum(combined, /inference_tick[:\s]+([0-9]+)\s*t?/i);
  const rawCycles = grabLastNum(combined, /([0-9,]+(?:\.[0-9]+)?)\s*(?:M\s*)?cycles/i);
  const cyclesIsM = /([0-9,]+(?:\.[0-9]+)?)\s*M\s*cycles/i.test(combined);
  const tpuCyclesM =
    cvInfTick !== null
      ? Number((cvInfTick / 1_000_000).toFixed(2))
      : rawCycles !== null
        ? Number((cyclesIsM || rawCycles < 5000 ? rawCycles : rawCycles / 1_000_000).toFixed(2))
        : null;

  const tiuActivePct = grabLastNum(combined, /tiu_exe_percent[:\s]+([0-9]+(?:\.[0-9]+)?)\s*%/i);
  const tdmaActivePct = grabLastNum(combined, /tdma_exe_percent[:\s]+([0-9]+(?:\.[0-9]+)?)\s*%/i);
  const parallelismPct = grabLastNum(combined, /parall?ell?ism_percent[:\s]+([0-9]+(?:\.[0-9]+)?)\s*%/i);

  // Sophgo prints combined traffic as `inferece_data: 46.57MB` (note runtime typo)
  const infDataMb = parseLastBytesToMb(combined, /infere?n?ce_data[:\s]+([0-9,]+(?:\.[0-9]+)?)\s*(GB|MB|KB|B)/i);
  const explicitDdrReadMb = parseLastBytesToMb(combined, /DDR\s*read(?:\s*bytes)?[^0-9\n]*([0-9,]+(?:\.[0-9]+)?)\s*(GB|MB|KB|B)/i);
  const explicitDdrWriteMb = parseLastBytesToMb(combined, /DDR\s*write(?:\s*bytes)?[^0-9\n]*([0-9,]+(?:\.[0-9]+)?)\s*(GB|MB|KB|B)/i);

  const bwMatches = Array.from(
    combined.matchAll(/inference_bw[:\s]+([0-9]+(?:\.[0-9]+)?)\s*(GB|MB|KB)\/s/gi)
  );
  const cvBwValues = bwMatches.map((m) => bwToGbps(Number(m[1]), m[2])).filter((v): v is number => v !== null);
  const cvAvgBwGbps =
    cvBwValues.length > 0
      ? Number((cvBwValues.reduce((a, b) => a + b, 0) / cvBwValues.length).toFixed(2))
      : null;
  const cvPeakBwGbps = cvBwValues.length > 0 ? Math.max(...cvBwValues) : null;

  const peakUtilPct =
    grabLastNum(combined, /(?:peak\s*util|tpu\s*util(?:ization)?)[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*%/i) ??
    (tiuActivePct !== null || tdmaActivePct !== null
      ? Number(Math.min(100, Math.max(tiuActivePct ?? 0, tdmaActivePct ?? 0)).toFixed(2))
      : parallelismPct !== null
        ? Number(Math.min(100, parallelismPct).toFixed(2))
        : null);

  const peakBwGbps = grabLastNum(combined, /peak\s*bw[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*GB\/s/i) ?? cvPeakBwGbps;
  const avgBwGbps = grabLastNum(combined, /avg(?:\s*ddr)?\s*bw[^0-9\n]*([0-9]+(?:\.[0-9]+)?)\s*GB\/s/i) ?? cvAvgBwGbps;
  const triggerFrame = grabLastNum(combined, /Frame\s*#?(\d+)/i);

  return {
    tiuMs,
    tdmaMs,
    tpuMs,
    totalFrameMs,
    fps,
    tpuFreqMhz: tpuFreqMhz ? Math.round(tpuFreqMhz) : null,
    tpuCyclesM,
    tiuCycles:
      cvTiuTick !== null
        ? Math.round(cvTiuTick)
        : tpuCyclesM !== null && tiuMs !== null && tdmaMs !== null && tiuMs + tdmaMs > 0
          ? Math.round(tpuCyclesM * 1_000_000 * (tiuMs / (tiuMs + tdmaMs)))
          : null,
    tdmaCycles:
      cvTdmaTick !== null
        ? Math.round(cvTdmaTick)
        : tpuCyclesM !== null && tiuMs !== null && tdmaMs !== null && tiuMs + tdmaMs > 0
          ? Math.round(tpuCyclesM * 1_000_000 * (tdmaMs / (tiuMs + tdmaMs)))
          : null,
    tiuActivePct,
    tdmaActivePct,
    ddrReadMb: explicitDdrReadMb ?? infDataMb,
    ddrWriteMb: explicitDdrWriteMb,
    peakUtilPct,
    peakBwGbps,
    avgBwGbps,
    triggerFrame: triggerFrame ? Math.round(triggerFrame) : null,
    matchedLines,
    counterSamples,
  };
}

function bwToGbps(val: number, unit: string): number | null {
  if (!Number.isFinite(val)) return null;
  const u = unit.toUpperCase();
  if (u === 'GB') return Number(val.toFixed(2));
  if (u === 'MB') return Number((val / 1024).toFixed(2));
  if (u === 'KB') return Number((val / (1024 * 1024)).toFixed(4));
  return null;
}

function parseLastBytesToMb(text: string, re: RegExp): number | null {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const matches = Array.from(text.matchAll(new RegExp(re.source, flags)));
  if (matches.length === 0) return null;
  const m = matches[matches.length - 1];
  const val = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(val)) return null;
  const unit = m[2].toUpperCase();
  if (unit === 'GB') return Number((val * 1024).toFixed(2));
  if (unit === 'MB') return Number(val.toFixed(2));
  if (unit === 'KB') return Number((val / 1024).toFixed(2));
  return Number((val / (1024 * 1024)).toFixed(2));
}

function parseStructuredStageMarkers(stdout: string) {
  const spans: TimelineSpan[] = [];
  const counters: CounterPoint[] = [];
  let frameMs: number | null = null;
  let cpuTotalMs: number | null = null;
  let triggerFrame: number | null = null;
  let tpuStartMs: number | null = null;
  let tpuEndMs: number | null = null;

  for (const line of stdout.split('\n')) {
    if (!line.includes('[EV_TRACE]') && !line.includes('"ev_trace"')) continue;
    try {
      const jsonIdx = line.indexOf('{');
      if (jsonIdx < 0) continue;
      const obj = JSON.parse(line.slice(jsonIdx)) as Record<string, unknown>;
      if (typeof obj.frame === 'number') triggerFrame = obj.frame;
      if (typeof obj.frame_ms === 'number') frameMs = obj.frame_ms;
      if (typeof obj.cpu_ms === 'number') cpuTotalMs = obj.cpu_ms;

      if (typeof obj.track === 'string' && typeof obj.start_ms === 'number' && typeof obj.dur_ms === 'number') {
        const track = obj.track as TimelineSpan['track'];
        if (['mmf', 'cpu_pre', 'tpu_tiu', 'tpu_tdma', 'cpu_post'].includes(track)) {
          const span: TimelineSpan = {
            id: `ev-${spans.length}`,
            track,
            label: String(obj.label || track),
            sublabel: `${obj.dur_ms.toFixed(2)}ms`,
            startMs: obj.start_ms,
            durationMs: obj.dur_ms,
            kind:
              track === 'mmf' ? 'mmf' : track === 'tpu_tiu' ? 'tiu' : track === 'tpu_tdma' ? 'tdma' : 'cpu',
          };
          spans.push(span);
          if (track === 'tpu_tiu' || track === 'tpu_tdma') {
            tpuStartMs = tpuStartMs === null ? span.startMs : Math.min(tpuStartMs, span.startMs);
            tpuEndMs = tpuEndMs === null ? span.startMs + span.durationMs : Math.max(tpuEndMs, span.startMs + span.durationMs);
          }
        }
      }

      if (typeof obj.t_ms === 'number') {
        counters.push({
          tMs: obj.t_ms,
          tpuUtilPct: typeof obj.tpu_util_pct === 'number' ? obj.tpu_util_pct : null,
          ionAllocMb: typeof obj.ion_alloc_mb === 'number' ? obj.ion_alloc_mb : null,
          ddrBwGbps: typeof obj.ddr_bw_gbps === 'number' ? obj.ddr_bw_gbps : null,
        });
      }
    } catch {
      // Ignore malformed trace marker lines
    }
  }

  return {
    spans,
    counters,
    frameMs,
    cpuTotalMs,
    triggerFrame,
    tpuStartMs,
    tpuEndMs,
    flameGraph: null,
  };
}
