@echo off
title Desinstalar asistente de camaras
reg delete "HKCU\Software\Classes\estacionamiento-asistente" /f >nul 2>nul && echo  Arranque desde la web quitado.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Asistente de camaras.lnk';" ^
  "if (Test-Path $lnk) { Remove-Item $lnk; Write-Host ' Inicio automatico quitado.' };" ^
  "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'pythonw.exe' -and $_.CommandLine -like '*agent.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ' Asistente cerrado.' }"
echo.
echo  Para terminar, borre la carpeta "asistente" que se abre a continuacion.
echo  El archivo camaras.local.json de esa misma carpeta superior guarda las contrasenas de las camaras
echo  ^(cifradas^): borrelo tambien si ya no las necesita.
start "" explorer "%LOCALAPPDATA%\EstacionamientoInteligente"
pause
