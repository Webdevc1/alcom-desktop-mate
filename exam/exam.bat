@echo off
title Alcom's exam
cd /d "%~dp0.."
rem Says 338 orders to him on a pretend PC, with your real Ollama model. Nothing on your laptop is touched.
where node >nul 2>nul || set "PATH=%PATH%;%ProgramFiles%\nodejs"
node exam\risk-exam.js
node exam\orders-exam.js --model
node exam\orders-exam.js exam\orders-fresh.txt --model
node exam\orders-exam.js exam\orders-projects.txt --model
node exam\orders-exam.js exam\orders-projects-fresh.txt --model
node exam\orders-exam.js exam\orders-powers.txt --model
node exam\powers-test.js
node exam\orders-exam.js --glitch
pause
