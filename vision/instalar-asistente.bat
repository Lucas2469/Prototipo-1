@echo off
rem Deja el asistente de camaras listo para que la WEB lo abra cuando se usa (boton "Abrir asistente").
rem No queda encendido siempre: se cierra solo tras 15 min sin uso. Se ejecuta UNA vez.
rem Para quitarlo: desinstalar-asistente.bat
setlocal
cd /d "%~dp0"
set "ORIGINS=https://proyecto-de-grado-71616.web.app,https://proyecto-de-grado-71616.firebaseapp.com"
set "PYW=%~dp0venv\Scripts\pythonw.exe"
set "AGENT=%~dp0agent.py"
if not exist "%PYW%" (
  echo No se encontro "venv\Scripts\pythonw.exe".
  echo Primero instale el entorno de Python de la carpeta vision ^(ver vision\README.md^).
  pause
  exit /b 1
)
set "CMD=\"%PYW%\" \"%AGENT%\" --allowed-origins \"%ORIGINS%\" --idle-exit 15"
reg add "HKCU\Software\Classes\estacionamiento-asistente" /ve /d "URL:Asistente de camaras" /f >nul
reg add "HKCU\Software\Classes\estacionamiento-asistente" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\estacionamiento-asistente\shell\open\command" /ve /d "%CMD%" /f >nul
if errorlevel 1 (
  echo No se pudo registrar el arranque desde la web.
  pause
  exit /b 1
)
rem Quita el inicio automatico con Windows de la version anterior (ya no hace falta)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Asistente de camaras.lnk'; if (Test-Path $lnk) { Remove-Item $lnk; Write-Host 'Inicio automatico anterior quitado.' }"
start "" "%PYW%" "%AGENT%" --allowed-origins "%ORIGINS%" --idle-exit 15
echo.
echo Listo. El asistente ya esta funcionando, sin ventana.
echo Se cierra solo tras 15 minutos sin uso; la web lo vuelve a abrir con "Abrir asistente".
pause
