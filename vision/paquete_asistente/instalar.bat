@echo off
setlocal EnableExtensions
title Instalar asistente de camaras - Estacionamiento Inteligente
cd /d "%~dp0"
set "DEST=%LOCALAPPDATA%\EstacionamientoInteligente\asistente"
set "ORIGINS=https://proyecto-de-grado-71616.web.app,https://proyecto-de-grado-71616.firebaseapp.com"

echo.
echo  === Asistente de camaras: instalacion ===
echo  Se instala solo para su usuario de Windows, en:
echo    %DEST%
echo  Escucha solo en esta PC (127.0.0.1) y solo atiende a la web del sistema.
echo.

if not exist "%~dp0agent.py" (
  echo  Falta agent.py junto a este archivo.
  echo  Descomprima TODO el .zip ^(clic derecho - Extraer todo^) y ejecute instalar.bat desde esa carpeta.
  pause
  exit /b 1
)

rem ---------- 1. Python 3.10 o superior
set "PYEXE="
set "PYARG="
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul && set "PYEXE=py" && set "PYARG=-3"
if not defined PYEXE python -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul && set "PYEXE=python"
if not defined PYEXE if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PYEXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if defined PYEXE goto havepython

echo  No se encontro Python 3.10 o superior en esta PC.
where winget >nul 2>nul || goto manualpython
choice /c SN /m " Instalar Python 3.12 ahora (instalador oficial, solo para su usuario)"
if errorlevel 2 goto manualpython
winget install -e --id Python.Python.3.12 --scope user --accept-source-agreements --accept-package-agreements
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PYEXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if defined PYEXE goto havepython

:manualpython
echo.
echo  Instale Python desde https://www.python.org/downloads/windows/
echo  marcando la casilla "Add python.exe to PATH", y vuelva a ejecutar instalar.bat.
start "" "https://www.python.org/downloads/windows/"
pause
exit /b 1

:havepython
echo  [1/4] Python encontrado.

rem ---------- 2. Copiar archivos (cierra antes un asistente que ya este abierto)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'pythonw.exe' -and $_.CommandLine -like '*agent.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul
if not exist "%DEST%" mkdir "%DEST%"
for %%F in (agent.py secret_store.py camara_simulada.py iniciar-camara-simulada.bat desinstalar.bat LEEME.txt) do copy /y "%~dp0%%F" "%DEST%\" >nul
if exist "%~dp0parking_test.mp4" copy /y "%~dp0parking_test.mp4" "%DEST%\" >nul
echo  [2/4] Archivos copiados.

rem ---------- 3. Entorno de Python con OpenCV (abre el video de las camaras)
if not exist "%DEST%\venv\Scripts\pythonw.exe" "%PYEXE%" %PYARG% -m venv "%DEST%\venv"
if not exist "%DEST%\venv\Scripts\pythonw.exe" (
  echo  No se pudo crear el entorno de Python en %DEST%\venv
  pause
  exit /b 1
)
echo  [3/4] Instalando OpenCV. Puede tardar unos minutos la primera vez...
"%DEST%\venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q "opencv-python-headless>=4.10"
if errorlevel 1 (
  echo  No se pudo instalar OpenCV. Revise la conexion a internet y vuelva a ejecutar instalar.bat.
  pause
  exit /b 1
)

rem ---------- 4. Que la web pueda abrirlo cuando se usa (sin dejarlo siempre encendido)
rem Registra el enlace estacionamiento-asistente:// para este usuario (sin permisos de administrador).
rem El asistente se cierra solo tras 15 min sin uso, asi no ocupa memoria cuando no se usan las camaras.
set "PYW=%DEST%\venv\Scripts\pythonw.exe"
set "CMD=\"%PYW%\" \"%DEST%\agent.py\" --allowed-origins \"%ORIGINS%\" --idle-exit 15"
reg add "HKCU\Software\Classes\estacionamiento-asistente" /ve /d "URL:Asistente de camaras" /f >nul
reg add "HKCU\Software\Classes\estacionamiento-asistente" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\estacionamiento-asistente\shell\open\command" /ve /d "%CMD%" /f >nul
if errorlevel 1 (
  echo  No se pudo registrar el arranque desde la web.
  pause
  exit /b 1
)
rem Quita el inicio automatico de versiones anteriores: ya no hace falta
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Asistente de camaras.lnk'; if (Test-Path $lnk) { Remove-Item $lnk }" >nul 2>nul
start "" /D "%DEST%" "%PYW%" "%DEST%\agent.py" --allowed-origins "%ORIGINS%" --idle-exit 15
echo  [4/4] Listo para abrirse desde la web.

rem Comprobacion: el asistente debe responder
timeout /t 4 /nobreak >nul
curl -s -H "Origin: https://proyecto-de-grado-71616.web.app" http://127.0.0.1:8765/health | findstr /c:"\"ok\": true" >nul
if errorlevel 1 (
  echo.
  echo  El asistente se instalo, pero todavia no responde. Espere unos segundos y recargue la web.
  echo  Si sigue sin funcionar, reinicie la PC.
) else (
  echo.
  echo  LISTO: el asistente esta funcionando.
  echo  No queda encendido siempre: se cierra solo tras 15 minutos sin uso, y la web lo vuelve a
  echo  abrir con el boton "Abrir asistente" cuando lo necesite.
)
echo.
echo  Para probar sin camara real: %DEST%\iniciar-camara-simulada.bat
echo  Para desinstalar:           %DEST%\desinstalar.bat
echo.
pause
