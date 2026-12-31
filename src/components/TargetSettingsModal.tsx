import { useState } from 'react';
import { X, Wifi, Save, Loader2, Trash2, FolderOpen } from 'lucide-react';
import type { TargetRecord } from '../../shared/types';
import { api } from '../lib/api';
import { FileBrowserModal } from './FileBrowserModal';

interface TargetSettingsModalProps {
  target: TargetRecord | null;
  onClose: () => void;
  onSaved: (saved: TargetRecord, isNew: boolean) => void;
  onDeleted?: (deletedId: number) => void;
}

export function TargetSettingsModal({
  target,
  onClose,
  onSaved,
  onDeleted,
}: TargetSettingsModalProps) {
  const isCreate = target === null;
  const [form, setForm] = useState({
    name: target?.name ?? 'Milk-V Duo S',
    sshHost: target?.sshHost ?? '192.168.42.1',
    sshUser: target?.sshUser ?? 'root',
    sshPort: target?.sshPort ?? 22,
    coreArch: target?.coreArch ?? 'C906 RISC-V @ 1GHz',
    wslSdkPath: target?.wslSdkPath ?? '~/milkv-duo-sdk',
    wslHostToolsPath: target?.wslHostToolsPath ?? '~/milkv-host-tools',
    wslTpuEnvPath: target?.wslTpuEnvPath ?? '~/tpu_env',
    defaultBinaryPath: target?.defaultBinaryPath ?? '/root/app/vision_app',
    defaultModelPath: target?.defaultModelPath ?? '/root/models/model.cvimodel',
    ionHeapMb: target?.ionHeapMb ?? 128,
  });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [browseField, setBrowseField] = useState<
    | null
    | {
        key: 'wslSdkPath' | 'wslHostToolsPath' | 'wslTpuEnvPath' | 'defaultBinaryPath' | 'defaultModelPath';
        title: string;
        scope: 'local' | 'remote';
        mode: 'dir' | 'file';
        extensions?: string[];
      }
  >(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const saved = isCreate
        ? await api.createTarget(form)
        : await api.updateTarget(target.id, form);
      setStatusMsg({ ok: true, text: isCreate ? 'Target board added to SQLite.' : 'Target configuration saved.' });
      onSaved(saved, isCreate);
      if (isCreate) onClose();
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      let id = target?.id;
      if (!id) {
        const created = await api.createTarget(form);
        onSaved(created, true);
        id = created.id;
      } else {
        await api.updateTarget(id, form);
      }
      const res = await api.testSsh(id);
      setStatusMsg({
        ok: res.reachable,
        text: res.reachable
          ? `${res.message} (${res.kernelInfo}, ${res.latencyMs} ms)`
          : res.message,
      });
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'SSH test failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = async () => {
    if (!target || !onDeleted) return;
    setSaving(true);
    try {
      await api.deleteTarget(target.id);
      onDeleted(target.id);
      onClose();
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Delete failed' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Target Board & WSL2 Settings"
    >
      <div className="w-full max-w-xl rounded-xl bg-[#ECEBE5] border border-[#C2C1B8] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#E2E1DA] border-b border-[#C6C5BD] flex items-center justify-between">
          <div>
            <h2 className="font-display text-[16px] font-semibold text-[#1E201D]">
              {isCreate ? 'Add Target Board (Milk-V Duo S)' : 'Target Board & WSL2 Configuration'}
            </h2>
            <p className="text-[11.5px] text-[#555752]">
              Passwordless ED25519 SSH connection and WSL2 workspace paths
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

        <form onSubmit={handleSave} className="p-5 space-y-3 text-[12.5px]">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Board Name</span>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Core Architecture</span>
              <select
                value={form.coreArch}
                onChange={(e) => setForm({ ...form, coreArch: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD]"
              >
                <option value="C906 RISC-V @ 1GHz">C906 RISC-V @ 1GHz</option>
                <option value="Cortex-A53 ARM @ 1GHz">Cortex-A53 ARM @ 1GHz</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block space-y-1">
              <span className="font-medium text-[#2E302C]">SSH Host</span>
              <input
                type="text"
                required
                value={form.sshHost}
                onChange={(e) => setForm({ ...form, sshHost: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Port</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={form.sshPort}
                onChange={(e) => setForm({ ...form, sshPort: Number(e.target.value) })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">SSH User</span>
              <input
                type="text"
                required
                value={form.sshUser}
                onChange={(e) => setForm({ ...form, sshUser: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">ION Heap Limit (MB)</span>
              <input
                type="number"
                min={16}
                max={512}
                value={form.ionHeapMb}
                onChange={(e) => setForm({ ...form, ionHeapMb: Number(e.target.value) })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">WSL2 SDK</span>
              <div className="relative flex items-center">
                <input
                  type="text"
                  required
                  value={form.wslSdkPath}
                  onChange={(e) => setForm({ ...form, wslSdkPath: e.target.value })}
                  className="w-full pl-2.5 pr-8 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[11.5px] focus:outline-none focus:border-[#8FA122]"
                />
                <button
                  type="button"
                  title="Browse WSL2 / local SDK folder"
                  aria-label="Browse WSL2 SDK folder"
                  onClick={() =>
                    setBrowseField({
                      key: 'wslSdkPath',
                      title: 'Select WSL2 SDK Folder',
                      scope: 'local',
                      mode: 'dir',
                    })
                  }
                  className="absolute right-1 w-6 h-6 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">Host Tools</span>
              <div className="relative flex items-center">
                <input
                  type="text"
                  required
                  value={form.wslHostToolsPath}
                  onChange={(e) => setForm({ ...form, wslHostToolsPath: e.target.value })}
                  className="w-full pl-2.5 pr-8 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[11.5px] focus:outline-none focus:border-[#8FA122]"
                />
                <button
                  type="button"
                  title="Browse WSL2 / local Host Tools folder"
                  aria-label="Browse Host Tools folder"
                  onClick={() =>
                    setBrowseField({
                      key: 'wslHostToolsPath',
                      title: 'Select milkv-host-tools Folder',
                      scope: 'local',
                      mode: 'dir',
                    })
                  }
                  className="absolute right-1 w-6 h-6 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-[#2E302C]">tpu_env</span>
              <div className="relative flex items-center">
                <input
                  type="text"
                  required
                  value={form.wslTpuEnvPath}
                  onChange={(e) => setForm({ ...form, wslTpuEnvPath: e.target.value })}
                  className="w-full pl-2.5 pr-8 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[11.5px] focus:outline-none focus:border-[#8FA122]"
                />
                <button
                  type="button"
                  title="Browse WSL2 / local tpu_env folder"
                  aria-label="Browse tpu_env folder"
                  onClick={() =>
                    setBrowseField({
                      key: 'wslTpuEnvPath',
                      title: 'Select tpu_env Folder',
                      scope: 'local',
                      mode: 'dir',
                    })
                  }
                  className="absolute right-1 w-6 h-6 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-medium text-[#2E302C]">Default Compiled C Binary Path (on board)</span>
            <div className="relative flex items-center">
              <input
                type="text"
                required
                value={form.defaultBinaryPath}
                onChange={(e) => setForm({ ...form, defaultBinaryPath: e.target.value })}
                className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] focus:outline-none focus:border-[#8FA122]"
              />
              <button
                type="button"
                title="Browse remote Milk-V Duo S over SSH"
                aria-label="Browse remote compiled binary path via SSH"
                onClick={() =>
                  setBrowseField({
                    key: 'defaultBinaryPath',
                    title: 'Select Compiled Binary (Milk-V Duo S)',
                    scope: 'remote',
                    mode: 'file',
                  })
                }
                className="absolute right-1.5 w-7 h-7 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </label>

          <label className="block space-y-1">
            <span className="font-medium text-[#2E302C]">Default .cvimodel Path (on board)</span>
            <div className="relative flex items-center">
              <input
                type="text"
                required
                value={form.defaultModelPath}
                onChange={(e) => setForm({ ...form, defaultModelPath: e.target.value })}
                className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-[#F7F6F1] border border-[#C6C5BD] font-mono text-[12px] focus:outline-none focus:border-[#8FA122]"
              />
              <button
                type="button"
                title="Browse remote Milk-V Duo S over SSH"
                aria-label="Browse remote .cvimodel path via SSH"
                onClick={() =>
                  setBrowseField({
                    key: 'defaultModelPath',
                    title: 'Select .cvimodel File (Milk-V Duo S)',
                    scope: 'remote',
                    mode: 'file',
                    extensions: ['.cvimodel'],
                  })
                }
                className="absolute right-1.5 w-7 h-7 rounded-md flex items-center justify-center text-[#4F514C] hover:text-[#1E201D] hover:bg-[#E4E3DB] cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>
          </label>

          {statusMsg && (
            <p
              className={`text-[12px] rounded-md px-3 py-2 border break-words ${
                statusMsg.ok
                  ? 'bg-[#E9F2C6] border-[#B2C747] text-[#28300F]'
                  : 'bg-[#F4E1DF] border-[#D8B4AF] text-[#6E2620]'
              }`}
            >
              {statusMsg.text}
            </p>
          )}

          <div className="pt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={handleTest}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] border border-[#C6C5BD] text-[12px] font-medium cursor-pointer"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                <span>Test SSH</span>
              </button>
              {!isCreate && onDeleted && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#F0DFDD] hover:bg-[#E7CFCB] border border-[#D4B0AC] text-[12px] text-[#7A2A24] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg bg-[#DFDED7] hover:bg-[#D4D3CB] border border-[#C6C5BD] text-[12.5px] font-medium cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DFF456] hover:bg-[#D3E949] border border-[#9BAE23] text-[12.5px] font-semibold text-[#1B1D14] disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : isCreate ? 'Add Target' : 'Save Config'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {browseField && (
        <FileBrowserModal
          title={browseField.title}
          scope={browseField.scope}
          mode={browseField.mode}
          initialPath={form[browseField.key]}
          extensions={browseField.extensions}
          remoteTarget={
            browseField.scope === 'remote'
              ? {
                  sshHost: form.sshHost.trim(),
                  sshUser: form.sshUser.trim(),
                  sshPort: Number(form.sshPort) || 22,
                }
              : undefined
          }
          onSelect={(selected) => setForm((prev) => ({ ...prev, [browseField.key]: selected }))}
          onClose={() => setBrowseField(null)}
        />
      )}
    </div>
  );
}
