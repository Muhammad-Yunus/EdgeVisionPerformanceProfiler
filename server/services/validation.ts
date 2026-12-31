import { z } from 'zod';

const SAFE_HOST_RE = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$|^[0-9a-fA-F:]+$/;
const SAFE_USER_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const SAFE_POSIX_PATH_RE = /^[a-zA-Z0-9._/~-]{1,260}$/;

export const safeHostSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((v) => !v.startsWith('-') && SAFE_HOST_RE.test(v), 'Invalid SSH host or IP');

export const safeUserSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((v) => !v.startsWith('-') && SAFE_USER_RE.test(v), 'Invalid SSH username');

export const safePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(260)
  .refine(
    (v) => !v.startsWith('-') && !v.includes('..') && SAFE_POSIX_PATH_RE.test(v),
    'Invalid file path'
  );

export const targetCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sshHost: safeHostSchema,
  sshUser: safeUserSchema,
  sshPort: z.number().int().min(1).max(65535).default(22),
  coreArch: z.string().trim().min(1).max(64),
  wslSdkPath: safePathSchema.default('~/milkv-duo-sdk'),
  wslHostToolsPath: safePathSchema.default('~/milkv-host-tools'),
  wslTpuEnvPath: safePathSchema.default('~/tpu_env'),
  defaultBinaryPath: safePathSchema,
  defaultModelPath: safePathSchema,
  ionHeapMb: z.number().int().min(16).max(512).default(128),
});

export const targetUpdateSchema = targetCreateSchema.partial();

export const parseModelSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  cvimodelPath: safePathSchema,
  mlirPath: safePathSchema.optional().or(z.literal('')),
  wslTpuEnvPath: safePathSchema.optional(),
  wslHostToolsPath: safePathSchema.optional(),
});

export const captureSchema = z.object({
  targetId: z.number().int().positive(),
  modelId: z.number().int().positive().optional(),
  binaryPath: safePathSchema,
  cvimodelPath: safePathSchema.optional().or(z.literal('')),
  extraArgs: z.array(z.string().trim().max(120).refine((v) => !/[;&|`$<>]/.test(v), 'Unsafe argument')).max(16).optional(),
  enablePmu: z.boolean().default(true),
  timeoutSec: z.number().int().min(5).max(180).optional(),
  label: z.string().trim().max(80).optional(),
});

export const browsePathSchema = z
  .string()
  .trim()
  .max(260)
  .refine(
    (v) => v === '' || (!v.startsWith('-') && !v.includes('..') && SAFE_POSIX_PATH_RE.test(v)),
    'Invalid directory path'
  );

export const browseLocalSchema = z.object({
  path: browsePathSchema.optional(),
  mode: z.enum(['dir', 'file', 'any']).default('any'),
});

export const browseRemoteSchema = z.object({
  targetId: z.number().int().positive().optional(),
  sshHost: safeHostSchema.optional(),
  sshUser: safeUserSchema.optional(),
  sshPort: z.number().int().min(1).max(65535).optional(),
  path: browsePathSchema.optional(),
  mode: z.enum(['dir', 'file', 'any']).default('any'),
});

export function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

