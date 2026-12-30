@echo off
title Which brain for Alcom?
cd /d "%~dp0"
rem Compares ServeLLM and Llama as Alcom's brain, on a pretend PC. See brain_exam.py.
set "PY="
for %%B in ("%USERPROFILE%\.conda" "%USERPROFILE%\anaconda3" "%USERPROFILE%\miniconda3" "%ProgramData%\anaconda3" "%ProgramData%\miniconda3" "%LOCALAPPDATA%\anaconda3" "%LOCALAPPDATA%\miniconda3") do if not defined PY if exist "%%~B\envs\servellm\python.exe" set "PY=%%~B\envs\servellm\python.exe"
if not defined PY (
  echo Could not find the Python environment called servellm.
  pause
  exit /b 1
)
echo Close Alcom, Melvi and any game first. The first time this downloads 4 GB.
pause
"%PY%" brain_exam.py
pause
