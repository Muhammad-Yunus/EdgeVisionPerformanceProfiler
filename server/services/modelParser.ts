import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isWindowsHost, runInWsl, expandTildeBashExpr } from './wslBridge.js';

const execFileAsync = promisify(execFile);

export interface ParsedOperator {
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

export interface ParsedModelResult {
  source: 'model_tool' | 'mlir-parser';
  name: string;
  inputShape: string;
  dtype: string;
  totalMacs: number;
  staticMemMb: number;
  parsedJson: Record<string, unknown>;
  operators: ParsedOperator[];
}

export function expandTilde(inputPath: string): string {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export async function detectWorkspaceTools(opts?: {
  wslSdkPath?: string;
  wslHostToolsPath?: string;
  wslTpuEnvPath?: string;
}) {
  const sdkRaw = opts?.wslSdkPath || '~/milkv-duo-sdk';
  const hostToolsRaw = opts?.wslHostToolsPath || '~/milkv-host-tools';
  const tpuEnvRaw = opts?.wslTpuEnvPath || '~/tpu_env';

  if (isWindowsHost()) {
    try {
      const sdkExpr = expandTildeBashExpr(sdkRaw);
      const toolsExpr = expandTildeBashExpr(hostToolsRaw);
      const tpuExpr = expandTildeBashExpr(tpuEnvRaw);
      const script = [
        `SDK=${sdkExpr}`,
        `TOOLS=${toolsExpr}`,
        `TPU=${tpuExpr}`,
        'echo "HOME=$HOME"',
        '[ -d "$SDK" ] && echo "SDK=1" || echo "SDK=0"',
        '[ -d "$TOOLS" ] && echo "TOOLS=1" || echo "TOOLS=0"',
        '[ -d "$TPU" ] && echo "TPU=1" || echo "TPU=0"',
        'MT=""',
        'for c in "$TPU/bin/model_tool" "$TPU/tpu-mlir/bin/model_tool" "$TPU/tpu-mlir/python/tools/model_tool.py" "$TOOLS/bin/model_tool"; do',
        '  if [ -f "$c" ]; then MT="$c"; break; fi',
        'done',
        'if [ -z "$MT" ]; then MT="$(command -v model_tool 2>/dev/null || true)"; fi',
        'echo "MT=$MT"',
      ].join('\n');
      const { stdout } = await runInWsl(script, { timeoutMs: 7000, maxBuffer: 64 * 1024 });
      const getVal = (k: string) => {
        const m = stdout.match(new RegExp(`^${k}=(.*)$`, 'm'));
        return m ? m[1].trim() : '';
      };
      const mt = getVal('MT') || null;
      return {
        sdkExists: getVal('SDK') === '1',
        hostToolsExists: getVal('TOOLS') === '1',
        tpuEnvExists: getVal('TPU') === '1',
        homeDir: getVal('HOME') || '~',
        modelToolAvailable: Boolean(mt),
        modelToolPath: mt,
      };
    } catch {
      return {
        sdkExists: false,
        hostToolsExists: false,
        tpuEnvExists: false,
        homeDir: 'WSL2 unavailable',
        modelToolAvailable: false,
        modelToolPath: null,
      };
    }
  }

  const homeDir = os.homedir();
  const sdkPath = expandTilde(sdkRaw);
  const hostToolsPath = expandTilde(hostToolsRaw);
  const tpuEnvPath = expandTilde(tpuEnvRaw);

  const modelToolPath = await findModelTool(tpuEnvPath, hostToolsPath);

  return {
    sdkExists: fs.existsSync(sdkPath),
    hostToolsExists: fs.existsSync(hostToolsPath),
    tpuEnvExists: fs.existsSync(tpuEnvPath),
    homeDir,
    modelToolAvailable: modelToolPath !== null,
    modelToolPath,
  };
}

async function findModelTool(tpuEnvPath?: string, hostToolsPath?: string): Promise<string | null> {
  const candidates: string[] = [];
  if (tpuEnvPath) {
    const base = expandTilde(tpuEnvPath);
    candidates.push(
      path.join(base, 'bin', 'model_tool'),
      path.join(base, 'tpu-mlir', 'bin', 'model_tool'),
      path.join(base, 'tpu-mlir', 'python', 'tools', 'model_tool.py')
    );
  }
  if (hostToolsPath) {
    const base = expandTilde(hostToolsPath);
    candidates.push(path.join(base, 'bin', 'model_tool'));
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const { stdout } = await execFileAsync('which', ['model_tool'], { timeout: 2000 });
    const found = stdout.trim().split('\n')[0];
    return found || null;
  } catch {
    return null;
  }
}

export async function parseModelWithWsl(opts: {
  name?: string;
  cvimodelPath: string;
  mlirPath?: string;
  wslTpuEnvPath?: string;
  wslHostToolsPath?: string;
}): Promise<ParsedModelResult> {
  const baseName =
    opts.name ||
    path.posix
      .basename((opts.mlirPath || opts.cvimodelPath).replace(/\\/g, '/'))
      .replace(/\.(cvimodel|mlir)$/i, '');

  // Windows host backend spawns WSL2 to read *_tpu.mlir or invoke model_tool inside tpu_env
  if (isWindowsHost()) {
    if (opts.mlirPath) {
      const mlirExpr = expandTildeBashExpr(opts.mlirPath);
      const { stdout } = await runInWsl(
        `F=${mlirExpr}\nif [ ! -f "$F" ]; then echo "__EV_MISSING__" >&2; exit 2; fi\ncat "$F"`,
        { timeoutMs: 12000, maxBuffer: 16 * 1024 * 1024 }
      ).catch((err) => {
        throw new Error(
          `MLIR file not found or unreadable in WSL2: ${opts.mlirPath} (${err instanceof Error ? err.message.split('\n')[0] : 'error'})`
        );
      });
      const parsed = parseMlirContent(stdout, baseName, opts.mlirPath);
      if (parsed.operators.length === 0) {
        throw new Error(`No TPU/TOP operators found inside ${opts.mlirPath}.`);
      }
      return parsed;
    }

    const tpuExpr = expandTildeBashExpr(opts.wslTpuEnvPath || '~/tpu_env');
    const toolsExpr = expandTildeBashExpr(opts.wslHostToolsPath || '~/milkv-host-tools');
    const modelExpr = expandTildeBashExpr(opts.cvimodelPath);
    const script = [
      `TPU=${tpuExpr}`,
      `TOOLS=${toolsExpr}`,
      `MODEL=${modelExpr}`,
      'if [ ! -f "$MODEL" ]; then echo "Model file not found in WSL2: $MODEL" >&2; exit 2; fi',
      'MT=""',
      'for c in "$TPU/bin/model_tool" "$TPU/tpu-mlir/bin/model_tool" "$TPU/tpu-mlir/python/tools/model_tool.py" "$TOOLS/bin/model_tool"; do',
      '  if [ -f "$c" ]; then MT="$c"; break; fi',
      'done',
      'if [ -z "$MT" ]; then MT="$(command -v model_tool 2>/dev/null || true)"; fi',
      'if [ -z "$MT" ]; then echo "model_tool not found in WSL2 PATH, $TPU, or $TOOLS" >&2; exit 3; fi',
      'echo "===MT_PATH===$MT"',
      'case "$MT" in *.py) python3 "$MT" --info "$MODEL" ;; *) "$MT" --info "$MODEL" ;; esac',
    ].join('\n');

    const { stdout, stderr } = await runInWsl(script, {
      timeoutMs: 20000,
      maxBuffer: 4 * 1024 * 1024,
    }).catch((err) => {
      throw new Error(
        err instanceof Error ? err.message.split('\n').slice(0, 3).join(' ') : 'WSL2 model_tool failed'
      );
    });

    const mtMatch = stdout.match(/^===MT_PATH===(.*)$/m);
    const toolPath = mtMatch ? mtMatch[1].trim() : 'model_tool';
    const toolOutput = stdout.replace(/^===MT_PATH===.*\r?\n?/m, '').trim();
    if (!toolOutput) {
      throw new Error(
        `model_tool returned empty output for ${opts.cvimodelPath}${stderr ? `: ${stderr.trim()}` : ''}`
      );
    }

    const operators = parseModelToolInfoOutput(toolOutput);
    const totalMacs = Number(operators.reduce((sum, op) => sum + op.macs, 0).toFixed(2));
    const staticMemMb = Number(
      (
        extractMemoryMb(toolOutput, /weight(?:_size)?[:\s=]+([0-9.]+)\s*(MB|KB|B)/i) +
        extractMemoryMb(toolOutput, /neuron(?:_size)?[:\s=]+([0-9.]+)\s*(MB|KB|B)/i)
      ).toFixed(2) || operators.reduce((sum, op) => sum + op.tensorMemMb, 0).toFixed(2)
    );

    return {
      source: 'model_tool',
      name: `${baseName} (.cvimodel)`,
      inputShape: toolOutput.match(/shape[:\s]*(\[?[0-9,\sx×]+\]?)/i)?.[1]?.trim() || 'Unknown',
      dtype: toolOutput.match(/\b(INT8|BF16|FP16|FP32|UINT8)\b/i)?.[1]?.toUpperCase() || 'Unknown',
      totalMacs,
      staticMemMb,
      parsedJson: {
        tool: `${path.posix.basename(toolPath)} --info (WSL2)`,
        cvimodelPath: opts.cvimodelPath,
        rawOutputPreview: toolOutput.slice(0, 4000),
      },
      operators,
    };
  }

  const resolvedCvimodel = expandTilde(opts.cvimodelPath);
  const resolvedMlir = opts.mlirPath ? expandTilde(opts.mlirPath) : '';

  // 1. Prefer real *_tpu.mlir parsing if an existing MLIR file path is supplied (exact shapes, MACs, tensor memory)
  if (resolvedMlir && fs.existsSync(resolvedMlir)) {
    const content = fs.readFileSync(resolvedMlir, 'utf-8');
    const parsed = parseMlirContent(content, baseName, resolvedMlir);
    if (parsed.operators.length === 0) {
      throw new Error(`No TPU/TOP operators found inside ${resolvedMlir}.`);
    }
    return parsed;
  }

  // 2. Otherwise invoke real model_tool --info on the local .cvimodel file
  const toolPath = await findModelTool(opts.wslTpuEnvPath, opts.wslHostToolsPath);
  if (!toolPath) {
    throw new Error(
      `model_tool not found in PATH, ${opts.wslTpuEnvPath || '~/tpu_env'}, or ${opts.wslHostToolsPath || '~/milkv-host-tools'}. ` +
        `Run inside WSL2 with tpu_env activated or provide a valid local *_tpu.mlir file path.`
    );
  }

  if (!fs.existsSync(resolvedCvimodel)) {
    throw new Error(
      `Model file not found on host: ${resolvedCvimodel}. Provide a local WSL2 path to the .cvimodel or *_tpu.mlir file.`
    );
  }

  const execCmd = toolPath.endsWith('.py') ? 'python3' : toolPath;
  const execArgs = toolPath.endsWith('.py')
    ? [toolPath, '--info', resolvedCvimodel]
    : ['--info', resolvedCvimodel];

  const { stdout, stderr } = await execFileAsync(execCmd, execArgs, {
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  });

  if (!stdout.trim()) {
    throw new Error(
      `model_tool returned empty output for ${resolvedCvimodel}${stderr ? `: ${stderr.trim()}` : ''}`
    );
  }

  const operators = parseModelToolInfoOutput(stdout);
  const totalMacs = Number(operators.reduce((sum, op) => sum + op.macs, 0).toFixed(2));
  const staticMemMb = Number(
    (
      extractMemoryMb(stdout, /weight(?:_size)?[:\s=]+([0-9.]+)\s*(MB|KB|B)/i) +
      extractMemoryMb(stdout, /neuron(?:_size)?[:\s=]+([0-9.]+)\s*(MB|KB|B)/i)
    ).toFixed(2) || operators.reduce((sum, op) => sum + op.tensorMemMb, 0).toFixed(2)
  );

  return {
    source: 'model_tool',
    name: `${baseName} (.cvimodel)`,
    inputShape:
      stdout.match(/shape[:\s]*(\[?[0-9,\sx×]+\]?)/i)?.[1]?.trim() || 'Unknown',
    dtype: stdout.match(/\b(INT8|BF16|FP16|FP32|UINT8)\b/i)?.[1]?.toUpperCase() || 'Unknown',
    totalMacs,
    staticMemMb,
    parsedJson: {
      tool: `${path.basename(toolPath)} --info`,
      cvimodelPath: resolvedCvimodel,
      rawOutputPreview: stdout.slice(0, 4000),
    },
    operators,
  };
}

function parseMlirContent(content: string, name: string, mlirPath: string): ParsedModelResult {
  const operators: ParsedOperator[] = [];
  let idx = 0;
  let firstInputShape = '';
  let primaryDtype = '';

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    const opMatch = line.match(/"(tpu|top)\.([A-Za-z0-9_]+)"\s*\(/);
    if (!opMatch) continue;

    const dialect = opMatch[1];
    const opName = opMatch[2];
    const isCpu =
      opName.toLowerCase().includes('cpu') ||
      opName.toLowerCase().includes('nms') ||
      opName.toLowerCase().includes('topk') ||
      opName.toLowerCase().includes('detectionoutput');

    const nameAttr = line.match(/loc\([^"]*"([^"]+)"\)/)?.[1] || `${dialect}.${opName}_${idx}`;

    // Extract tensor signature: (tensor<...>, ...) -> tensor<...>
    const sigMatch = line.match(/\)\s*:\s*\(([^)]*)\)\s*->\s*(.+?)(?:\s+loc\(|\s*$)/);
    const inPart = sigMatch?.[1] || '';
    const outPart = sigMatch?.[2] || '';

    const inTensor = parseFirstTensor(inPart);
    const outTensor = parseFirstTensor(outPart);
    const weightTensor = parseSecondTensor(inPart);

    if (!firstInputShape && inTensor.shapeLabel !== '—') firstInputShape = inTensor.shapeLabel;
    if (!primaryDtype && outTensor.dtype !== '—') primaryDtype = outTensor.dtype;

    const kernelMatch = line.match(/kernel_shape\s*=\s*\[([^\]]+)\]/);
    const strideMatch = line.match(/strides\s*=\s*\[([^\]]+)\]/);
    const groupMatch = line.match(/group\s*=\s*(\d+)/);
    const groups = groupMatch ? Math.max(1, Number(groupMatch[1])) : 1;

    const kernelStride = kernelMatch
      ? `${kernelMatch[1].replace(/\s+/g, '').replace(',', '×')}${strideMatch ? ` / s${strideMatch[1].split(',')[0].trim()}` : ''}`
      : strideMatch
        ? `s${strideMatch[1].split(',')[0].trim()}`
        : isCpu
          ? 'CPU'
          : '—';

    let macsM = 0;
    if (opName === 'Conv' && outTensor.dims.length === 4 && inTensor.dims.length === 4) {
      const [n, cOut, hOut, wOut] = outTensor.dims;
      const cIn = inTensor.dims[1];
      const kh = kernelMatch ? Number(kernelMatch[1].split(',')[0]) : weightTensor.dims[2] || 1;
      const kw = kernelMatch ? Number(kernelMatch[1].split(',')[1] || kh) : weightTensor.dims[3] || kh;
      if (n && cOut && hOut && wOut && cIn && kh && kw) {
        macsM = Number(((n * cOut * hOut * wOut * (cIn / groups) * kh * kw) / 1_000_000).toFixed(2));
      }
    } else if ((opName === 'MatMul' || opName === 'FullyConnected') && outTensor.dims.length >= 2 && inTensor.dims.length >= 2) {
      const k = inTensor.dims[inTensor.dims.length - 1];
      const outElems = outTensor.dims.reduce((a, b) => a * b, 1);
      macsM = Number(((outElems * k) / 1_000_000).toFixed(2));
    }

    const outBytes = outTensor.dims.reduce((a, b) => a * b, 1) * dtypeByteWidth(outTensor.dtype);
    const tensorMemMb = outTensor.dims.length > 0 ? Number((outBytes / (1024 * 1024)).toFixed(3)) : 0;

    operators.push({
      orderIdx: idx++,
      operatorName: nameAttr,
      opType: isCpu ? `CPU ${opName}` : `${dialect}.${opName}`,
      kernelStride,
      inputShape: inTensor.shapeLabel,
      outputShape: outTensor.shapeLabel,
      dtype: outTensor.dtype,
      macs: macsM,
      tensorMemMb,
      isCpuFallback: isCpu,
    });
  }

  const totalMacs = Number(operators.reduce((sum, op) => sum + op.macs, 0).toFixed(2));
  const staticMemMb = Number(operators.reduce((sum, op) => sum + op.tensorMemMb, 0).toFixed(2));

  return {
    source: 'mlir-parser',
    name: `${name} (.mlir)`,
    inputShape: firstInputShape || 'Unknown',
    dtype: primaryDtype || 'Unknown',
    totalMacs,
    staticMemMb,
    parsedJson: {
      tool: 'mlir-parser',
      mlirPath,
      operatorCount: operators.length,
    },
    operators,
  };
}

function parseFirstTensor(text: string) {
  return parseTensorAt(text, 0);
}

function parseSecondTensor(text: string) {
  return parseTensorAt(text, 1);
}

function parseTensorAt(text: string, index: number) {
  const matches = [...text.matchAll(/tensor<([^>]+)>/g)];
  const raw = matches[index]?.[1];
  if (!raw) return { dims: [] as number[], shapeLabel: '—', dtype: '—' };

  const parts = raw.split('x');
  const rawDtype = parts[parts.length - 1] || '';
  const dims = parts.slice(0, -1).map((d) => Number(d)).filter((d) => Number.isFinite(d) && d > 0);
  const dtype = /si8|i8/i.test(rawDtype)
    ? 'INT8'
    : /ui8/i.test(rawDtype)
      ? 'UINT8'
      : /bf16/i.test(rawDtype)
        ? 'BF16'
        : /f16/i.test(rawDtype)
          ? 'FP16'
          : /f32/i.test(rawDtype)
            ? 'FP32'
            : rawDtype.toUpperCase() || '—';

  return {
    dims,
    shapeLabel: dims.length > 0 ? dims.join('×') : '—',
    dtype,
  };
}

function dtypeByteWidth(dtype: string): number {
  if (dtype === 'INT8' || dtype === 'UINT8') return 1;
  if (dtype === 'BF16' || dtype === 'FP16') return 2;
  return 4;
}

function extractMemoryMb(text: string, re: RegExp): number {
  const m = text.match(re);
  if (!m) return 0;
  const v = Number(m[1]);
  const unit = m[2].toUpperCase();
  if (unit === 'MB') return v;
  if (unit === 'KB') return v / 1024;
  return v / (1024 * 1024);
}

function parseModelToolInfoOutput(raw: string): ParsedOperator[] {
  const ops: ParsedOperator[] = [];
  let idx = 0;

  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    // Parse real tensor IO declarations emitted by `model_tool --info`
    const ioMatch = line.match(/^(input|output)\s*[:\s]\s*([A-Za-z0-9._/:-]+).*?shape\s*[:=]\s*\[?([0-9,\sx]+)\]?.*?(INT8|UINT8|BF16|FP16|FP32)?/i);
    if (ioMatch) {
      const dims = ioMatch[3]
        .split(/[,\sx]+/)
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      const dtype = (ioMatch[4] || 'INT8').toUpperCase();
      const memMb = dims.length
        ? Number(((dims.reduce((a, b) => a * b, 1) * dtypeByteWidth(dtype)) / (1024 * 1024)).toFixed(3))
        : 0;
      ops.push({
        orderIdx: idx++,
        operatorName: ioMatch[2],
        opType: ioMatch[1].toUpperCase() === 'INPUT' ? 'Graph Input' : 'Graph Output',
        kernelStride: '—',
        inputShape: dims.join('×') || '—',
        outputShape: dims.join('×') || '—',
        dtype,
        macs: 0,
        tensorMemMb: memMb,
        isCpuFallback: false,
      });
    }
  }

  return ops;
}
