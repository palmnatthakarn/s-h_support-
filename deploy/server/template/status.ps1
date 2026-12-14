# สถานะระบบบนเซิร์ฟเวอร์ (task 048) — รันได้ทุกเมื่อ ไม่เปลี่ยนอะไร
$crm = 'C:\crm'
$t = Get-ScheduledTask -TaskName 'SMLLineCRM' -ErrorAction SilentlyContinue
"Task Scheduler : $(if ($t) { $t.State } else { 'ยังไม่ได้ติดตั้ง' })"
"ชุดที่ใช้อยู่    : $((Get-Item 'C:\crm\app\current' -ErrorAction SilentlyContinue).Target)"
foreach ($u in 'http://127.0.0.1:3001/health', 'http://127.0.0.1:3000/login') {
  try { $r = Invoke-WebRequest -UseBasicParsing -Uri $u -TimeoutSec 5; "$u -> $($r.StatusCode)" } catch { "$u -> ไม่ตอบ ($($_.Exception.Message))" }
}
$b = Join-Path $crm 'backups\last-backup.json'
"สำรองล่าสุด     : $(if (Test-Path $b) { Get-Content $b -Raw } else { 'ยังไม่มี' })"
"node ที่รันอยู่   : $((Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*C:\crm\app\*' }).Count) โปรเซส"
''
'--- log ล่าสุด ---'
Get-ChildItem (Join-Path $crm 'pm2\logs') -Filter *.log -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 4 |
  ForEach-Object { "== $($_.Name)"; Get-Content $_.FullName -Tail 5 }
