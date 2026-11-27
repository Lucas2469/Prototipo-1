@echo off
rem Abre el asistente de cámaras (búsqueda automática y RTSP). Déjalo abierto mientras uses el sistema.
cd /d "%~dp0"
rem Permite que la web publicada (Firebase Hosting) hable con este asistente.
set AGENT_ALLOWED_ORIGINS=https://proyecto-de-grado-71616.web.app,https://proyecto-de-grado-71616.firebaseapp.com
if exist venv\Scripts\python.exe (
  venv\Scripts\python.exe agent.py
) else (
  python agent.py
)
pause
