import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  Folder,
  FileCode2,
  File as FileIcon,
  CornerLeftUp,
  Home,
  RefreshCw,
  Loader2,
  Search,
  HardDrive,
  Server,
  ChevronRight,
  Link2,
} from 'lucide-react';
import type { DirectoryEntry, BrowseDirectoryResponse } from '../../shared/types';
import { api } from '../lib/api';

export interface FileBrowserModalProps {
  title: string;
  scope: 'local' | 'remote';
  mode: 'dir' | 'file';
  initialPath: string;
  extensions?: string[];
  remoteTarget?: {
    targetId?: number;
    sshHost?: string;
    sshUser?: string;
    sshPort?: number;
  };
  onSelect: (selectedPath: string) => void;
  onClose: () => void;
}

function formatSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function FileBrowserModal({
  title,
  scope,
  mode,
  initialPath,
  extensions,
  remoteTarget,
  onSelect,
  onClose,
}: FileBrowserModalProps) {
  const [data, setData] = useState<BrowseDirectoryResponse | null>(null);
  const [pathInput, setPathInput] = useState(initialPath || (scope === 'local' ? '~' : '/root'));
  const [selectedEntry, setSelectedEntry] = useState<DirectoryEntry | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [applyExtFilter, setApplyExtFilter] = useState(Boolean(extensions && extensions.length > 0));
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPath = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setError(null);
      setSelectedEntry(null);
      try {
        const res =
          scope === 'local'
            ? await api.browseLocal({ path: targetPath, mode })
            : await api.browseRemote({
                ...remoteTarget,
                path: targetPath,
                mode,
              });
        setData(res);
        setPathInput(res.currentPath);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to read directory');
      } finally {
        setLoading(false);
      }
    },
    [
      scope,
      mode,
      remoteTarget?.targetId,
      remoteTarget?.sshHost,
      remoteTarget?.sshUser,
      remoteTarget?.sshPort,
    ]
  );

  useEffect(() => {
    loadPath(initialPath || (scope === 'local' ? '~' : '/root'));
  }, [loadPath, initialPath, scope]);

  const filteredEntries = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.entries.filter((entry) => {
      if (!showHidden && entry.name.startsWith('.')) return false;
      if (q && !entry.name.toLowerCase().includes(q)) return false;
      if (
        mode === 'file' &&
        applyExtFilter &&
        extensions &&
        extensions.length > 0 &&
        entry.type !== 'dir' &&
        entry.type !== 'symlink'
      ) {
        const lower = entry.name.toLowerCase();
        return extensions.some((ext) => lower.endsWith(ext.toLowerCase()));
      }
      return true;
    });
  }, [data, searchQuery, showHidden, mode, applyExtFilter, extensions]);

  const handleGoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadPath(pathInput.trim() || (scope === 'local' ? '~' : '/'));
  };

  const handleRowClick = (entry: DirectoryEntry) => {
    if (entry.type === 'dir') {
      if (mode === 'dir') {
        setSelectedEntry(entry);
      } else {
        loadPath(entry.path);
      }
    } else {
      setSelectedEntry(entry);
    }
  };

  const handleRowDoubleClick = (entry: DirectoryEntry) => {
    if (entry.type === 'dir' || entry.type === 'symlink') {
      if (mode === 'file' && entry.type === 'symlink' && !entry.executable) {
        // Let double-click on a symlink in file mode select it if it matches ext, else attempt browsing
        const lower = entry.name.toLowerCase();
        if (extensions?.some((ext) => lower.endsWith(ext.toLowerCase()))) {
          onSelect(entry.path);
          onClose();
          return;
        }
      }
      loadPath(entry.path);
    } else if (mode === 'file') {
      onSelect(entry.path);
      onClose();
    }
  };

  const chosenPath =
    mode === 'dir'
      ? selectedEntry?.type === 'dir' || selectedEntry?.type === 'symlink'
        ? selectedEntry.path
        : data?.currentPath ?? ''
      : selectedEntry && selectedEntry.type !== 'dir'
        ? selectedEntry.path
        : '';

  const quickPlaces =
    scope === 'local'
      ? [
          { label: '~', path: '~' },
          { label: 'milkv-duo-sdk', path: '~/milkv-duo-sdk' },
          { label: 'milkv-host-tools', path: '~/milkv-host-tools' },
          { label: 'tpu_env', path: '~/tpu_env' },
          { label: '/', path: '/' },
        ]
      : [
          { label: '/root', path: '/root' },
          { label: '/', path: '/' },
          { label: '/mnt/sd', path: '/mnt/sd' },
          { label: '/tmp', path: '/tmp' },
        ];

  const remoteLabel =
    data?.hostLabel ||
    (scope === 'remote'
      ? `${remoteTarget?.sshUser || 'root'}@${remoteTarget?.sshHost || 'board'}:${remoteTarget?.sshPort || 22}`
      : 'WSL2 / local filesystem');

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-2xl rounded-xl bg-[#ECEBE5] border border-[#BDBCB3] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#E2E1DA] border-b border-[#C6C5BD] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {scope === 'local' ? (
                <HardDrive className="w-4 h-4 text-[#4A4C47] shrink-0" />
              ) : (
                <Server className="w-4 h-4 text-[#4A4C47] shrink-0" />
              )}
              <h3 className="font-display text-[15.5px] font-semibold text-[#1E201D] truncate">
                {title}
              </h3>
            </div>
            <p className="text-[11px] font-mono text-[#555752] mt-0.5 truncate">
              {remoteLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close file browser"
            className="w-8 h-8 rounded-full hover:bg-[#D4D3CB] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Toolbar */}
        <div className="px-4 py-3 bg-[#E9E8E2] border-b border-[#D2D1C9] space-y-2.5 shrink-0">
          <form onSubmit={handleGoSubmit} className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!data?.parentPath || loading}
              onClick={() => data?.parentPath && loadPath(data.parentPath)}
              title="Up one folder"
              className="w-8 h-8 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] disabled:opacity-45 border border-[#C6C5BD] flex items-center justify-center cursor-pointer shrink-0"
            >
              <CornerLeftUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => loadPath(data?.homePath || (scope === 'local' ? '~' : '/root'))}
              title="Go to home directory"
              className="w-8 h-8 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] disabled:opacity-45 border border-[#C6C5BD] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Home className="w-3.5 h-3.5" />
            </button>
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              aria-label="Current directory path"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] text-[#1E201D] focus:outline-none focus:border-[#8FA122]"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] border border-[#C6C5BD] text-[12px] font-medium cursor-pointer shrink-0"
            >
              Go
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => loadPath(pathInput)}
              title="Refresh directory"
              className="w-8 h-8 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] disabled:opacity-45 border border-[#C6C5BD] flex items-center justify-center cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </form>

          {/* Quick Jump + Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {quickPlaces.map((q) => (
                <button
                  key={q.path}
                  type="button"
                  disabled={loading}
                  onClick={() => loadPath(q.path)}
                  className="px-2 py-0.5 rounded-md bg-[#DFDED7] hover:bg-[#D2D1C9] border border-[#C6C5BD] font-mono text-[11px] text-[#2F312D] cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {mode === 'file' && extensions && extensions.length > 0 && (
                <label className="inline-flex items-center gap-1 text-[11px] text-[#454742] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={applyExtFilter}
                    onChange={(e) => setApplyExtFilter(e.target.checked)}
                    className="accent-[#6E7F18]"
                  />
                  <span className="font-mono">{extensions.join(', ')}</span>
                </label>
              )}
              <label className="inline-flex items-center gap-1 text-[11px] text-[#454742] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showHidden}
                  onChange={(e) => setShowHidden(e.target.checked)}
                  className="accent-[#6E7F18]"
                />
                <span>Dotfiles</span>
              </label>
              <div className="relative">
                <Search className="w-3 h-3 text-[#666862] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter..."
                  className="pl-6 pr-2 py-1 rounded-md bg-[#F7F6F1] border border-[#C6C5BD] text-[11.5px] w-32 focus:outline-none focus:border-[#8FA122]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Notice / Error Banners */}
        {data?.notice && !error && (
          <div className="px-4 py-2 bg-[#EFEBD7] border-b border-[#D5CEB2] text-[11.5px] text-[#4D4525] shrink-0">
            {data.notice}
          </div>
        )}

        {error && (
          <div className="px-4 py-3 bg-[#F4E1DF] border-b border-[#D8B4AF] text-[12px] text-[#6E2620] shrink-0 break-words">
            {error}
          </div>
        )}

        {/* Directory Entry List */}
        <div className="flex-1 min-h-[240px] overflow-y-auto bg-[#F5F4EE] divide-y divide-[#E4E3DB]">
          {loading ? (
            <div className="h-full min-h-[220px] flex items-center justify-center gap-2 text-[12.5px] text-[#555752]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {scope === 'remote' ? 'Reading directory over SSH…' : 'Reading local directory…'}
              </span>
            </div>
          ) : error && !data ? (
            <div className="h-full min-h-[220px] flex flex-col items-center justify-center gap-2 p-6 text-center text-[12.5px] text-[#555752]">
              <p>
                {scope === 'remote'
                  ? 'Verify passwordless ED25519 SSH connection to your Milk-V Duo S board and retry.'
                  : 'Unable to open this directory on the host running the backend.'}
              </p>
              <button
                type="button"
                onClick={() => loadPath(pathInput)}
                className="px-3 py-1.5 rounded-lg bg-[#DFDED7] border border-[#C6C5BD] text-[#1E201D] font-medium cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="h-full min-h-[200px] flex items-center justify-center p-6 text-[12.5px] text-[#5B5D58]">
              No matching entries in this directory.
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isSelected = selectedEntry?.path === entry.path;
              const isDirLike = entry.type === 'dir';
              return (
                <div
                  key={entry.path}
                  onClick={() => handleRowClick(entry)}
                  onDoubleClick={() => handleRowDoubleClick(entry)}
                  className={`px-4 py-2 flex items-center justify-between gap-3 cursor-pointer transition-colors text-[12.5px] select-none ${
                    isSelected
                      ? 'bg-[#DFF456]/55 text-[#171912]'
                      : 'hover:bg-[#E9E8E1] text-[#1E201D]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {entry.type === 'dir' ? (
                      <Folder className="w-4 h-4 text-[#6B7E17] shrink-0" />
                    ) : entry.type === 'symlink' ? (
                      <Link2 className="w-4 h-4 text-[#5D738A] shrink-0" />
                    ) : entry.executable ? (
                      <FileCode2 className="w-4 h-4 text-[#435E78] shrink-0" />
                    ) : (
                      <FileIcon className="w-4 h-4 text-[#6C6E68] shrink-0" />
                    )}
                    <span className="font-mono text-[12px] truncate">{entry.name}</span>
                    {entry.executable && entry.type !== 'dir' && (
                      <span className="px-1.5 py-0.2 rounded bg-[#DDE3E9] text-[#2F4357] font-mono text-[10px] shrink-0">
                        exec
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!isDirLike && entry.sizeBytes !== null && (
                      <span className="font-mono text-[11px] text-[#5B5D58] tabular-nums">
                        {formatSize(entry.sizeBytes)}
                      </span>
                    )}
                    {isDirLike && mode === 'dir' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          loadPath(entry.path);
                        }}
                        title={`Open ${entry.name}`}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-[#E2E1DA] hover:bg-[#D3D2CA] border border-[#C6C5BD] text-[10.5px] font-medium text-[#2E302C] cursor-pointer"
                      >
                        <span>Open</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    )}
                    {isDirLike && mode === 'file' && (
                      <ChevronRight className="w-3.5 h-3.5 text-[#7A7C76]" />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#E2E1DA] border-t border-[#C6C5BD] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <span className="text-[11px] text-[#555752] block">
              {mode === 'dir' ? 'Selected folder:' : 'Selected file:'}
            </span>
            <span className="font-mono text-[11.5px] text-[#1E201D] truncate block">
              {chosenPath || 'Click a file to select'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] border border-[#C6C5BD] text-[12px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!chosenPath}
              onClick={() => {
                if (chosenPath) {
                  onSelect(chosenPath);
                  onClose();
                }
              }}
              className="px-4 py-1.5 rounded-lg bg-[#DFF456] hover:bg-[#D3E949] border border-[#9BAE23] text-[12px] font-semibold text-[#1B1D14] disabled:opacity-50 cursor-pointer"
            >
              {mode === 'dir' ? 'Select Folder' : 'Select File'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
