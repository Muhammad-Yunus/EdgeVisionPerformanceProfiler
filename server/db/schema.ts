import { sqliteTable, integer, text, real } from 'drizzle-orm/sqlite-core';

export const targets = sqliteTable('targets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  sshHost: text('ssh_host').notNull(),
  sshUser: text('ssh_user').notNull(),
  sshPort: integer('ssh_port').notNull().default(22),
  coreArch: text('core_arch').notNull(),
  wslSdkPath: text('wsl_sdk_path').notNull(),
  wslHostToolsPath: text('wsl_host_tools_path').notNull().default('~/milkv-host-tools'),
  wslTpuEnvPath: text('wsl_tpu_env_path').notNull(),
  defaultBinaryPath: text('default_binary_path').notNull(),
  defaultModelPath: text('default_model_path').notNull(),
  ionHeapMb: integer('ion_heap_mb').notNull().default(128),
  createdAt: text('created_at').notNull(),
});

export const models = sqliteTable('models', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  cvimodelPath: text('cvimodel_path').notNull(),
  mlirPath: text('mlir_path'),
  inputShape: text('input_shape').notNull(),
  dtype: text('dtype').notNull(),
  totalMacs: real('total_macs').notNull(),
  staticMemMb: real('static_mem_mb').notNull(),
  parsedJson: text('parsed_json'),
  createdAt: text('created_at').notNull(),
});

export const traceSessions = sqliteTable('trace_sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  targetId: integer('target_id')
    .notNull()
    .references(() => targets.id, { onDelete: 'cascade' }),
  modelId: integer('model_id').references(() => models.id, { onDelete: 'set null' }),
  binaryPath: text('binary_path').notNull(),
  recordLabel: text('record_label').notNull(),
  triggerFrame: integer('trigger_frame'),
  fps: real('fps'),
  avgFrameMs: real('avg_frame_ms'),
  tpuMs: real('tpu_ms'),
  cpuMs: real('cpu_ms'),
  tiuMs: real('tiu_ms'),
  tdmaMs: real('tdma_ms'),
  tpuCycles: real('tpu_cycles'),
  tpuFreqMhz: integer('tpu_freq_mhz'),
  ionMemMb: real('ion_mem_mb'),
  ddrReadMb: real('ddr_read_mb'),
  ddrWriteMb: real('ddr_write_mb'),
  socTempC: real('soc_temp_c'),
  captureMode: text('capture_mode').notNull().default('live-ssh'),
  rawTimelineJson: text('raw_timeline_json').notNull(),
  rawCountersJson: text('raw_counters_json').notNull(),
  rawLogs: text('raw_logs').notNull(),
  createdAt: text('created_at').notNull(),
});

export const modelOperators = sqliteTable('model_operators', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  modelId: integer('model_id')
    .notNull()
    .references(() => models.id, { onDelete: 'cascade' }),
  orderIdx: integer('order_idx').notNull(),
  operatorName: text('operator_name').notNull(),
  opType: text('op_type').notNull(),
  kernelStride: text('kernel_stride').notNull(),
  inputShape: text('input_shape').notNull(),
  outputShape: text('output_shape').notNull(),
  dtype: text('dtype').notNull(),
  macs: real('macs').notNull(),
  tensorMemMb: real('tensor_mem_mb').notNull(),
  isCpuFallback: integer('is_cpu_fallback', { mode: 'boolean' }).notNull().default(false),
});
