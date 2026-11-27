@echo off
rem Camara IP SIMULADA para probar "Agregar camara" sin una camara real.
rem Usa parking_test.mp4 de esta carpeta, o el video que arrastre sobre este archivo.
cd /d "%~dp0"
set "VIDEO=%~1"
if "%VIDEO%"=="" set "VIDEO=%~dp0parking_test.mp4"
if not exist "%VIDEO%" (
  echo No hay video de prueba. Arrastre un archivo .mp4 sobre este .bat
  pause
  exit /b 1
)
"%~dp0venv\Scripts\python.exe" camara_simulada.py --video "%VIDEO%"
pause
