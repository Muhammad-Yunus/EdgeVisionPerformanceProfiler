<#
.SYNOPSIS
    Windows Installer & Environment Checker for Edge Vision Performance Profiler (Milk-V Duo S / SG2000).
.DESCRIPTION
    Checks WSL2, installs/verifies required dependencies inside WSL2 (Node.js, npm, OpenSSH, native build tools),
    checks Milk-V SDK / host-tools / tpu_env folders (with interactive custom path input or skip),
    checks SSH connectivity to the Milk-V Duo S target board (with skip option),
    writes local .env configuration, builds the app, and creates a 1-click launcher.
.EXAMPLE
    .\install.ps1
    .\install.ps1 -Distro Ubuntu -SkipBoardCheck
#>

[CmdletBinding()]
param(
    [string]$Distro = "",
    [switch]$SkipBoardCheck,
    [switch]$SkipSdkPrompt,
    [switch]$NoStart
)

$ErrorActionPreference = "Stop"

# --- Console helpers ---
function Write-Banner {
    Write-Host ""
    Write-Host "======================================================================" -ForegroundColor DarkGray
    Write-Host "  Edge Vision - Performance Profiler (Milk-V Duo S / SG2000)" -ForegroundColor Yellow
    Write-Host "  Windows + WSL2 Setup & Dependency Installer" -ForegroundColor Gray
    Write-Host "======================================================================" -ForegroundColor DarkGray
    Write-Host ""
}

function Write-Step([string]$StepNum, [string]$Title) {
    Write-Host ""
    Write-Host "[$StepNum] $Title" -ForegroundColor Cyan
    Write-Host "----------------------------------------------------------------------" -ForegroundColor DarkGray
}

function Write-Ok([string]$Msg)   { Write-Host "  [OK]   $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { Write-Host "  [WARN] $Msg" -ForegroundColor Yellow }
function Write-Err([string]$Msg)  { Write-Host "  [ERR]  $Msg" -ForegroundColor Red }
function Write-Info([string]$Msg) { Write-Host "  [INFO] $Msg" -ForegroundColor Gray }

function ConvertTo-BashSingleQuote([string]$Value) {
    return "'" + ($Value -replace "'", "'\''") + "'"
}

function Test-SafePosixPath([string]$Value) {
    if ([string]::IsNullOrWhiteSpace($Value)) { return $false }
    if ($Value.StartsWith("-")) { return $false }
    if ($Value -match '\.\.') { return $false }
    return ($Value -match '^[a-zA-Z0-9._/~:-]+$')
}

function Invoke-WslCmd {
    param(
        [string]$TargetDistro,
        [string]$Command,
        [switch]$PassThru
    )
    $normalized = ($Command -replace "`r`n", "`n")
    $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($normalized))
    $tmpFile = "/tmp/.ev_" + [Guid]::NewGuid().ToString("N") + ".sh"
    $loader = "echo $b64 | base64 -d > $tmpFile && bash -l $tmpFile; rc=`$?; rm -f $tmpFile; exit `$rc"

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if ($PassThru) {
            $raw = & wsl.exe -d $TargetDistro -- sh -c $loader 2>&1
            $code = $LASTEXITCODE
            $text = (($raw | Out-String) -replace "`0", "").Trim()
            return [PSCustomObject]@{
                ExitCode = $code
                Output   = $text
            }
        } else {
            & wsl.exe -d $TargetDistro -- sh -c $loader
            return $LASTEXITCODE
        }
    } finally {
        $ErrorActionPreference = $prevEap
    }
}

function Convert-WinToWslPath([string]$TargetDistro, [string]$WinPath) {
    $full = [System.IO.Path]::GetFullPath($WinPath)
    if ($full -match '^([A-Za-z]):\\(.*)$') {
        $drive = $Matches[1].ToLower()
        $rest = $Matches[2] -replace '\\', '/'
        return "/mnt/$drive/$rest"
    }
    $quoted = ConvertTo-BashSingleQuote $full
    $res = Invoke-WslCmd -TargetDistro $TargetDistro -Command "wslpath -u $quoted" -PassThru
    if ($res.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($res.Output)) {
        return $res.Output.Trim()
    }
    return $full
}

