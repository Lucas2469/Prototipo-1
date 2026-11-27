@echo off
rem Cámara IP SIMULADA con parking_test.mp4, para probar «Agregar cámara» sin una cámara real.
rem Déjala abierta junto con iniciar-asistente.bat. Ctrl+C para cerrarla.
cd /d "%~dp0"
if exist venv\Scripts\python.exe (
  venv\Scripts\python.exe camara_simulada.py %*
) else (
  python camara_simulada.py %*
)
pause
