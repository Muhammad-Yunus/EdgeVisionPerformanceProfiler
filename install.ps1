<#
.SYNOPSIS
    Windows Installer & Environment Checker for Edge Vision Performance Profiler (Milk-V Duo S / SG2000).
.DESCRIPTION
    Installs and runs the Edge Vision app NATIVELY on Windows (Node.js + Express + SQLite),
    while the Windows backend spawns WSL2 ONLY for Milk-V host tools, TPU SDK / TDL SDK,
    model_tool, WSL2 filesystem browsing, and ED25519 SSH to the Milk-V Duo S board.
.EXAMPLE
    .\install.ps1
    .\install.ps1 -Distro Ubuntu-22.04 -SkipBoardCheck
#>

[CmdletBinding()]
param(
    [string]$Distro = "",
    [switch]$SkipBoardCheck,
    [switch]$SkipSdkPrompt,
    [switch]$NoStart
)

$ErrorActionPreference = "Stop"

# --- Console helpers (explicit CRLF prevents staircase output after wsl.exe) ---
function Write-CLine([string]$Msg = "", [ConsoleColor]$Color = [ConsoleColor]::Gray) {
    $prev = [Console]::ForegroundColor
    try {
        [Console]::ForegroundColor = $Color
        [Console]::Out.Write("`r$Msg`r`n")
    } finally {
        [Console]::ForegroundColor = $prev
    }
}

function Write-Banner {
    Write-CLine ""
    Write-CLine "======================================================================" DarkGray
    Write-CLine "  Edge Vision - Performance Profiler (Milk-V Duo S / SG2000)" Yellow
    Write-CLine "  Windows Native App + WSL2 Host/TPU/TDL SDK Bridge Installer" Gray
    Write-CLine "======================================================================" DarkGray
    Write-CLine ""
}

function Write-Step([string]$StepNum, [string]$Title) {
    Write-CLine ""
    Write-CLine "[$StepNum] $Title" Cyan
    Write-CLine "----------------------------------------------------------------------" DarkGray
}

function Write-Ok([string]$Msg)   { Write-CLine "  [OK]   $Msg" Green }
function Write-Warn([string]$Msg) { Write-CLine "  [WARN] $Msg" Yellow }
function Write-Err([string]$Msg)  { Write-CLine "  [ERR]  $Msg" Red }
function Write-Info([string]$Msg) { Write-CLine "  [INFO] $Msg" Gray }

function Read-CPrompt([string]$Prompt) {
    [Console]::Out.Write("`r")
    return (Read-Host $Prompt)
}

function Get-EvMarker([string]$Output) {
    $m = [regex]::Match($Output, '__EV__([^\r\n]*)')
    if ($m.Success) { return $m.Groups[1].Value.Trim() }
    return ""
}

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
        [Console]::Out.Write("`r")
    }
}

