<div align="center">

<img src="./public/favicon.svg" alt="Edge Vision Logo" width="76" height="76" />

# Edge Vision — Performance Profiler

**Hardware-grounded performance profiler for Milk-V Duo S (Sophgo SG2000) edge vision pipelines — zero mock data, real TPU PMU counters, ION memory inspection, MMF/kernel logs, and static `.cvimodel` / `.mlir` operator analysis.**

<p>
  <img src="https://img.shields.io/badge/Target-Milk--V%20Duo%20S%20(SG2000)-C7F233?style=flat-square&labelColor=2F312E" alt="Target Milk-V Duo S" />
  <img src="https://img.shields.io/badge/Host-Windows%20%2B%20WSL2%20Bridge-6E716F?style=flat-square&labelColor=2F312E" alt="Windows + WSL2 Bridge" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white&labelColor=2F312E" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white&labelColor=2F312E" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8.3-646CFF?style=flat-square&logo=vite&logoColor=white&labelColor=2F312E" alt="Vite" />
  <img src="https://img.shields.io/badge/Express-4.21-000000?style=flat-square&logo=express&logoColor=white&labelColor=2F312E" alt="Express" />
  <img src="https://img.shields.io/badge/SQLite-Drizzle%20ORM-C5F74F?style=flat-square&logo=sqlite&logoColor=white&labelColor=2F312E" alt="SQLite Drizzle ORM" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white&labelColor=2F312E" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Data-100%25%20Real%20Hardware-5B8512?style=flat-square&labelColor=2F312E" alt="100% Real Hardware" />
</p>

<br />

<img src="./docs/trace-timeline.png" alt="Edge Vision — Trace Timeline" width="100%" />

</div>

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/tpu-pmu-counters.png" alt="TPU PMU Hardware Counters" width="100%" /><br />
      <sub><b>TPU PMU Hardware Counters</b> — Real TIU vs TDMA overlap, cycles, DDR traffic &amp; run-to-run SQLite comparison</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/ion-memory.png" alt="ION Carveout Heap & Video Buffer Pools" width="100%" /><br />
      <sub><b>ION Memory &amp; VB Pools</b> — Live <code>cvi_carveout_heap_dump/summary</code> &amp; <code>/proc/cvitek/vb</code> inspection</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/model-graph.png" alt="Static Model Operator Graph" width="100%" /><br />
      <sub><b>Static Model Operator Graph</b> — Parsed YOLOv11n (<code>*_tpu.mlir</code> / <code>.cvimodel</code>) via WSL2 toolchain</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/mmf-kernel-logs.png" alt="MMF / Kernel Logs" width="100%" /><br />
      <sub><b>MMF / Kernel Logs</b> — Filterable <code>dmesg</code>, VI, VPSS, PMU, <code>stdout</code> &amp; <code>stderr</code> output</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/target-config-modal.png" alt="Target Board & WSL2 Configuration" width="100%" /><br />
      <sub><b>Target &amp; WSL2 Config</b> — Native Windows ED25519 SSH + integrated WSL2 &amp; SSH folder browsers</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/live-capture-modal.png" alt="Run Live SSH Capture" width="100%" /><br />
      <sub><b>Run Live SSH Capture</b> — Bounded capture window, <code>TPU_ENABLE_PMU=1</code>, model linking &amp; scrollable error logs</sub>
    </td>
  </tr>
</table>

---

## Key Highlights

- **Zero mock / seed data**: Every metric, chart, table row, and log entry comes directly from the Milk-V Duo S board (`TPU_ENABLE_PMU=1`, `/sys/kernel/debug/ion/*`, `/proc/cvitek/*`, `dmesg`) or the real WSL2 toolchain (`model_tool`, `*_tpu.mlir`). Unreported fields render honestly as `—`.
- **Windows-native app + WSL2 bridge**: The web UI, Express backend, and SQLite database run natively on Windows. WSL2 (`Ubuntu-22.04`) is spawned strictly for the Milk-V SDK, host tools, `tpu_env`, `model_tool`, and WSL2 filesystem browsing.
- **Direct Windows OpenSSH to target**: SSH connections to the Milk-V Duo S run straight from Windows `ssh.exe` (using `%USERPROFILE%\.ssh\id_ed25519`) — never tunneled through WSL2.
- **SG2000-safe remote lifecycle**: Automatically sets `LD_LIBRARY_PATH` (`/mnt/system/lib`, `/mnt/system/usr/lib`, `/mnt/system/usr/lib/3rd`, and binary dirs), runs `pinmux_setup.sh` when present, captures `stdout`/`stderr` to temp files, stops continuous vision loops with **`SIGUSR1` → `SIGKILL`** (avoiding `SIGTERM`/`SIGINT` double-release hangs), and detects kernel-stuck PIDs.
- **Optional native Windows desktop shell**: Built-in `native/` launcher (Edge/Chrome app mode, system tray, lime `#C7F233` frame theme, and `/api/health` lifecycle management).

