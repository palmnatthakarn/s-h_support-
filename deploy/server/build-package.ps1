<#
  สร้างชุดไฟล์สำหรับเซิร์ฟเวอร์ (task 048) — รันบนคอมออฟฟิศ (ที่มีโค้ดและ build ได้):
    powershell -ExecutionPolicy Bypass -File deploy\server\build-package.ps1
  ได้ D:\crm-packages\crm-<วันเวลา>\ และ .zip — ไม่มีไฟล์ค่าลับ (.env) อยู่ในชุด
  build ของ admin บนเครื่องนี้ถูกสร้างใหม่ด้วย จึง restart pm2 "admin" ของเครื่องนี้ให้ตอนท้าย
#>
param([string]$Out = 'D:\crm-packages', [switch]$NoZip)
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$name = 'crm-' + (Get-Date -Format 'yyyyMMdd-HHmm')
$pkg = Join-Path $Out $name
New-Item -ItemType Directory -Force $pkg | Out-Null
function Run($dir, $cmd) { Push-Location $dir; try { cmd /c $cmd; if ($LASTEXITCODE) { throw "$cmd failed in $dir" } } finally { Pop-Location } }

# 1) build
Run "$repo\line-kpi-system" 'npm run build'
Run "$repo\line-kpi-mcp" 'npm run build'
Run "$repo\line-kpi-admin" 'npm run build'

# 2) backend + worker: compiled code + production node_modules only
foreach ($p in @(@{ src = 'line-kpi-system'; dst = 'backend' }, @{ src = 'line-kpi-mcp'; dst = 'worker' })) {
  $d = Join-Path $pkg $p.dst
  New-Item -ItemType Directory -Force $d | Out-Null
  Copy-Item -Recurse "$repo\$($p.src)\dist" $d
  Copy-Item "$repo\$($p.src)\package.json", "$repo\$($p.src)\package-lock.json" $d
  Run $d 'npm ci --omit=dev --ignore-scripts --no-audit --no-fund'
}

# 3) admin: Next standalone server + static files
$a = Join-Path $pkg 'admin'
Copy-Item -Recurse "$repo\line-kpi-admin\.next\standalone" $a
Copy-Item -Recurse "$repo\line-kpi-admin\.next\static" (Join-Path $a '.next\static')
if (Test-Path "$repo\line-kpi-admin\public") { Copy-Item -Recurse "$repo\line-kpi-admin\public" (Join-Path $a 'public') }
Get-ChildItem $a -Force -Filter '.env*' | Remove-Item -Force   # never ship env files

# 4) ops scripts + pm2
$ops = Join-Path $pkg 'ops'
New-Item -ItemType Directory -Force $ops | Out-Null
Copy-Item "$PSScriptRoot\template\*" $ops
Copy-Item "$repo\deploy\office\backup.cjs", "$repo\deploy\office\restore.cjs" $ops
Copy-Item "$PSScriptRoot\README.md" $pkg
$pm2ver = (Get-Content "$repo\deploy\office\node_modules\pm2\package.json" -Raw | ConvertFrom-Json).version  # the exact version running on the office PC
New-Item -ItemType Directory -Force (Join-Path $pkg 'tools') | Out-Null
Run (Join-Path $pkg 'tools') "npm install --no-save --no-audit --no-fund pm2@$pm2ver"

# 5) no secrets in the package
$leak = Get-ChildItem $pkg -Recurse -Force -File | Where-Object { $_.Name -match '^\.env' -and $_.FullName -notmatch '\\node_modules\\' }
if ($leak) { throw "พบไฟล์ .env ในชุดไฟล์: $($leak.FullName -join ', ')" }
@{ name = $name; builtAt = (Get-Date).ToString('o'); node = (node -v); commit = (git -C $repo rev-parse --short HEAD) } |
  ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $pkg 'package-info.json')

if (-not $NoZip) { Compress-Archive -Path $pkg -DestinationPath "$pkg.zip" -Force }
$size = [math]::Round(((Get-ChildItem $pkg -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "ชุดไฟล์: $pkg ($size MB)$(if (-not $NoZip) { " + $pkg.zip" })" -ForegroundColor Green

# this PC's admin runs from the .next that was just rebuilt
if (Test-Path "$repo\deploy\office\node_modules\pm2") { Run "$repo\deploy\office" 'npx pm2 restart admin' }
