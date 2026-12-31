# Panduan Instalasi Windows (WSL2 + Milk-V Duo S)

Gunakan installer otomatis yang sudah disediakan di root proyek ini untuk memeriksa **WSL2**, dependency sistem (`Node.js`, `npm`, `ssh`, `python3`, `make`, `g++`), folder SDK Milk-V, koneksi **target board**, lalu memasang dan membuild aplikasi secara lengkap.

## Cara Menjalankan

1. **Double-click** `install.bat` (direkomendasikan), **atau** jalankan dari PowerShell:
   ```powershell
   .\install.ps1
   ```
2. Ikuti langkah interaktif:
   - **Langkah 1 (WSL2):** Mengecek `wsl.exe` dan memilih distribusi Linux (mis. `Ubuntu`).
   - **Langkah 2 (Dependency):** Memeriksa `Node.js >= 20`, `npm`, `openssh-client`, `curl`, `git`, `python3`, `make`, `g++` di dalam WSL2 dan menawarkan instalasi otomatis via `apt-get` jika ada yang kurang.
   - **Langkah 3 (Folder SDK):** Memeriksa `~/milkv-duo-sdk`, `~/milkv-host-tools`, dan `~/tpu_env` (serta `model_tool`). Jika folder tidak ditemukan, Anda bisa memilih:
     - **`[I]` Input** path folder lain di WSL2.
     - **`[S]` Skip** untuk melanjutkan instalasi dan mengaturnya nanti di aplikasi (lengkap dengan ikon Browse folder).
   - **Langkah 4 (Target Board):** Opsional memeriksa koneksi **passwordless ED25519 SSH** ke Milk-V Duo S (default `root@192.168.42.1:22`). Bisa di-skip jika board belum dicolok.
   - **Langkah 5 (Install & Build):** Membuat file `.env` (tanpa menimpa file yang sudah ada tanpa konfirmasi), menjalankan `npm install`, `npm run lint`, `npm run build`, dan membuat launcher **`start-edge-vision.bat`**.
   - **Langkah 6 (Selesai):** Menampilkan ringkasan status dan menawarkan menjalankan aplikasi di `http://localhost:3000`.

## Opsi Parameter Tambahan

```powershell
# Lewati pengecekan SSH board
.\install.ps1 -SkipBoardCheck

# Lewati prompt folder SDK jika belum ada
.\install.ps1 -SkipSdkPrompt

# Tentukan distro WSL2 tertentu dan jangan langsung start server
.\install.ps1 -Distro Ubuntu -NoStart
```

## Menjalankan Ulang Setelah Instalasi

Cukup double-click **`start-edge-vision.bat`**. Browser akan otomatis membuka `http://localhost:3000`.