function Read-YesNo([string]$Prompt, [bool]$DefaultYes = $true) {
    $hint = if ($DefaultYes) { "[Y/n]" } else { "[y/N]" }
    $ans = Read-Host "  $Prompt $hint"
    if ([string]::IsNullOrWhiteSpace($ans)) { return $DefaultYes }
    return ($ans.Trim().ToLower() -in @("y", "yes", "ya"))
}

# Summary collector
$Summary = [System.Collections.Generic.List[PSCustomObject]]::new()
function Add-Summary([string]$Item, [string]$Status, [string]$Detail) {
    $Summary.Add([PSCustomObject]@{
        Item   = $Item
        Status = $Status
        Detail = $Detail
    })
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Banner

# ==============================================================================
# STEP 1: Check WSL2 availability & select distribution
# ==============================================================================
Write-Step "1/6" "Memeriksa WSL2 di Windows..."

$wslExe = Get-Command wsl.exe -ErrorAction SilentlyContinue
if (-not $wslExe) {
    Write-Err "wsl.exe tidak ditemukan pada sistem Windows ini."
    Write-Info "Jalankan PowerShell sebagai Administrator lalu ketik: wsl --install"
    Write-Info "Setelah restart Windows dan Ubuntu terpasang, jalankan ulang install.bat."
    exit 1
}

$prevEapList = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$rawList = & wsl.exe -l -q 2>&1
$listExit = $LASTEXITCODE
$ErrorActionPreference = $prevEapList
if ($listExit -ne 0) {
    Write-Err "WSL2 belum aktif atau belum ada distribusi Linux terpasang."
    if (Read-YesNo "Ingin mencoba mengaktifkan/install WSL2 (membutuhkan Administrator)?") {
        Start-Process powershell -Verb RunAs -ArgumentList "-NoExit -Command wsl --install"
        Write-Info "Ikuti jendela Administrator, restart Windows jika diminta, lalu jalankan ulang install.bat."
    }
    exit 1
}

$distros = @()
foreach ($line in $rawList) {
    $clean = ("$line" -replace "`0", "").Trim()
    if (-not [string]::IsNullOrWhiteSpace($clean) -and $clean -notmatch '^Windows Subsystem') {
        $distros += $clean
    }
}

if ($distros.Count -eq 0) {
    Write-Err "Tidak ada distro Linux WSL2 yang terpasang (contoh: Ubuntu)."
    Write-Info "Jalankan: wsl --install -d Ubuntu"
    exit 1
}

$SelectedDistro = ""
if (-not [string]::IsNullOrWhiteSpace($Distro)) {
    if ($distros -contains $Distro) {
        $SelectedDistro = $Distro
    } else {
        Write-Err "Distro '$Distro' tidak ditemukan. Distro tersedia: $($distros -join ', ')"
        exit 1
    }
} elseif ($distros.Count -eq 1) {
    $SelectedDistro = $distros[0]
} else {
    Write-Host "  Distro WSL2 terdeteksi:" -ForegroundColor White
    for ($i = 0; $i -lt $distros.Count; $i++) {
        Write-Host "    [$($i + 1)] $($distros[$i])"
    }
    $pick = Read-Host "  Pilih nomor distro (default: 1)"
    $idx = 0
    if ([int]::TryParse($pick, [ref]$idx) -and $idx -ge 1 -and $idx -le $distros.Count) {
        $SelectedDistro = $distros[$idx - 1]
    } else {
        $SelectedDistro = $distros[0]
    }
}

# Verify distro is running WSL2 (not stuck/corrupted)
$wslVerRes = Invoke-WslCmd -TargetDistro $SelectedDistro -Command 'echo "__EV__$USER|$HOME|$(uname -r)"' -PassThru
if ($wslVerRes.ExitCode -ne 0) {
    Write-Err "Gagal menjalankan perintah di distro '$SelectedDistro'."
    Write-Info $wslVerRes.Output
    exit 1
}

$evMatch = [regex]::Match($wslVerRes.Output, '__EV__([^\r\n]+)')
$evLine = if ($evMatch.Success) { $evMatch.Groups[1].Value } else { $wslVerRes.Output }
$wslParts = $evLine.Split('|')
$WslUser = if ($wslParts.Length -ge 1 -and $wslParts[0]) { $wslParts[0].Trim() } else { "ubuntu" }
$WslHome = if ($wslParts.Length -ge 2 -and $wslParts[1]) { $wslParts[1].Trim() } else { "/home/$WslUser" }
$WslKernel = if ($wslParts.Length -ge 3 -and $wslParts[2]) { $wslParts[2].Trim() } else { "unknown" }

Write-Ok "WSL2 aktif: distro='$SelectedDistro', user='$WslUser', home='$WslHome' ($WslKernel)"
Add-Summary "WSL2 ($SelectedDistro)" "OK" "$WslUser@$WslHome"

# ==============================================================================
# STEP 2: Check required dependencies inside WSL2
# ==============================================================================
Write-Step "2/6" "Memeriksa dependency di dalam WSL2 ($SelectedDistro)..."

$missingApt = @()
$needNode = $false

# Node.js check (require >= 20, recommend 22 LTS)
$nodeRes = Invoke-WslCmd -TargetDistro $SelectedDistro -Command 'command -v node >/dev/null && node -v || echo MISSING' -PassThru
if ($nodeRes.Output -match '^v(\d+)\.') {
    $nodeMajor = [int]$Matches[1]
    if ($nodeMajor -ge 20) {
        Write-Ok "Node.js $($nodeRes.Output)"
        Add-Summary "Node.js" "OK" $nodeRes.Output
    } else {
        Write-Warn "Node.js $($nodeRes.Output) terlalu lama (disarankan v20/v22 LTS)."
        $needNode = $true
    }
} else {
    Write-Warn "Node.js belum terpasang di WSL2."
    $needNode = $true
}

# npm check
$npmRes = Invoke-WslCmd -TargetDistro $SelectedDistro -Command 'command -v npm >/dev/null && npm -v || echo MISSING' -PassThru
if ($npmRes.Output -ne "MISSING" -and $npmRes.Output -match '^\d+\.') {
    Write-Ok "npm $($npmRes.Output)"
} else {
    Write-Warn "npm belum terpasang di WSL2."
    $needNode = $true
}

# Core CLI + native build tools for better-sqlite3
$toolChecks = @(
    @{ Cmd = "ssh";     Pkg = "openssh-client"; Label = "OpenSSH client (ssh)" },
    @{ Cmd = "curl";    Pkg = "curl";           Label = "curl" },
    @{ Cmd = "git";     Pkg = "git";            Label = "git" },
    @{ Cmd = "python3"; Pkg = "python3";        Label = "python3 (build better-sqlite3)" },
    @{ Cmd = "make";    Pkg = "make";           Label = "make (build better-sqlite3)" },
    @{ Cmd = "g++";     Pkg = "g++";            Label = "g++ (build better-sqlite3)" }
)

foreach ($t in $toolChecks) {
    $res = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "command -v $($t.Cmd) >/dev/null && echo OK || echo MISSING" -PassThru
    if ($res.Output -eq "OK") {
        Write-Ok "$($t.Label)"
    } else {
        Write-Warn "$($t.Label) belum terpasang (paket: $($t.Pkg))"
        if ($missingApt -notcontains $t.Pkg) {
            $missingApt += $t.Pkg
        }
    }
}

if ($needNode -or $missingApt.Count -gt 0) {
    Write-Host ""
    Write-Info "Dependency yang perlu dipasang di WSL2:"
    if ($needNode) { Write-Info "  - Node.js 22 LTS + npm (via NodeSource apt repository)" }
    if ($missingApt.Count -gt 0) { Write-Info "  - Paket apt: $($missingApt -join ', ')" }

    if (Read-YesNo "Install dependency yang kurang di dalam WSL2 sekarang?") {
        $basePkgs = @("ca-certificates", "gnupg") + $missingApt
        $pkgStr = ($basePkgs | Select-Object -Unique) -join " "
        Write-Info "Menjalankan apt-get update & install (mungkin meminta password sudo WSL2)..."
        $aptCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "sudo apt-get update && sudo apt-get install -y $pkgStr"
        if ($aptCode -ne 0) {
            Write-Err "Instalasi paket apt gagal (exit code $aptCode). Periksa koneksi internet / sudo."
            Add-Summary "WSL2 Packages" "WARN" "Sebagian gagal dipasang"
        } else {
            Write-Ok "Paket sistem WSL2 berhasil dipasang."
            Add-Summary "WSL2 Packages" "OK" "Terpasang"
        }

        if ($needNode) {
            Write-Info "Memasang Node.js 22 LTS di WSL2..."
            $nodeInstallCmd = "curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs"
            $nodeCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command $nodeInstallCmd
            if ($nodeCode -eq 0) {
                $vCheck = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "node -v" -PassThru
                Write-Ok "Node.js $($vCheck.Output) berhasil dipasang."
                Add-Summary "Node.js" "OK" $vCheck.Output
            } else {
                Write-Err "Instalasi Node.js gagal. Pasang Node.js 20/22 LTS secara manual lalu jalankan ulang installer."
                Add-Summary "Node.js" "MISSING" "Instalasi gagal"
                exit 1
            }
        }
    } else {
        Write-Warn "Instalasi dependency dilewati. Build mungkin gagal jika Node.js/compiler belum lengkap."
        Add-Summary "WSL2 Dependencies" "SKIP" "Dilewati oleh user"
    }
} else {
    Add-Summary "WSL2 Dependencies" "OK" "Lengkap"
}

# ==============================================================================
# STEP 3: Check Milk-V SDK, Host Tools, and tpu_env folders (input or skip)
# ==============================================================================
Write-Step "3/6" "Memeriksa folder SDK Milk-V Duo S di WSL2..."

function Resolve-WslFolderCheck {
    param(
        [string]$Label,
        [string]$DefaultPath,
        [string]$SummaryKey
    )

    $candidate = $DefaultPath
    while ($true) {
        $expandedExpr = if ($candidate -eq "~") {
            '"$HOME"'
        } elseif ($candidate.StartsWith("~/")) {
            '"$HOME/"' + (ConvertTo-BashSingleQuote ($candidate.Substring(2)))
        } else {
            ConvertTo-BashSingleQuote $candidate
        }

        $chk = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "test -d $expandedExpr && echo OK || echo MISSING" -PassThru
        if ($chk.Output -eq "OK") {
            Write-Ok "$Label ditemukan: $candidate"
            Add-Summary $SummaryKey "OK" $candidate
            return $candidate
        }

        Write-Warn "$Label tidak ditemukan di: $candidate"
        if ($SkipSdkPrompt) {
            Write-Info "$Label dilewati (-SkipSdkPrompt)."
            Add-Summary $SummaryKey "SKIP" "Tidak ditemukan ($candidate)"
            return $DefaultPath
        }

        $choice = Read-Host "  Pilih aksi untuk $Label - [I] Input folder lain / [S] Skip (default: S)"
        if ([string]::IsNullOrWhiteSpace($choice) -or $choice.Trim().ToLower() -eq "s") {
            Write-Info "$Label dilewati. Anda bisa mengubah path-nya nanti di aplikasi (Settings + Browse)."
            Add-Summary $SummaryKey "SKIP" "Dilewati ($candidate)"
            return $DefaultPath
        }

        if ($choice.Trim().ToLower() -eq "i") {
            $custom = Read-Host "  Masukkan path folder WSL2 untuk $Label (contoh: ~/sdk/$SummaryKey atau /home/$WslUser/...)"
            $custom = $custom.Trim()
            if (-not (Test-SafePosixPath $custom)) {
                Write-Err "Format path tidak valid. Hindari spasi/karakter khusus atau '..'."
                continue
            }
            $candidate = $custom
        }
    }
}

$SdkPath = Resolve-WslFolderCheck -Label "Milk-V Duo SDK" -DefaultPath "~/milkv-duo-sdk" -SummaryKey "milkv-duo-sdk"
$HostToolsPath = Resolve-WslFolderCheck -Label "Milk-V Host Tools" -DefaultPath "~/milkv-host-tools" -SummaryKey "milkv-host-tools"
$TpuEnvPath = Resolve-WslFolderCheck -Label "TPU MLIR Environment (tpu_env)" -DefaultPath "~/tpu_env" -SummaryKey "tpu_env"

# Detect model_tool inside PATH / tpu_env / host-tools
$qTpu = if ($TpuEnvPath.StartsWith("~/")) { '"$HOME/"' + (ConvertTo-BashSingleQuote $TpuEnvPath.Substring(2)) } else { ConvertTo-BashSingleQuote $TpuEnvPath }
$qTools = if ($HostToolsPath.StartsWith("~/")) { '"$HOME/"' + (ConvertTo-BashSingleQuote $HostToolsPath.Substring(2)) } else { ConvertTo-BashSingleQuote $HostToolsPath }
$mtCheck = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "command -v model_tool 2>/dev/null || find $qTpu $qTools -maxdepth 4 -type f -name model_tool 2>/dev/null | head -n 1 || true" -PassThru
if (-not [string]::IsNullOrWhiteSpace($mtCheck.Output)) {
    Write-Ok "model_tool terdeteksi: $($mtCheck.Output)"
    Add-Summary "model_tool" "OK" $mtCheck.Output
} else {
    Write-Warn "model_tool belum terdeteksi di PATH / $TpuEnvPath / $HostToolsPath (opsional; bisa aktifkan venv tpu_env nanti)."
    Add-Summary "model_tool" "SKIP" "Tidak terdeteksi"
}

# ==============================================================================
# STEP 4: Check Milk-V Duo S target board & passwordless SSH
# ==============================================================================
Write-Step "4/6" "Memeriksa koneksi target board Milk-V Duo S (SSH)..."

$BoardHost = "192.168.42.1"
$BoardUser = "root"
$BoardPort = "22"

if ($SkipBoardCheck) {
    Write-Info "Pengecekan board dilewati (-SkipBoardCheck)."
    Add-Summary "Target Board SSH" "SKIP" "Dilewati flag"
} else {
    $doBoard = Read-YesNo "Periksa koneksi SSH ke target board Milk-V Duo S sekarang?" $true
    if (-not $doBoard) {
        Write-Info "Pengecekan board dilewati. Anda bisa menambah & tes board kapan saja dari UI."
        Add-Summary "Target Board SSH" "SKIP" "Dilewati oleh user"
    } else {
        $inHost = Read-Host "  IP / Host Milk-V Duo S (default: $BoardHost)"
        if (-not [string]::IsNullOrWhiteSpace($inHost)) { $BoardHost = $inHost.Trim() }

        $inUser = Read-Host "  SSH User (default: $BoardUser)"
        if (-not [string]::IsNullOrWhiteSpace($inUser)) { $BoardUser = $inUser.Trim() }

        $inPort = Read-Host "  SSH Port (default: $BoardPort)"
        if (-not [string]::IsNullOrWhiteSpace($inPort) -and $inPort -match '^\d+$') { $BoardPort = $inPort.Trim() }

        if ($BoardHost -notmatch '^[a-zA-Z0-9._:-]+$' -or $BoardUser -notmatch '^[a-zA-Z0-9._-]+$') {
            Write-Warn "Format host/user SSH tidak valid - melewati uji koneksi."
            Add-Summary "Target Board SSH" "SKIP" "Input tidak valid"
        } else {
            # Check ED25519 key in WSL2
            $keyChk = Invoke-WslCmd -TargetDistro $SelectedDistro -Command 'test -f "$HOME/.ssh/id_ed25519.pub" && echo OK || echo MISSING' -PassThru
            if ($keyChk.Output -ne "OK") {
                Write-Warn "SSH key ED25519 belum ditemukan di ~/.ssh/id_ed25519."
                if (Read-YesNo "Buat SSH key ED25519 baru di WSL2 (tanpa passphrase opsional untuk akses otomatis)?" $false) {
                    Invoke-WslCmd -TargetDistro $SelectedDistro -Command 'mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh" && ssh-keygen -t ed25519 -f "$HOME/.ssh/id_ed25519" -C "edge-vision-wsl2"' | Out-Null
                }
            } else {
                Write-Ok "SSH key ED25519 tersedia di ~/.ssh/id_ed25519.pub"
            }

            $qTarget = ConvertTo-BashSingleQuote "$BoardUser@$BoardHost"
            $qPort = ConvertTo-BashSingleQuote $BoardPort
            Write-Info "Menguji passwordless SSH ke ${BoardUser}@${BoardHost}:${BoardPort}..."
            $sshRes = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "ssh -o BatchMode=yes -o ConnectTimeout=4 -o StrictHostKeyChecking=accept-new -p $qPort -- $qTarget 'uname -sr'" -PassThru
            if ($sshRes.ExitCode -eq 0) {
                Write-Ok "Terhubung ke Milk-V Duo S: $($sshRes.Output)"
                Add-Summary "Target Board SSH" "OK" "${BoardUser}@${BoardHost}:${BoardPort} ($($sshRes.Output))"
            } else {
                Write-Warn "Belum bisa konek passwordless SSH ke ${BoardUser}@${BoardHost}:${BoardPort}."
                Write-Info "Pastikan board terhubung (USB RNDIS / Ethernet) dan salin SSH key dengan:"
                Write-Host "    wsl -d $SelectedDistro -- ssh-copy-id -p $BoardPort $BoardUser@$BoardHost" -ForegroundColor DarkYellow
                Add-Summary "Target Board SSH" "WARN" "Belum terhubung (bisa setup nanti)"
            }
        }
    }
}

# ==============================================================================
# STEP 5: Prepare project directory, write .env, install npm deps & build
# ==============================================================================
Write-Step "5/6" "Menginstal dependency aplikasi & build produksi..."

$CurrentWslDir = Convert-WinToWslPath -TargetDistro $SelectedDistro -WinPath $ScriptDir
$InstallWslDir = $CurrentWslDir

if ($CurrentWslDir.StartsWith("/mnt/")) {
    Write-Info "Proyek berada di filesystem Windows ($CurrentWslDir)."
    Write-Info "Untuk performa npm & SQLite terbaik di WSL2, disarankan menyalin ke home WSL2 (~/edge-vision-profiler)."
    if (Read-YesNo "Salin & install di ~/edge-vision-profiler (Y) atau install langsung di folder ini (n)?" $false) {
        $InstallWslDir = "$WslHome/edge-vision-profiler"
        $qSrc = ConvertTo-BashSingleQuote "$CurrentWslDir/."
        $qDst = ConvertTo-BashSingleQuote $InstallWslDir
        Write-Info "Menyalin source code ke $InstallWslDir..."
        $copyCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "mkdir -p $qDst && (command -v rsync >/dev/null && rsync -a --exclude node_modules --exclude dist --exclude data $qSrc $qDst || cp -r $qSrc $qDst)"
        if ($copyCode -ne 0) {
            Write-Err "Gagal menyalin proyek ke WSL2."
            exit 1
        }
        Write-Ok "Source code disalin ke $InstallWslDir"
    }
}

$qAppDir = ConvertTo-BashSingleQuote $InstallWslDir

# Write .env safely (preserve existing .env unless user confirms)
$envCheck = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "test -f $qAppDir/.env && echo EXISTS || echo MISSING" -PassThru
$writeEnv = $true
if ($envCheck.Output -eq "EXISTS") {
    $writeEnv = Read-YesNo "File .env sudah ada. Timpa konfigurasi path default dengan hasil deteksi?" $false
}

if ($writeEnv) {
    $envLines = @(
        "# Generated by install.ps1",
        "DATABASE_PATH=./data/edge-vision.db",
        "MILKV_SSH_HOST=$BoardHost",
        "MILKV_SSH_USER=$BoardUser",
        "MILKV_SSH_PORT=$BoardPort",
        "WSL_SDK_PATH=$SdkPath",
        "WSL_HOST_TOOLS_PATH=$HostToolsPath",
        "WSL_TPU_ENV_PATH=$TpuEnvPath"
    )
    $envBody = ($envLines -join "`n") + "`n"
    $envB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($envBody))
    $writeCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "echo '$envB64' | base64 -d > $qAppDir/.env"
    if ($writeCode -eq 0) {
        Write-Ok "File .env tersimpan di $InstallWslDir/.env"
    } else {
        Write-Warn "Gagal menulis file .env (tidak fatal)."
    }
} else {
    Write-Info "File .env lama dipertahankan."
}