function Read-YesNo([string]$Prompt, [bool]$DefaultYes = $true) {
    $hint = if ($DefaultYes) { "[Y/n]" } else { "[y/N]" }
    $ans = Read-CPrompt "  $Prompt $hint"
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
# STEP 1: Check native Windows Node.js & npm (App runs on Windows!)
# ==============================================================================
Write-Step "1/6" "Memeriksa runtime Windows (Node.js & npm)..."

$winNode = Get-Command node -ErrorAction SilentlyContinue
$winNpm = Get-Command npm -ErrorAction SilentlyContinue

if (-not $winNode) {
    Write-Err "Node.js belum ditemukan di Windows."
    Write-Info "Install Node.js 20/22 LTS di Windows (mis. via nvm4w atau nodejs.org), lalu jalankan ulang install.ps1."
    exit 1
}

$nodeVer = (& node -v 2>&1 | Out-String).Trim()
if ($nodeVer -match '^v(\d+)\.') {
    $nodeMajor = [int]$Matches[1]
    if ($nodeMajor -ge 20) {
        Write-Ok "Windows Node.js $nodeVer ($($winNode.Source))"
        Add-Summary "Windows Node.js" "OK" $nodeVer
    } else {
        Write-Err "Windows Node.js $nodeVer terlalu lama (minimal v20, disarankan v22 LTS)."
        exit 1
    }
} else {
    Write-Warn "Tidak dapat membaca versi Node.js ($nodeVer)."
}

if (-not $winNpm) {
    Write-Err "npm belum ditemukan di Windows."
    exit 1
}
$npmVer = (& npm -v 2>&1 | Out-String).Trim()
Write-Ok "Windows npm $npmVer ($($winNpm.Source))"
Add-Summary "Windows npm" "OK" $npmVer

$winSsh = Get-Command ssh.exe -ErrorAction SilentlyContinue
if ($winSsh) {
    Write-Ok "Windows OpenSSH Client ($($winSsh.Source))"
    Add-Summary "Windows OpenSSH" "OK" "ssh.exe tersedia"
} else {
    Write-Warn "Windows OpenSSH Client (ssh.exe) belum ditemukan."
    Write-Info "Aktifkan lewat Settings -> Apps -> Optional Features -> OpenSSH Client."
    Add-Summary "Windows OpenSSH" "WARN" "Belum terpasang"
}

# ==============================================================================
# STEP 2: Check WSL2 & WSL2 tools only (NO Node.js required inside WSL2!)
# ==============================================================================
Write-Step "2/6" "Memeriksa WSL2 & dependency bridge (untuk SDK / host tools / SSH)..."

$SelectedDistro = ""
$WslAvailable = $false
$WslUser = ""
$WslHome = ""

$wslExe = Get-Command wsl.exe -ErrorAction SilentlyContinue
if (-not $wslExe) {
    Write-Warn "wsl.exe tidak ditemukan di Windows."
    Write-Info "App tetap dapat dipasang di Windows, namun fitur browse WSL2/SSH/model_tool membutuhkan WSL2."
    Add-Summary "WSL2" "SKIP" "wsl.exe tidak ditemukan"
} else {
    $prevEapList = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $rawList = & wsl.exe -l -q 2>&1
    $listExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEapList

    $distros = @()
    if ($listExit -eq 0) {
        foreach ($line in $rawList) {
            $clean = ("$line" -replace "`0", "").Trim()
            if (-not [string]::IsNullOrWhiteSpace($clean) -and $clean -notmatch '^Windows Subsystem') {
                $distros += $clean
            }
        }
    }

    if ($distros.Count -eq 0) {
        Write-Warn "Tidak ada distro WSL2 terpasang (contoh: Ubuntu-22.04)."
        Add-Summary "WSL2" "SKIP" "Tidak ada distro"
    } else {
        if (-not [string]::IsNullOrWhiteSpace($Distro)) {
            if ($distros -contains $Distro) {
                $SelectedDistro = $Distro
            } else {
                Write-Err "Distro '$Distro' tidak ditemukan. Tersedia: $($distros -join ', ')"
                exit 1
            }
        } elseif ($distros.Count -eq 1) {
            $SelectedDistro = $distros[0]
        } else {
            Write-CLine "  Distro WSL2 terdeteksi:" White
            for ($i = 0; $i -lt $distros.Count; $i++) {
                Write-CLine "    [$($i + 1)] $($distros[$i])" Gray
            }
            $pick = Read-CPrompt "  Pilih nomor distro (default: 1)"
            $idx = 0
            if ([int]::TryParse($pick, [ref]$idx) -and $idx -ge 1 -and $idx -le $distros.Count) {
                $SelectedDistro = $distros[$idx - 1]
            } else {
                $SelectedDistro = $distros[0]
            }
        }

        $wslVerRes = Invoke-WslCmd -TargetDistro $SelectedDistro -Command 'echo "__EV__$USER|$HOME|$(uname -r)"' -PassThru
        if ($wslVerRes.ExitCode -eq 0) {
            $evLine = Get-EvMarker $wslVerRes.Output
            $parts = $evLine.Split('|')
            $WslUser = if ($parts.Length -ge 1 -and $parts[0]) { $parts[0].Trim() } else { "ubuntu" }
            $WslHome = if ($parts.Length -ge 2 -and $parts[1]) { $parts[1].Trim() } else { "/home/$WslUser" }
            $WslKernel = if ($parts.Length -ge 3 -and $parts[2]) { $parts[2].Trim() } else { "unknown" }
            $WslAvailable = $true
            Write-Ok "WSL2 aktif: distro='$SelectedDistro', user='$WslUser', home='$WslHome' ($WslKernel)"
            Add-Summary "WSL2 ($SelectedDistro)" "OK" "$WslUser@$WslHome"
        } else {
            Write-Warn "Gagal menjalankan perintah di distro '$SelectedDistro'."
            Add-Summary "WSL2" "WARN" "Gagal diakses"
        }
    }
}

# Check only WSL2 tools actually spawned by the Windows backend (no Node.js in WSL2!)
$missingApt = @()
if ($WslAvailable) {
    $toolChecks = @(
        @{ Cmd = "base64";  Pkg = "coreutils";      Label = "base64 (bridge loader)" },
        @{ Cmd = "curl";    Pkg = "curl";           Label = "curl" },
        @{ Cmd = "python3"; Pkg = "python3";        Label = "python3 (untuk model_tool.py)" }
    )
    foreach ($t in $toolChecks) {
        $res = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "command -v $($t.Cmd) >/dev/null 2>&1 && echo __EV__OK || echo __EV__MISSING" -PassThru
        if ((Get-EvMarker $res.Output) -eq "OK") {
            Write-Ok "$($t.Label)"
        } else {
            Write-Warn "$($t.Label) belum terpasang (paket: $($t.Pkg))"
            if ($missingApt -notcontains $t.Pkg) { $missingApt += $t.Pkg }
        }
    }

    if ($missingApt.Count -gt 0) {
        if (Read-YesNo "Install paket WSL2 yang kurang ($($missingApt -join ', ')) sekarang?") {
            $pkgStr = $missingApt -join " "
            $aptCode = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "sudo apt-get update && sudo apt-get install -y $pkgStr"
            if ($aptCode -eq 0) {
                Write-Ok "Paket WSL2 terpasang."
                Add-Summary "WSL2 Tools" "OK" "Terpasang"
            } else {
                Write-Warn "Sebagian paket apt gagal dipasang (exit code $aptCode)."
                Add-Summary "WSL2 Tools" "WARN" "Sebagian gagal"
            }
        } else {
            Write-Info "Instalasi paket WSL2 dilewati."
            Add-Summary "WSL2 Tools" "SKIP" "Dilewati oleh user"
        }
    } else {
        Add-Summary "WSL2 Tools" "OK" "Lengkap (Node.js tidak perlu di WSL2)"
    }
}

# ==============================================================================
# STEP 3: Check Milk-V SDK, Host Tools, TPU Env & TDL SDK folders inside WSL2
# ==============================================================================
Write-Step "3/6" "Memeriksa folder SDK / Host Tools / TPU / TDL di WSL2..."

$SdkPath = "~/milkv-duo-sdk"
$HostToolsPath = "~/milkv-host-tools"
$TpuEnvPath = "~/tpu_env"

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

        $chk = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "test -d $expandedExpr && echo __EV__OK || echo __EV__MISSING" -PassThru
        if ((Get-EvMarker $chk.Output) -eq "OK") {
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

        $choice = Read-CPrompt "  Pilih aksi untuk $Label - [I] Input folder lain / [S] Skip (default: S)"
        if ([string]::IsNullOrWhiteSpace($choice) -or $choice.Trim().ToLower() -eq "s") {
            Write-Info "$Label dilewati. Path bisa diatur nanti dari aplikasi (Settings + Browse WSL2)."
            Add-Summary $SummaryKey "SKIP" "Dilewati ($candidate)"
            return $DefaultPath
        }

        if ($choice.Trim().ToLower() -eq "i") {
            $custom = Read-CPrompt "  Masukkan path folder WSL2 untuk $Label (contoh: ~/sdk/$SummaryKey atau /home/$WslUser/...)"
            $custom = $custom.Trim()
            if (-not (Test-SafePosixPath $custom)) {
                Write-Err "Format path tidak valid. Hindari spasi/karakter khusus atau '..'."
                continue
            }
            $candidate = $custom
        }
    }
}

