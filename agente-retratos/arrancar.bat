@echo off
rem Arranca todo lo que hace falta para pintar los retratos: ComfyUI (en su
rem propia ventana, minimizada) y el generador, que espera a que ComfyUI este
rem listo y pinta los retratos de todos los eventos. Doble clic y dejarlo abierto.
title Generador de retratos de Shandalar
curl -s -m 2 http://127.0.0.1:8188/system_stats >nul 2>&1
if errorlevel 1 (
  echo Arrancando ComfyUI...
  start "ComfyUI" /min cmd /c "cd /d C:\ai\ComfyUI && venv\Scripts\python.exe main.py --use-pytorch-cross-attention"
) else (
  echo ComfyUI ya estaba en marcha.
)
:esperar
timeout /t 3 /nobreak >nul
curl -s -m 2 http://127.0.0.1:8188/system_stats >nul 2>&1
if errorlevel 1 goto esperar
echo ComfyUI listo. Arrancando el generador...
C:\ai\ComfyUI\venv\Scripts\python.exe "%~dp0agente.py"
pause