---

## Project Structure

```text
EdgeVisionPerformanceProfiler/
├── docs/                          # README screenshots
├── native/                        # Windows native shell launcher (Natify)
│   ├── Launcher.cs                # C# tray + browser app-mode launcher
│   ├── build.mjs                  # Bundles server.cjs & compiles .exe
│   ├── icon.svg / make-icon.ps1   # Desktop icon generation
│   └── theme/                     # Edge window frame accent theme (#C7F233)
├── public/
│   └── favicon.svg                # Circular lime SoC/chip favicon
├── server/
│   ├── db/
│   │   ├── index.ts               # SQLite initialization & additive migrations
│   │   └── schema.ts              # Drizzle ORM tables (targets, models, trace_sessions, model_operators)
│   ├── services/
│   │   ├── fsBrowser.ts           # Secure WSL2 & remote SSH directory browser
│   │   ├── modelParser.ts         # Real .cvimodel (model_tool) & *_tpu.mlir parser via WSL2
│   │   ├── sshRunner.ts           # Live capture runner, SG2000 watchdog & CV181x PMU parser
│   │   ├── validation.ts          # Zod schemas & POSIX shell single-quoting helpers
│   │   └── wslBridge.ts           # Base64 WSL2 script runner & native host ssh.exe executor
│   └── index.ts                   # Express REST API routes
├── shared/
│   └── types.ts                   # Shared TypeScript interfaces (API, timeline, PMU, ION, models)
├── src/
│   ├── components/
│   │   ├── views/
│   │   │   ├── TraceTimelineView.tsx   # Synchronized timeline, scrubber, zoom & operator panel
│   │   │   ├── CpuFlameGraphView.tsx   # CPU call-stack view (from [EV_TRACE] samples)
│   │   │   ├── TpuPmuCountersView.tsx  # TIU/TDMA overlap, DDR traffic, SQLite comparison & raw PMU
│   │   │   ├── IonMemoryView.tsx       # ION carveout heap & VB pool telemetry
│   │   │   ├── ModelGraphView.tsx      # Searchable/sortable model operator table
│   │   │   └── LogsView.tsx            # Filterable dmesg, VI, VPSS, PMU, stdout & stderr viewer
│   │   ├── CaptureModal.tsx            # Live SSH capture dialog with bounded window & copyable errors
│   │   ├── FileBrowserModal.tsx        # Dual-scope WSL2 / remote SSH path picker
│   │   ├── SubHeaderToolbar.tsx        # Target selector, session picker, KPI bar & actions
│   │   ├── TargetSettingsModal.tsx     # SSH & WSL2 workspace configuration modal
│   │   └── TopHeader.tsx               # Navigation header bar
│   ├── lib/
│   │   └── api.ts                 # Typed REST client
│   ├── App.tsx                    # Root shell (full-lime frame, state, routing & modals)
│   ├── index.css                  # Tailwind CSS v4 theme tokens
│   └── main.tsx                   # React entrypoint
├── server.ts                      # Root entrypoint (/api/health, static/Vite middleware, listen)
├── install.ps1 / install.bat      # Automated Windows + WSL2 + SSH dependency installer
├── start-edge-vision.bat          # One-click Windows production launcher
├── SETUP_WINDOWS.md               # Detailed Windows setup notes
├── drizzle.config.ts              # Drizzle Kit configuration
├── vite.config.ts                 # Vite 8 build config
├── package.json                   # Scripts & dependencies
└── .env.example                   # Environment variable template
```

---

## Application System Architecture