if ($WslAvailable) {
    $SdkPath = Resolve-WslFolderCheck -Label "Milk-V Duo SDK" -DefaultPath "~/milkv-duo-sdk" -SummaryKey "milkv-duo-sdk"
    $HostToolsPath = Resolve-WslFolderCheck -Label "Milk-V Host Tools" -DefaultPath "~/milkv-host-tools" -SummaryKey "milkv-host-tools"
    $TpuEnvPath = Resolve-WslFolderCheck -Label "TPU MLIR Environment (tpu_env)" -DefaultPath "~/tpu_env" -SummaryKey "tpu_env"

    # Optional check for model_tool and TDL SDK inside the workspace folders
    $qTpu = if ($TpuEnvPath.StartsWith("~/")) { '"$HOME/"' + (ConvertTo-BashSingleQuote $TpuEnvPath.Substring(2)) } else { ConvertTo-BashSingleQuote $TpuEnvPath }
    $qTools = if ($HostToolsPath.StartsWith("~/")) { '"$HOME/"' + (ConvertTo-BashSingleQuote $HostToolsPath.Substring(2)) } else { ConvertTo-BashSingleQuote $HostToolsPath }
    $qSdk = if ($SdkPath.StartsWith("~/")) { '"$HOME/"' + (ConvertTo-BashSingleQuote $SdkPath.Substring(2)) } else { ConvertTo-BashSingleQuote $SdkPath }

    $mtCheck = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "MT=`$(command -v model_tool 2>/dev/null || find $qTpu $qTools -maxdepth 4 -type f \( -name model_tool -o -name model_tool.py \) 2>/dev/null | head -n 1 || true); echo `"__EV__`$MT`"" -PassThru
    $mtFound = Get-EvMarker $mtCheck.Output
    if ($mtFound) {
        Write-Ok "model_tool terdeteksi: $mtFound"
        Add-Summary "model_tool" "OK" $mtFound
    } else {
        Write-Warn "model_tool belum terdeteksi (opsional; bisa aktifkan venv tpu_env atau parsing *_tpu.mlir)."
        Add-Summary "model_tool" "SKIP" "Tidak terdeteksi"
    }

    $tdlCheck = Invoke-WslCmd -TargetDistro $SelectedDistro -Command "TDL=`$(find $qSdk $qTools -maxdepth 3 -type d \( -iname 'tdl_sdk' -o -iname '*tdl-sdk*' -o -iname '*tdl_sdk*' -o -iname 'cvi_tdl*' \) 2>/dev/null | head -n 1 || true); echo `"__EV__`$TDL`"" -PassThru
    $tdlFound = Get-EvMarker $tdlCheck.Output
    if ($tdlFound) {
        Write-Ok "TDL SDK terdeteksi: $tdlFound"
        Add-Summary "TDL SDK" "OK" $tdlFound
    } else {
        Write-Info "TDL SDK belum terdeteksi di bawah $SdkPath / $HostToolsPath (opsional)."
    }
} else {
    Write-Info "WSL2 tidak tersedia - pengecekan folder SDK dilewati."
}

