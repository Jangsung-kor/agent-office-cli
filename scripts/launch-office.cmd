@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0.."

rem 사용법:
rem   기본 실행(바로가기 더블클릭): scripts\launch-office.cmd
rem     -> 3110~3119 중 가장 먼저 비어 있는 포트로 독립 창 자동 실행 (최대 10개)
rem   직접 지정 실행:               scripts\launch-office.cmd <포트> <프로필명> [작업경로]

set "TARGET_PORT=%~1"
set "TARGET_PROFILE=%~2"
set "TARGET_WORKSPACE=%~3"
set "AUTO_MODE=0"

if not exist "dist\index.html" (
  echo [Agent Office] dist\index.html이 없어 프로덕션 빌드를 먼저 실행합니다...
  call npm.cmd run build
)

if "%TARGET_PORT%"=="" (
  set "AUTO_MODE=1"
  for /L %%P in (3110,1,3119) do (
    if "!TARGET_PORT!"=="" (
      netstat -ano | findstr ":%%P " | findstr "LISTENING" >nul 2>&1
      if errorlevel 1 (
        set "TARGET_PORT=%%P"
      )
    )
  )
)

if "%TARGET_PORT%"=="" goto :max_ports

if "%AUTO_MODE%"=="1" (
  if not "%TARGET_PORT%"=="3110" set "TARGET_PROFILE=win-%TARGET_PORT%"
)

netstat -ano | findstr ":%TARGET_PORT% " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 goto :start_server

echo [Agent Office] 이미 실행 중인 브리지 서버 %TARGET_PORT%에 연결합니다...
goto :open_browser

:start_server
set "WIN_TITLE=Agent Office Bridge %TARGET_PORT%"
if not "%TARGET_PROFILE%"=="" set "WIN_TITLE=Agent Office [%TARGET_PROFILE% :%TARGET_PORT%]"

echo [Agent Office] 브리지 서버 %TARGET_PORT%을 시작합니다...
set "OFFICE_PORT=%TARGET_PORT%"
set "OFFICE_PROFILE=%TARGET_PROFILE%"
set "OFFICE_WORKSPACE=%TARGET_WORKSPACE%"
start "%WIN_TITLE%" /min cmd /k "node server\bridge.js"
timeout /t 2 /nobreak >nul

:open_browser
start "" "http://127.0.0.1:%TARGET_PORT%"
exit /b 0

:max_ports
echo [Agent Office] 동시 실행 가능한 최대 포트 3110~3119 [10개]가 모두 사용 중입니다.
echo 사용하지 않는 브리지 창을 닫은 뒤 다시 시도해 주세요.
pause
exit /b 1
