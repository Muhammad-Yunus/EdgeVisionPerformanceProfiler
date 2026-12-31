# CHANGELOG_FIXES

<!-- ENTRI BARU DI BAWAH BARIS INI -->
### Fix #1 - EXE natify crash saat start: `import.meta.dirname` undefined di bundle CJS
| | |
| --- | --- |
| Tanggal | 2026-12-31 |
| File | `server.ts` |
| Masalah | `EdgeVisionPerformanceProfilerStudio.exe` gagal start: `TypeError [ERR_INVALID_ARG_TYPE]: The "paths[0]" argument must be of type string. Received undefined` di `native/server.cjs:234` (balon "Server failed to start" dari launcher) |
| Akar | `server.ts:21` memakai `path.resolve(import.meta.dirname, 'dist')`. Bundle esbuild CJS (`native/server.cjs`) hanya mensintesis `import.meta.url` (via `define` + banner `__importMetaUrl`), property `dirname` tidak ada → `import.meta.dirname` = `undefined` → `path.resolve(undefined, ...)` melempar `ERR_INVALID_ARG_TYPE` sebelum `app.listen` → launcher `WaitForHealth()` timeout. Pola sama dengan Bug B Fix #7 Natify (`__dirname` dari `import.meta.url` di bundle flat), kali ini varian `import.meta.dirname` |
| Fix | `const distDir = path.resolve(process.cwd(), 'dist')` — anchor ke cwd; launcher Natify menjamin `WorkingDirectory` = root app (template `FindRoot` anchor `package.json`). Dev flow `tsx server.ts` tetap benar karena cwd saat dev = root |
| Verifikasi | Repro sebelum fix: `node native\server.cjs` (cwd root) → exit dengan stack `server.cjs:234:2212`. Setelah fix + `npm run build:native`: `node native\server.cjs` hidup, `/api/health` 200, `/` 200 (len 1568, serve `dist/index.html`). EXE e2e: launcher hidup, port 3007 listening (default launcher, env `PORT`→3007), `/api/health` 200, `/` 200, jendela Edge `--app=http://localhost:3007` terbuka, `data/edge-vision.db` dibuat di ROOT (DB anchor `process.cwd()` benar, tanpa artifact `native/data`); `--shutdown` → launcher + port mati |
| Pelajaran | Jangan pakai `import.meta.dirname` di kode yang akan di-bundle esbuild ke CJS flat; property `dirname`/`filename` hanya ada di runtime Node asli (ESM). Di proyek natify: path runtime wajib di-anchor ke `process.cwd()` (launcher menetapkan root), atau `__dirname` dari `import.meta.url` jika modul tetap satu berkas |
| Log Keyword | import.meta.dirname, ERR_INVALID_ARG_TYPE, paths[0] undefined, server.cjs, natify bundle, FindRoot, cwd |
| Deploy | ✅ LIVE 2026-12-31 — commit `f01c3f9` + `61135bc` di origin/main |