# ==============================================================================
# STEP 4: Check Milk-V Duo S target board via native Windows OpenSSH
# ==============================================================================
Write-Step "4/6" "Memeriksa koneksi target board Milk-V Duo S (via Windows SSH)..."

$BoardHost = "192.168.42.1"
$BoardUser = "root"
$BoardPort = "22"

if ($SkipBoardCheck) {
    Write-Info "Pengecekan board dilewati (-SkipBoardCheck)."
    Add-Summary "Target Board SSH" "SKIP" "Dilewati"
} elseif (-not $winSsh) {
    Write-Warn "Windows ssh.exe tidak tersedia - pengecekan board dilewati."
    Add-Summary "Target Board SSH" "SKIP" "ssh.exe tidak ditemukan"
} else {
    $doBoard = Read-YesNo "Periksa koneksi SSH ke target board Milk-V Duo S dari Windows sekarang?" $true
    if (-not $doBoard) {
        Write-Info "Pengecekan board dilewati. Anda bisa menambah & tes board kapan saja dari UI."
        Add-Summary "Target Board SSH" "SKIP" "Dilewati oleh user"
    } else {
        $inHost = Read-CPrompt "  IP / Host Milk-V Duo S (default: $BoardHost)"
        if (-not [string]::IsNullOrWhiteSpace($inHost)) { $BoardHost = $inHost.Trim() }

        $inUser = Read-CPrompt "  SSH User (default: $BoardUser)"
        if (-not [string]::IsNullOrWhiteSpace($inUser)) { $BoardUser = $inUser.Trim() }

        $inPort = Read-CPrompt "  SSH Port (default: $BoardPort)"
        if (-not [string]::IsNullOrWhiteSpace($inPort) -and $inPort -match '^\d+$') { $BoardPort = $inPort.Trim() }

        if ($BoardHost -notmatch '^[a-zA-Z0-9._:-]+$' -or $BoardUser -notmatch '^[a-zA-Z0-9._-]+$') {
            Write-Warn "Format host/user SSH tidak valid - melewati uji koneksi."
            Add-Summary "Target Board SSH" "SKIP" "Input tidak valid"
        } else {
            $winSshDir = Join-Path $env:USERPROFILE ".ssh"
            $edPub = Join-Path $winSshDir "id_ed25519.pub"
            $rsaPub = Join-Path $winSshDir "id_rsa.pub"
            $foundPub = if (Test-Path $edPub) { $edPub } elseif (Test-Path $rsaPub) { $rsaPub } else { "" }

            if (-not $foundPub) {
                Write-Warn "SSH key belum ditemukan di Windows ($edPub)."
                if (Read-YesNo "Buat SSH key ED25519 baru di Windows ($winSshDir\id_ed25519)?" $false) {
                    if (-not (Test-Path $winSshDir)) {
                        New-Item -ItemType Directory -Path $winSshDir -Force | Out-Null
                    }
                    $keyFile = Join-Path $winSshDir "id_ed25519"
                    & ssh-keygen.exe -t ed25519 -f $keyFile -C "edge-vision-windows"
                    if (Test-Path $edPub) { $foundPub = $edPub }
                }
            } else {
                Write-Ok "SSH key Windows tersedia: $foundPub"
            }

            Write-Info "Menguji passwordless SSH dari Windows ke ${BoardUser}@${BoardHost}:${BoardPort}..."
            $prevEapSsh = $ErrorActionPreference
            $ErrorActionPreference = "Continue"
            $sshOutRaw = & ssh.exe -o BatchMode=yes -o ConnectTimeout=4 -o StrictHostKeyChecking=accept-new -p $BoardPort -- "${BoardUser}@${BoardHost}" "uname -sr" 2>&1
            $sshExit = $LASTEXITCODE
            $ErrorActionPreference = $prevEapSsh
            $sshOut = ($sshOutRaw | Out-String).Trim()

            if ($sshExit -eq 0 -and $sshOut) {
                Write-Ok "Terhubung langsung dari Windows ke Milk-V Duo S: $sshOut"
                Add-Summary "Target Board SSH" "OK" "${BoardUser}@${BoardHost}:${BoardPort} ($sshOut)"
            } else {
                Write-Warn "Belum bisa konek passwordless SSH dari Windows ke ${BoardUser}@${BoardHost}:${BoardPort}."
                if ($foundPub) {
                    Write-Info "Salin public key Windows ke board dengan perintah PowerShell ini:"
                    Write-CLine "    type `"$foundPub`" | ssh -p $BoardPort ${BoardUser}@${BoardHost} `"mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`"" DarkYellow
                }
                Add-Summary "Target Board SSH" "WARN" "Belum terhubung (bisa setup nanti)"
            }
        }
    }
}

