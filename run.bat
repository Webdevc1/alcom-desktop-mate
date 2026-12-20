@echo off
cd /d "%~dp0"
where npm >nul 2>nul || set "PATH=%PATH%;%ProgramFiles%\nodejs"
where npm >nul 2>nul || (
  echo Node.js isn't installed. Get the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo First run: installing Alcom. This takes about a minute, only once.
  call npm install
  if errorlevel 1 (
    echo Install failed. Send Claude the text above.
    pause
    exit /b 1
  )
)
start "" "node_modules\electron\dist\electron.exe" .
