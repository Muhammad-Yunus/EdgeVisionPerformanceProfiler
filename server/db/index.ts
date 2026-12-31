import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export const DATABASE_PATH = path.resolve(
  process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'edge-vision.db')
);

const dataDir = path.dirname(DATABASE_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const sqlite = new Database(DATABASE_PATH);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });

export function initDatabase(): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      ssh_host TEXT NOT NULL,
      ssh_user TEXT NOT NULL,
      ssh_port INTEGER NOT NULL DEFAULT 22,
      core_arch TEXT NOT NULL,
      wsl_sdk_path TEXT NOT NULL,
      wsl_host_tools_path TEXT NOT NULL DEFAULT '~/milkv-host-tools',
      wsl_tpu_env_path TEXT NOT NULL,
      default_binary_path TEXT NOT NULL,
      default_model_path TEXT NOT NULL,
      ion_heap_mb INTEGER NOT NULL DEFAULT 128,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      cvimodel_path TEXT NOT NULL,
      mlir_path TEXT,
      input_shape TEXT NOT NULL,
      dtype TEXT NOT NULL,
      total_macs REAL NOT NULL,
      static_mem_mb REAL NOT NULL,
      parsed_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trace_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_id INTEGER NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
      model_id INTEGER REFERENCES models(id) ON DELETE SET NULL,
      binary_path TEXT NOT NULL,
      record_label TEXT NOT NULL,
      trigger_frame INTEGER,
      fps REAL,
      avg_frame_ms REAL,
      tpu_ms REAL,
      cpu_ms REAL,
      tiu_ms REAL,
      tdma_ms REAL,
      tpu_cycles REAL,
      tpu_freq_mhz INTEGER,
      ion_mem_mb REAL,
      ddr_read_mb REAL,
      ddr_write_mb REAL,
      soc_temp_c REAL,
      capture_mode TEXT NOT NULL DEFAULT 'live-ssh',
      raw_timeline_json TEXT NOT NULL,
      raw_counters_json TEXT NOT NULL,
      raw_logs TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS model_operators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      order_idx INTEGER NOT NULL,
      operator_name TEXT NOT NULL,
      op_type TEXT NOT NULL,
      kernel_stride TEXT NOT NULL,
      input_shape TEXT NOT NULL,
      output_shape TEXT NOT NULL,
      dtype TEXT NOT NULL,
      macs REAL NOT NULL,
      tensor_mem_mb REAL NOT NULL,
      is_cpu_fallback INTEGER NOT NULL DEFAULT 0
    );
  `);

  // Safe additive migration for existing SQLite DBs created before wsl_host_tools_path existed
  const cols = sqlite.pragma('table_info(targets)') as { name: string }[];
  if (!cols.some((c) => c.name === 'wsl_host_tools_path')) {
    sqlite.exec(`ALTER TABLE targets ADD COLUMN wsl_host_tools_path TEXT NOT NULL DEFAULT '~/milkv-host-tools';`);
  }
}
