@echo off
chcp 65001 >nul
cd /d "%~dp0.."

if not exist "dist\index.html" (
  echo [Agent Office] dist\index.html이 없어 프로덕션 빌드를 먼저 실행합니다...
  call npm.cmd run build
)

netstat -ano | findstr ":3110 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 goto :start_server

echo [Agent Office] 이미 실행 중인 브리지 서버 3110에 연결합니다...
goto :open_browser

:start_server
echo [Agent Office] 브리지 서버 3110을 시작합니다...
start "Agent Office Bridge" /min cmd /k "node server\bridge.js"
timeout /t 2 /nobreak >nul

:open_browser
start "" "http://127.0.0.1:3110"
