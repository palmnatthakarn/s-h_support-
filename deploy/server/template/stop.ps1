# หยุดระบบบนเซิร์ฟเวอร์ (task 048) — รันแบบ Administrator · เปิดอีกครั้ง: Start-ScheduledTask -TaskName SMLLineCRM
Stop-ScheduledTask -TaskName 'SMLLineCRM' -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*C:\crm\app\*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
'หยุดแล้ว'
