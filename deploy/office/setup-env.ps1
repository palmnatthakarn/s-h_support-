# สร้างไฟล์ .env ของ 3 โปรแกรม (ไม่ขึ้น git) — รันครั้งเดียว: powershell -File deploy\office\setup-env.ps1
# - สุ่ม API_KEY / JWT_SECRET ใหม่ ใช้ค่าเดียวกันทุกตัว
# - MONGODB_URI ใส่เองหลังรัน (แก้ line-kpi-system\.env) — ห้ามส่งค่าลับขึ้น git หรือในแชต
# - ไฟล์ที่มีอยู่แล้วไม่เขียนทับ (ลบเองถ้าต้องการสร้างใหม่)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')

function New-Secret([int]$bytes) {
  $b = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
function Write-EnvFile([string]$path, [string]$text) {
  if (Test-Path $path) { Write-Host "exists, skipped: $path"; return }
  # UTF-8 ไม่มี BOM (dotenv อ่านชื่อตัวแรกผิดถ้ามี BOM)
  [IO.File]::WriteAllText($path, $text.Replace("`r`n", "`n"), (New-Object Text.UTF8Encoding $false))
  Write-Host "created: $path"
}

$apiKey = New-Secret 32
$jwt = New-Secret 32
$assistantKey = New-Secret 32

Write-EnvFile (Join-Path $root 'line-kpi-system\.env') @"
PORT=3001
NODE_ENV=production
# ใส่ connection string ของ MongoDB Atlas (M0) — รูปแบบ mongodb+srv://<user>:<password>@<cluster>.mongodb.net/smllinecrm
MONGODB_URI=
API_KEY=$apiKey
JWT_SECRET=$jwt
ASSISTANT_PASSWORD_KEY=$assistantKey
CONVERSATION_GAP_HOURS=4
TZ=Asia/Bangkok
CRON_DAILY_ANALYSIS=0 23 * * *
CRON_MEDIA_CLEANUP=0 3 * * *
EVALUATE_PREVIOUS_DAY=true
LAYER1_WORKER_URL=http://127.0.0.1:3005
"@

# Next.js อ่าน .env.production.local ตอน build และตอนรัน — สร้างก่อน npm run build
Write-EnvFile (Join-Path $root 'line-kpi-admin\.env.production.local') @"
BACKEND_URL=http://127.0.0.1:3001
API_KEY=$apiKey
JWT_SECRET=$jwt
"@

Write-EnvFile (Join-Path $root 'line-kpi-mcp\.env') @"
SMLLINECRM_API_URL=http://127.0.0.1:3001
SMLLINECRM_API_KEY=$apiKey
POLL_INTERVAL_SEC=1800
URGENT_ONLY=true
ENQUEUE_LAYER2=true
MIN_IDLE_MINUTES=2
TRIGGER_PORT=3005
TZ=Asia/Bangkok
"@

Write-Host ''
Write-Host 'Next: open line-kpi-system\.env and fill in MONGODB_URI'
