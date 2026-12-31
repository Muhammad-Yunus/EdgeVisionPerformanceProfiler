import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { TargetRecord } from '../../shared/types.js';
import { shellSingleQuote } from './validation.js';

const execFileAsync = promisify(execFile);

const SAFE_DISTRO_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export function isWindowsHost(): boolean {
  return process.platform === 'win32';
}

export function getConfiguredWslDistro(): string | null {
  const raw = (process.env.WSL_DISTRO || '').trim();
  if (!raw || !SAFE_DISTRO_RE.test(raw)) return null;
  return raw;
}

/**
 * Safely expands ~ or ~/... into a bash expression suitable for WSL2 scripts
 * without raw interpolation of untrusted characters.
 */
export function expandTildeBashExpr(inputPath: string): string {
  const raw = (inputPath || '').trim();
  if (!raw || raw === '~') return '"$HOME"';
  if (raw.startsWith('~/')) {
    return `"$HOME/"${shellSingleQuote(raw.slice(2))}`;
  }
  return shellSingleQuote(raw);
}

/**
 * Executes a bash script inside WSL2 using a Base64-decoded temp script file
 * so Windows PowerShell / CreateProcess quote rules never corrupt pipes or quotes.
 */
export async function runInWsl(
  script: string,
  opts?: { timeoutMs?: number; maxBuffer?: number; distro?: string | null }
): Promise<{ stdout: string; stderr: string }> {
  const normalized = script.replace(/\r\n/g, '\n');
  const b64 = Buffer.from(normalized, 'utf-8').toString('base64');
  const tmpFile = `/tmp/.ev_${crypto.randomBytes(8).toString('hex')}.sh`;
  const loader = `echo ${b64} | base64 -d > ${tmpFile} && bash -l ${tmpFile}; rc=$?; rm -f ${tmpFile}; exit $rc`;

  const distro = opts?.distro !== undefined ? opts.distro : getConfiguredWslDistro();
  const args = distro ? ['-d', distro, '--', 'sh', '-c', loader] : ['--', 'sh', '-c', loader];

  const { stdout, stderr } = await execFileAsync('wsl.exe', args, {
    timeout: opts?.timeoutMs ?? 15000,
    maxBuffer: opts?.maxBuffer ?? 4 * 1024 * 1024,
    windowsHide: true,
  });

  return {
    stdout: String(stdout).replace(/\0/g, ''),
    stderr: String(stderr).replace(/\0/g, ''),
  };
}

export function buildSshArgs(
  target: Pick<TargetRecord, 'sshHost' | 'sshUser' | 'sshPort'>,
  remoteCmd: string
): string[] {
  return [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=4',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-p',
    String(target.sshPort),
    '--',
    `${target.sshUser}@${target.sshHost}`,
    remoteCmd,
  ];
}

/**
 * Runs an SSH command against the Milk-V Duo S board.
 * On Windows, spawns WSL2 so the user's WSL2 openssh-client and ~/.ssh/id_ed25519 key are used.
 * On Linux/macOS, calls the native ssh binary directly.
 */
export async function runSshCommand(
  target: Pick<TargetRecord, 'sshHost' | 'sshUser' | 'sshPort'>,
  remoteCmd: string,
  opts?: { timeoutMs?: number; maxBuffer?: number }
): Promise<{ stdout: string; stderr: string }> {
  const timeoutMs = opts?.timeoutMs ?? 12000;
  const maxBuffer = opts?.maxBuffer ?? 2 * 1024 * 1024;

  if (isWindowsHost()) {
    const dest = `${target.sshUser}@${target.sshHost}`;
    const wslScript = [
      'ssh -o BatchMode=yes -o ConnectTimeout=4 -o StrictHostKeyChecking=accept-new',
      `-p ${shellSingleQuote(String(target.sshPort))}`,
      '--',
      shellSingleQuote(dest),
      shellSingleQuote(remoteCmd),
    ].join(' ');
    return runInWsl(wslScript, { timeoutMs: timeoutMs + 3000, maxBuffer });
  }

  const { stdout, stderr } = await execFileAsync('ssh', buildSshArgs(target, remoteCmd), {
    timeout: timeoutMs,
    maxBuffer,
  });
  return {
    stdout: String(stdout),
    stderr: String(stderr),
  };
}
