@echo off
rem Quita el arranque del asistente desde la web (y el inicio automatico antiguo) y lo cierra.
reg delete "HKCU\Software\Classes\estacionamiento-asistente" /f >nul 2>nul && echo Arranque desde la web quitado.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Asistente de camaras.lnk';" ^
  "if (Test-Path $lnk) { Remove-Item $lnk; Write-Host 'Inicio automatico quitado.' };" ^
  "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'pythonw.exe' -and $_.CommandLine -like '*agent.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host 'Asistente cerrado.' }"
pause