# ==============================================================================
# STEP 5: Configure .env, npm install & build NATIVELY on Windows
# ==============================================================================
Write-Step "5/6" "Menginstal dependency aplikasi & build produksi di Windows..."

Push-Location $ScriptDir
try {
    $envPath = Join-Path $ScriptDir ".env"
    $writeEnv = $true
    if (Test-Path $envPath) {
        $writeEnv = Read-YesNo "File .env sudah ada di Windows. Timpa konfigurasi default dengan hasil deteksi?" $false
    }

    if ($writeEnv) {
        $envLines = @(
            "# Generated by install.ps1 (Windows native app + WSL2 backend bridge)",
            "DATABASE_PATH=./data/edge-vision.db",
            "MILKV_SSH_HOST=$BoardHost",
            "MILKV_SSH_USER=$BoardUser",
            "MILKV_SSH_PORT=$BoardPort",
            "WSL_DISTRO=$SelectedDistro",
            "WSL_SDK_PATH=$SdkPath",
            "WSL_HOST_TOOLS_PATH=$HostToolsPath",
            "WSL_TPU_ENV_PATH=$TpuEnvPath"
        )
        Set-Content -Path $envPath -Value ($envLines -join "`r`n") -Encoding ASCII
        Write-Ok "File .env tersimpan di $envPath"
    } else {
        Write-Info "File .env lama dipertahankan."
    }

    Write-Info "Menjalankan npm install di Windows ($ScriptDir)..."
    & npm install
    if ($LASTEXITCODE -ne 0) {
        Write-Err "npm install gagal di Windows (exit code $LASTEXITCODE)."
        Add-Summary "npm install (Win)" "ERR" "Exit code $LASTEXITCODE"
        exit 1
    }
    Write-Ok "npm install selesai (native Windows)."
    Add-Summary "npm install (Win)" "OK" "Selesai"

    Write-Info "Menjalankan pemeriksaan TypeScript (npm run lint)..."
    & npm run lint
    if ($LASTEXITCODE -eq 0) {
        Write-Ok "TypeScript check lulus tanpa error."
    } else {
        Write-Warn "npm run lint melaporkan error (exit code $LASTEXITCODE)."
    }

    Write-Info "Membangun frontend produksi (npm run build)..."
    & npm run build
    if ($LASTEXITCODE -ne 0) {
        Write-Err "npm run build gagal (exit code $LASTEXITCODE)."
        Add-Summary "Build App (Win)" "ERR" "Exit code $LASTEXITCODE"
        exit 1
    }
    Write-Ok "Build produksi selesai (dist/)."
    Add-Summary "Build App (Win)" "OK" "dist/ siap"
} finally {
    Pop-Location
}

