<#
  ติดตั้ง/อัปเดต SMLLineCRM บนเซิร์ฟเวอร์ (task 048) — รันใน PowerShell แบบ Administrator จากโฟลเดอร์ชุดไฟล์ที่แตก zip แล้ว:
    powershell -ExecutionPolicy Bypass -File .\ops\install.ps1
  ครั้งแรก: สร้าง C:\crm, ตั้งสิทธิ์โฟลเดอร์ให้ crmsvc, ลงทะเบียน Task Scheduler (ถามรหัสผ่าน crmsvc ในหน้าต่างของ Windows)
  ครั้งต่อไป: หยุดระบบ → สลับไปชุดใหม่ (เก็บชุดเดิมไว้ 3 ชุด) → เปิดระบบ
  ไม่ต้องรีสตาร์ตเครื่อง · ไม่แตะไฟล์ค่าลับใน C:\crm\config
#>
param([string]$ServiceUser = 'crmsvc')
$ErrorActionPreference = 'Stop'
$crm = 'C:\crm'
$task = 'SMLLineCRM'
$pkg = Split-Path -Parent $PSScriptRoot           # โฟลเดอร์ชุดไฟล์ (มี backend, admin, worker, ops, tools)
$name = Split-Path -Leaf $pkg

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'ต้องเปิด PowerShell แบบ Run as administrator'
}
if (-not (Test-Path 'C:\Program Files\nodejs\node.exe')) { throw 'ยังไม่ได้ติดตั้ง Node.js (C:\Program Files\nodejs\node.exe)' }
foreach ($d in 'backend\dist\app.js', 'admin\server.js', 'worker\dist\worker\run-layer1.js', 'tools\node_modules\pm2\bin\pm2-runtime') {
  if (-not (Test-Path (Join-Path $pkg $d))) { throw "ชุดไฟล์ไม่ครบ: ไม่พบ $d" }
}
if (-not (Get-LocalUser -Name $ServiceUser -ErrorAction SilentlyContinue)) {
  throw "ยังไม่มีบัญชี $ServiceUser — สร้างก่อน: New-LocalUser $ServiceUser -Password (Read-Host -AsSecureString) -PasswordNeverExpires (ไม่ต้องใส่กลุ่ม Administrators)"
}

# 1) folders: C:\crm\{app,config,backups,logs,pm2}
foreach ($d in 'app', 'config', 'backups', 'logs', 'pm2') { New-Item -ItemType Directory -Force (Join-Path $crm $d) | Out-Null }
# only Administrators, SYSTEM and the service account; config readable by the service account only (+admins)
icacls $crm /inheritance:r /grant:r 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F' "${ServiceUser}:(OI)(CI)RX" | Out-Null
foreach ($d in 'backups', 'logs', 'pm2') { icacls (Join-Path $crm $d) /grant "${ServiceUser}:(OI)(CI)M" | Out-Null }
$missing = @('backend.env', 'admin.env', 'worker.env') | Where-Object { -not (Test-Path (Join-Path $crm "config\$_")) }

# 2) stop the running system (if any)
$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($t) {
  Stop-ScheduledTask -TaskName $task
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*C:\crm\app\*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}

# 3) copy this package to C:\crm\app\<name>, point "current" at it, keep the 3 newest
$dest = Join-Path $crm "app\$name"
if ((Resolve-Path $pkg).Path -ne $dest) {
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  Copy-Item -Recurse $pkg $dest
}
# Next.js writes its cache under admin\.next
icacls (Join-Path $dest 'admin\.next') /grant "${ServiceUser}:(OI)(CI)M" | Out-Null
$current = Join-Path $crm 'app\current'
if (Test-Path $current) { cmd /c rmdir "$current" | Out-Null }
cmd /c mklink /J "$current" "$dest" | Out-Null
Get-ChildItem (Join-Path $crm 'app') -Directory | Where-Object { $_.Name -like 'crm-*' } | Sort-Object Name -Descending |
  Select-Object -Skip 3 | ForEach-Object { Remove-Item -Recurse -Force $_.FullName }

# 4) Task Scheduler: at startup, as the service account, no one needs to be logged on
if (-not $t) {
  $cred = Get-Credential -UserName "$env:COMPUTERNAME\$ServiceUser" -Message "รหัสผ่านของบัญชี $ServiceUser (ใช้ให้ระบบเปิดเองตอนเครื่องเปิด)"
  $a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c "C:\crm\app\current\ops\start.cmd"'
  $tr = New-ScheduledTaskTrigger -AtStartup
  $tr.Delay = 'PT30S'
  $s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName $task -Action $a -Trigger $tr -Settings $s -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited | Out-Null
}

if ($missing) {
  Write-Host "ติดตั้งไฟล์แล้ว แต่ยังไม่เปิดระบบ — ยังไม่มีไฟล์ค่าลับ: $($missing -join ', ') ใน C:\crm\config" -ForegroundColor Yellow
  Write-Host 'ใส่ไฟล์ให้ครบ (ดู README.md ขั้นที่ 4) แล้วรันสคริปต์นี้อีกครั้ง'
  exit 1
}
Start-ScheduledTask -TaskName $task
Write-Host "เปิดระบบแล้ว ($name) — ตรวจสถานะ: powershell -ExecutionPolicy Bypass -File C:\crm\app\current\ops\status.ps1" -ForegroundColor Green