# npm install
Write-Info "Menjalankan npm install di $InstallWslDir ..."
$npmCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "cd $qAppDir && npm install"
if ($npmCode -ne 0) {
    Write-Err "npm install gagal (exit code $npmCode). Pastikan koneksi internet dan build tools (python3/make/g++) tersedia."
    Add-Summary "npm install" "ERR" "Exit code $npmCode"
    exit 1
}
Write-Ok "npm install selesai."
Add-Summary "npm install" "OK" "Selesai"

# Type check (lint)
Write-Info "Menjalankan pemeriksaan TypeScript (npm run lint)..."
$lintCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "cd $qAppDir && npm run lint"
if ($lintCode -eq 0) {
    Write-Ok "TypeScript check lulus tanpa error."
} else {
    Write-Warn "npm run lint melaporkan peringatan/error (code $lintCode)."
}

# Production build
Write-Info "Membangun frontend produksi (npm run build)..."
$buildCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "cd $qAppDir && npm run build"
if ($buildCode -ne 0) {
    Write-Err "npm run build gagal (exit code $buildCode)."
    Add-Summary "Build App" "ERR" "Exit code $buildCode"
    exit 1
}
Write-Ok "Build produksi selesai (dist/)."
Add-Summary "Build App" "OK" "dist/ siap"