# Create native Windows 1-click launcher
$startBatPath = Join-Path $ScriptDir "start-edge-vision.bat"
$batContent = @"
@echo off
title Edge Vision - Performance Profiler (Windows + WSL2 Bridge)
cd /d "%~dp0"
set NODE_ENV=production
echo Menjalankan Edge Vision Performance Profiler di Windows...
echo Backend akan otomatis memanggil WSL2 ($SelectedDistro) untuk SDK/TPU/TDL, dan Windows SSH untuk Milk-V Duo S.
echo Buka browser di: http://localhost:3000
echo Tekan Ctrl+C untuk berhenti.
echo.
start "" "http://localhost:3000"
call npm start
pause
"@
Set-Content -Path $startBatPath -Value $batContent -Encoding ASCII
Write-Ok "Launcher Windows dibuat: start-edge-vision.bat"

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
    Write-CLine ("  [{0,-4}] {1,-24} {2}" -f $row.Status, $row.Item, $row.Detail) $color
}

Write-CLine ""
Write-CLine "  Instalasi selesai! App berjalan NATIVE di Windows: http://localhost:3000" Green
Write-CLine "  Backend memakai Windows OpenSSH untuk board, dan spawn WSL2 ($SelectedDistro) untuk SDK/model_tool." Gray
Write-CLine "  Untuk menjalankan ulang kapan saja, cukup double-click: start-edge-vision.bat" Gray
Write-CLine ""

if (-not $NoStart) {
    if (Read-YesNo "Jalankan Edge Vision Performance Profiler di Windows sekarang?" $true) {
        Start-Process "http://localhost:3000"
        Push-Location $ScriptDir
        try {
            $env:NODE_ENV = "production"
            & npm start
        } finally {
            Pop-Location
        }
    }
}
