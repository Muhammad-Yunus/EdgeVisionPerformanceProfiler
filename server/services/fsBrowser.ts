import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { BrowseDirectoryResponse, DirectoryEntry, TargetRecord } from '../../shared/types.js';
import { shellSingleQuote } from './validation.js';

const execFileAsync = promisify(execFile);

function expandHomeLocal(input: string): string {
  const home = os.homedir();
  const trimmed = input.trim();
  if (!trimmed || trimmed === '~') return home;
  if (trimmed.startsWith('~/')) return path.join(home, trimmed.slice(2));
  return path.resolve(trimmed);
}

async function resolveExistingLocalDir(rawPath: string): Promise<{ dir: string; notice: string | null }> {
  const home = os.homedir();
  const expanded = expandHomeLocal(rawPath);
  const wantTrimmed = rawPath.trim();

  try {
    const st = await fs.stat(expanded);
    if (st.isDirectory()) return { dir: expanded, notice: null };
    return { dir: path.dirname(expanded), notice: null };
  } catch {
    // Walk upward to the nearest existing directory so users can browse from there
    let candidate = path.dirname(expanded);
    for (let i = 0; i < 8; i++) {
      try {
        const st = await fs.stat(candidate);
        if (st.isDirectory()) {
          return {
            dir: candidate,
            notice: wantTrimmed
              ? `Path "${wantTrimmed}" does not exist yet — showing nearest existing folder "${candidate}".`
              : null,
          };
        }
      } catch {
        // continue walking up
      }
      const next = path.dirname(candidate);
      if (next === candidate) break;
      candidate = next;
    }
    return {
      dir: home,
      notice: wantTrimmed
        ? `Path "${wantTrimmed}" does not exist yet — showing home directory "${home}".`
        : null,
    };
  }
}

export async function listLocalDirectory(
  requestedPath: string | undefined,
  mode: 'dir' | 'file' | 'any'
): Promise<BrowseDirectoryResponse> {
  const home = os.homedir();
  const { dir, notice } = await resolveExistingLocalDir(requestedPath || '~');

  const dirents = await fs.readdir(dir, { withFileTypes: true });
  const entries: DirectoryEntry[] = [];

  for (const d of dirents) {
    // Skip overly noisy dot-hidden entries only? Keep dotfiles visible so users can inspect hidden tools/envs too
    const full = path.join(dir, d.name);
    let type: DirectoryEntry['type'] = 'file';
    let sizeBytes: number | null = null;
    let executable = false;

    try {
      const st = await fs.stat(full);
      if (st.isDirectory()) {
        type = 'dir';
      } else if (d.isSymbolicLink()) {
        type = 'symlink';
      } else {
        type = 'file';
      }
      if (type !== 'dir') {
        sizeBytes = st.size;
        executable = Boolean(st.mode & 0o111);
      }
    } catch {
      // Broken symlink or unreadable entry
      if (d.isDirectory()) type = 'dir';
      else if (d.isSymbolicLink()) type = 'symlink';
    }

    if (mode === 'dir' && type !== 'dir' && type !== 'symlink') {
      continue;
    }

    entries.push({
      name: d.name,
      path: full,
      type,
      sizeBytes,
      executable,
    });
  }

  entries.sort((a, b) => {
    const aDir = a.type === 'dir' ? 0 : 1;
    const bDir = b.type === 'dir' ? 0 : 1;
    if (aDir !== bDir) return aDir - bDir;
    return a.name.localeCompare(b.name);
  });

  const parent = path.dirname(dir);
  return {
    scope: 'local',
    hostLabel: `${os.userInfo().username}@${os.hostname()} (WSL2 / local)`,
    currentPath: dir,
    parentPath: parent === dir ? null : parent,
    homePath: home,
    entries,
    notice,
  };
}