# Save launcher metadata & generate start-edge-vision.bat
$metaObj = [PSCustomObject]@{
    distro = $SelectedDistro
    wslDir = $InstallWslDir
    port   = 3000
}
$metaPath = Join-Path $ScriptDir ".edge-vision-install.json"
$metaObj | ConvertTo-Json | Set-Content -Path $metaPath -Encoding UTF8

$startBatPath = Join-Path $ScriptDir "start-edge-vision.bat"
$batContent = @"
@echo off
title Edge Vision - Performance Profiler
echo Menjalankan Edge Vision Performance Profiler di WSL2 ($SelectedDistro)...
echo Buka browser di: http://localhost:3000
echo Tekan Ctrl+C untuk berhenti.
echo.
start "" "http://localhost:3000"
wsl.exe -d "$SelectedDistro" -- bash -lc "cd $qAppDir && NODE_ENV=production npm start"
pause
"@
Set-Content -Path $startBatPath -Value $batContent -Encoding ASCII
Write-Ok "Launcher dibuat: start-edge-vision.bat"

# ==============================================================================
# STEP 6: Summary & Optional Launch
# ==============================================================================
Write-Step "6/6" "Ringkasan Instalasi"

foreach ($row in $Summary) {
    $color = switch ($row.Status) {
        "OK"   { "Green" }
        "SKIP" { "Gray" }
        "WARN" { "Yellow" }
        default { "Red" }
    }
    Write-Host ("  [{0,-4}] {1,-24} {2}" -f $row.Status, $row.Item, $row.Detail) -ForegroundColor $color
}

Write-Host ""
Write-Host "  Instalasi selesai! Aplikasi siap dijalankan di: http://localhost:3000" -ForegroundColor Green
Write-Host "  Untuk menjalankan ulang kapan saja, cukup double-click: start-edge-vision.bat" -ForegroundColor Gray
Write-Host ""

if (-not $NoStart) {
    if (Read-YesNo "Jalankan Edge Vision Performance Profiler sekarang?" $true) {
        Start-Process "http://localhost:3000"
        Write-Info "Menjalankan server (tekan Ctrl+C untuk berhenti)..."
        Invoke-WslCmd -TargetDistro $SelectedDistro -Command "cd $qAppDir && NODE_ENV=production npm start" | Out-Null
    }
}
