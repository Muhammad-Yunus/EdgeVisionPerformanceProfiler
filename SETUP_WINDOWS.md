# Panduan Instalasi Windows (App Native di Windows + Bridge WSL2)

Arsitektur aplikasi:
- **Frontend, Backend Express, dan Database SQLite (`data/edge-vision.db`)** berjalan **native di Windows** (memakai Node.js Windows, mis. `nvm4w`).
- **Koneksi SSH ke Milk-V Duo S** dijalankan **langsung dari Windows** memakai **Windows OpenSSH Client** (`ssh.exe` + `%USERPROFILE%\.ssh\id_ed25519`).
- **WSL2 (`Ubuntu-22.04` / distro pilihan)** hanya di-*spawn* oleh backend Windows saat membutuhkan:
  - Folder & file di WSL2 (`~/milkv-duo-sdk`, `~/milkv-host-tools`, `~/tpu_env`, **TDL SDK**).
  - Eksekusi `model_tool --info` atau pembacaan `*_tpu.mlir`.

> Node.js dan SSH key **tidak** perlu dipasang di dalam WSL2.

## Cara Menjalankan

1. **Double-click** `install.bat`, atau jalankan di PowerShell:
   ```powershell
   .\install.ps1
   ```
2. Tahapan pengecekan otomatis:
   - **Langkah 1:** Memeriksa `Node.js >= 20`, `npm`, dan **Windows OpenSSH Client (`ssh.exe`)**.
   - **Langkah 2:** Memeriksa **WSL2** dan hanya tool Linux yang dibutuhkan bridge (`base64`, `curl`, `python3`).
   - **Langkah 3:** Memeriksa `~/milkv-duo-sdk`, `~/milkv-host-tools`, `~/tpu_env`, `model_tool`, dan deteksi **TDL SDK** di WSL2. Jika belum ditemukan, bisa **`[I]` Input path lain** atau **`[S]` Skip**.
   - **Langkah 4:** Opsional menguji koneksi **passwordless ED25519 SSH** ke Milk-V Duo S langsung dari Windows (`%USERPROFILE%\.ssh\id_ed25519`, bisa di-skip).
   - **Langkah 5:** Menulis `.env` (termasuk `WSL_DISTRO`), menjalankan `npm install`, `npm run lint`, dan `npm run build` **native di Windows**, serta membuat **`start-edge-vision.bat`**.
   - **Langkah 6:** Ringkasan dan opsi langsung menjalankan server di `http://localhost:3000`.

## Opsi Parameter

```powershell
.\install.ps1 -Distro Ubuntu-22.04
.\install.ps1 -SkipBoardCheck
.\install.ps1 -SkipSdkPrompt
.\install.ps1 -NoStart
```

## Menjalankan Ulang

Double-click **`start-edge-vision.bat`** — aplikasi berjalan native di Windows dan otomatis memanggil WSL2 saat mengakses SDK/TPU/TDL/SSH.