function buildSshArgs(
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

function parseLsLaLine(line: string, dir: string): DirectoryEntry | null {
  // Matches POSIX / BusyBox `ls -la`:
  // drwxr-xr-x 2 root root 4096 Jan 1 00:00 app
  // -rwxr-xr-x 1 root root 123456 Jan 1 00:00 vision_app
  // lrwxrwxrwx 1 root root 10 Jan 1 00:00 link -> target
  const match = line.match(
    /^([dlcbps-][rwxstST-]{9})\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+(.+)$/
  );
  if (!match) return null;

  const perms = match[1];
  const size = Number(match[2]);
  let rawName = match[3].trim();

  if (rawName === '.' || rawName === '..') return null;

  let type: DirectoryEntry['type'] = 'file';
  if (perms.startsWith('d')) type = 'dir';
  else if (perms.startsWith('l')) {
    type = 'symlink';
    const arrowIdx = rawName.indexOf(' -> ');
    if (arrowIdx > 0) rawName = rawName.slice(0, arrowIdx);
  }

  const executable = type !== 'dir' && (perms[3] === 'x' || perms[6] === 'x' || perms[9] === 'x');
  const fullPath = dir === '/' ? `/${rawName}` : `${dir}/${rawName}`;

  return {
    name: rawName,
    path: fullPath,
    type,
    sizeBytes: type === 'dir' ? null : Number.isFinite(size) ? size : null,
    executable,
  };
}

export async function listRemoteDirectory(
  target: Pick<TargetRecord, 'sshHost' | 'sshUser' | 'sshPort'>,
  requestedPath: string | undefined,
  mode: 'dir' | 'file' | 'any'
): Promise<BrowseDirectoryResponse> {
  const raw = (requestedPath || '').trim();
  const isTilde = raw === '' || raw === '~';
  const normalizedInput =
    raw.startsWith('~/') ? raw.slice(2) : raw;

  // Build POSIX/BusyBox-safe remote command using single-quoted values
  const resolveExpr = isTilde
    ? 'TARGET="$HOME"'
    : raw.startsWith('~/')
      ? `TARGET="$HOME/"${shellSingleQuote(normalizedInput)}`
      : `TARGET=${shellSingleQuote(normalizedInput)}`;

  const remoteCmd = [
    resolveExpr,
    'ORIG="$TARGET"',
    'NOTICE=""',
    'if [ -f "$TARGET" ]; then TARGET="$(dirname "$TARGET")"; fi',
    'if [ ! -d "$TARGET" ]; then',
    '  P="$(dirname "$TARGET")"',
    '  while [ ! -d "$P" ] && [ "$P" != "/" ] && [ "$P" != "." ]; do P="$(dirname "$P")"; done',
    '  if [ -d "$P" ]; then',
    '    NOTICE="Path $ORIG not found — showing $P"',
    '    TARGET="$P"',
    '  else',
    '    NOTICE="Path $ORIG not found — showing $HOME"',
    '    TARGET="$HOME"',
    '  fi',
    'fi',
    'cd "$TARGET" 2>/dev/null || exit 2',
    'echo "===HOME==="; echo "$HOME"',
    'echo "===PWD==="; pwd',
    'echo "===NOTICE==="; echo "$NOTICE"',
    'echo "===LS==="; ls -la 2>/dev/null || ls -l',
  ].join('\n');

  let stdout: string;
  try {
    const res = await execFileAsync('ssh', buildSshArgs(target, remoteCmd), {
      timeout: 8000,
      maxBuffer: 1024 * 1024,
    });
    stdout = res.stdout;
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'SSH command failed';
    throw new Error(
      reason.includes('ENOENT')
        ? 'SSH client binary not found on this host.'
        : `Unable to browse ${target.sshUser}@${target.sshHost}:${target.sshPort} via passwordless SSH (${reason.split('\n')[0]}).`
    );
  }

  const pickSection = (marker: string, nextMarker?: string): string => {
    const start = stdout.indexOf(marker);
    if (start < 0) return '';
    const after = start + marker.length;
    const end = nextMarker ? stdout.indexOf(nextMarker, after) : stdout.length;
    return stdout.slice(after, end >= 0 ? end : stdout.length).trim();
  };

  const homePath = pickSection('===HOME===', '===PWD===') || '/root';
  const currentPath = pickSection('===PWD===', '===NOTICE===') || homePath;
  const noticeRaw = pickSection('===NOTICE===', '===LS===');
  const lsRaw = pickSection('===LS===');

  const entries: DirectoryEntry[] = [];
  for (const line of lsRaw.split('\n')) {
    const entry = parseLsLaLine(line.trim(), currentPath);
    if (!entry) continue;
    if (mode === 'dir' && entry.type !== 'dir' && entry.type !== 'symlink') continue;
    entries.push(entry);
  }

  entries.sort((a, b) => {
    const aDir = a.type === 'dir' ? 0 : 1;
    const bDir = b.type === 'dir' ? 0 : 1;
    if (aDir !== bDir) return aDir - bDir;
    return a.name.localeCompare(b.name);
  });

  const parentPath = currentPath === '/' ? null : path.posix.dirname(currentPath);

  return {
    scope: 'remote',
    hostLabel: `${target.sshUser}@${target.sshHost}:${target.sshPort}`,
    currentPath,
    parentPath,
    homePath,
    entries,
    notice: noticeRaw || null,
  };
}