```mermaid
flowchart LR
    subgraph WIN["Windows Host (Native)"]
        UI["React 19 + Tailwind v4 UI<br/>(Browser or Natify .exe)"]
        API["Express Backend<br/>(server.ts / server/index.ts)"]
        DB[("SQLite<br/>data/edge-vision.db<br/>(Drizzle ORM)")]
        SSH["Native ssh.exe<br/>%USERPROFILE%\\.ssh\\id_ed25519"]
        UI <-->|"HTTP /api/*"| API
        API <--> DB
        API --> SSH
    end

    subgraph WSL["WSL2 (Ubuntu-22.04)"]
        TOOLS["milkv-duo-sdk<br/>milkv-host-tools<br/>tpu_env / model_tool<br/>*_tpu.mlir"]
    end

    subgraph BOARD["Milk-V Duo S (Sophgo SG2000)"]
        BIN["Target C/C++ Binary<br/>(duos_vision_app.elf)<br/>TPU_ENABLE_PMU=1"]
        KERN["Kernel Telemetry<br/>/sys/kernel/debug/ion/*<br/>/proc/cvitek/{vb,vi,vpss}<br/>/proc/tpu/usage_profiling<br/>thermal_zone0 &amp; dmesg"]
    end

    API -->|"wsl.exe (Base64 bash)"| TOOLS
    SSH -->|"ED25519 SSH<br/>SIGUSR1 → SIGKILL lifecycle"| BIN
    SSH -->|"Live readouts"| KERN
```

### Capture & Parsing Flow

1. **Pre-flight & Environment Setup**: Native `ssh.exe` checks reachability, sets `LD_LIBRARY_PATH` (matching `runner.sh` including `/mnt/system/usr/lib/3rd`), executes `pinmux_setup.sh` if present, and safely stops any prior stray instance using `SIGUSR1` → `SIGKILL`.
2. **Bounded Execution**: Launches the target binary with `TPU_ENABLE_PMU=1`, `stdbuf -oL -eL` (when available), and detached `stdout`/`stderr` temp logs (`/tmp/.ev_out_*.log`, `/tmp/.ev_err_*.log`) so continuous camera loops terminate cleanly after the configured **Capture Window (5–180s)**.
3. **Real Hardware Parsing**:
   - **Sophgo CV181x PMU blocks** (`inference total info`): parses `cv181x_tpu_clock`, `tiu_exe_ms`, `tdma_exe_ms`, `inference_ms`, `tiu_exe_tick`, `tdma_exe_tick`, `inference_tick`, `tiu_exe_percent`, `tdma_exe_percent`, `paralellism_percent`, `inferece_data`, and `inference_bw` into aggregate KPIs and real per-inference counter samples.
   - **Optional `[EV_TRACE]` JSON markers**: If your C/C++ app emits `[EV_TRACE] {"track":"cpu_pre","label":"Preproc","start_ms":0,"dur_ms":2.5}`, those spans populate the MMF, CPU Pre-proc, CPU Post-proc, and Flame Graph tracks automatically.
   - **Kernel snapshots**: Collects ION carveout heap summary, VB pools, VI/VPSS state, SoC temperature, and `dmesg`.
4. **Persistence**: Stores targets, parsed models/operators, and trace sessions locally in SQLite (`data/edge-vision.db`).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Lucide React |
| **Backend** | Node.js, Express 4, Zod 4, `tsx`, `dotenv` |
| **Persistence** | SQLite (`better-sqlite3`) + Drizzle ORM & Drizzle Kit |
| **Host / Target Bridge** | Windows native OpenSSH (`ssh.exe`), WSL2 (`wsl.exe` Base64 script runner) |
| **Toolchain Integration** | Milk-V Duo SDK, `milkv-host-tools`, `tpu_env`, `model_tool`, MLIR (`*_tpu.mlir`) |
| **Desktop Wrapper** | Optional Windows native shell (`native/Launcher.cs` + `native/build.mjs` / Natify) |

---

## How to Build

### Prerequisites

- **Windows 10/11** with **Node.js 20+ / 22 LTS** and npm
- **OpenSSH Client** installed on Windows (`ssh.exe`)
- **WSL2** (`Ubuntu-22.04`) containing your Milk-V workspace (e.g. `~/milkv-duo-sdk`, `~/milkv-host-tools`, `~/tpu_env`) — optional if you only need live board telemetry
- **Milk-V Duo S (SG2000)** reachable over passwordless **ED25519 SSH** from Windows (`%USERPROFILE%\.ssh\id_ed25519`)

