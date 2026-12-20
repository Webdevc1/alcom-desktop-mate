@echo off
title Alcom
cd /d "%~dp0"
where npm >nul 2>nul || set "PATH=%PATH%;%ProgramFiles%\nodejs"
where npm >nul 2>nul || (
  echo Node.js isn't installed. Get the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

if not exist "node_modules\three\build\three.module.js" call npm install
if not exist "node_modules\@pixiv\three-vrm\lib\three-vrm.module.js" call npm install
if not exist "node_modules\electron\dist\electron.exe" (
  echo Downloading Electron, about 100 MB, only once...
  call node node_modules\electron\install.js
)

set "EXE=node_modules\electron\dist\electron.exe"
if not exist "%EXE%" if exist "..\abyssal-system\game\node_modules\electron\dist\electron.exe" set "EXE=..\abyssal-system\game\node_modules\electron\dist\electron.exe"
if not exist "%EXE%" (
  echo Couldn't get Electron. Send Claude a screenshot of this window.
  pause
  exit /b 1
)
start "" "%EXE%" .