### 1. Install Dependencies

```powershell
git clone https://github.com/Muhammad-Yunus/EdgeVisionPerformanceProfiler.git
cd EdgeVisionPerformanceProfiler
npm install
```

### 2. Development Mode

```powershell
cp .env.example .env
npm run dev
```

Runs Express + Vite middleware at `http://localhost:3000`.

### 3. Production Build (Web App)

```powershell
npm run lint
npm run build
```

Outputs compiled frontend assets into `dist/`.

### 4. Production Build (Windows Native Shell — Optional)

```powershell
npm run build:native
```

Bundles `native/server.cjs`, generates icons from `native/icon.svg`, and compiles `native/EdgeVisionPerformanceProfilerStudio.exe` (default port `3007`, health check `/api/health`).

---

## How to Deploy

### Option A — Automated Windows Installer (Recommended)

Run from PowerShell or double-click `install.bat`:

```powershell
.\install.ps1
```

The installer verifies WSL2 and your Milk-V SDK folders, checks native Windows Node.js/npm & SSH connectivity to the Milk-V Duo S, writes `.env`, runs `npm install`, and builds `dist/`. See [`SETUP_WINDOWS.md`](./SETUP_WINDOWS.md) for details.

### Option B — Start Production Server Directly

Use the launcher script:

```bat
start-edge-vision.bat
```

Or run manually from PowerShell:

```powershell
$env:NODE_ENV = "production"
$env:PORT = "3000"   # or EDGEVISIONPERFORMANCEPROFILER_PORT="3007"
npm start
```

### Option C — Deploy as Windows Desktop App (Native Launcher)

1. Build once with `npm run build:native` (or package via `natify --name EdgeVisionPerformanceProfiler --port 3007 --accent '#C7F233'`).
2. Run `native\EdgeVisionPerformanceProfilerStudio.exe`.
   - Automatically starts `native/server.cjs` and waits for `GET /api/health`.
   - Opens in Edge/Chrome app mode with a dedicated taskbar icon and `#C7F233` frame accent.
   - Stops the local backend cleanly from the window close or system tray **Exit** action.

### Environment Variables (`.env`)

```dotenv
PORT="3000"
# EDGEVISIONPERFORMANCEPROFILER_PORT="3007"   # Optional override (used by Natify launcher)
DATABASE_PATH="./data/edge-vision.db"
WSL_DISTRO=""                                 # Leave empty for default WSL2 distro, e.g. "Ubuntu-22.04"
WSL_HOST_TOOLS_PATH="~/milkv-host-tools"
MILKV_SSH_PORT="22"
```

### Target Board Checklist (Milk-V Duo S)

- Passwordless ED25519 SSH enabled from Windows (`%USERPROFILE%\.ssh\id_ed25519` → `/root/.ssh/authorized_keys`).
- Firmware `.so` libraries match the SDK used to compile your binary (`libcvi_tdl.so`, `libsys.so`, `libvenc.so`, `libawb.so`, `libisp.so`, `libcviruntime.so`, etc. under `/mnt/system/lib`, `/mnt/system/usr/lib`, `/mnt/system/usr/lib/3rd`, or `<binary_dir>/lib`).
- Kernel debugfs/proc interfaces available (`/sys/kernel/debug/ion/cvi_carveout_heap_dump/summary`, `/proc/cvitek/vb`, `/proc/cvitek/vi`, `/proc/cvitek/vpss`).
- Optional: Emit `[EV_TRACE]` JSON lines from your C/C++ vision app to populate MMF, CPU Pre-proc, CPU Post-proc, Avg Frame, and Flame Graph tracks:

```c
printf("[EV_TRACE] {\"frame\":30,\"track\":\"cpu_pre\",\"label\":\"Preproc\",\"start_ms\":0.0,\"dur_ms\":2.4}\n");
fflush(stdout);
```

### Health Check Endpoint

```http
GET /api/health
```

Returns `200 OK`:

```json
{
  "ok": true,
  "status": "ok",
  "app": "EdgeVisionPerformanceProfiler",
  "timestamp": "2026-12-31T00:00:00.000Z"
}
```
