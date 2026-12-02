@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0.."
set "ROOT_DIR=%CD%"
set "REPO_URL=https://github.com/Jangsung-kor/agent-office-cli.git"
set "ZIP_URL=https://github.com/Jangsung-kor/agent-office-cli/archive/refs/heads/main.zip"

echo [Agent Office] 설치 및 업데이트 점검을 시작합니다...

where node >nul 2>&1
if errorlevel 1 goto :no_node

set "PREV_HEAD="
set "NEXT_HEAD="
set "NEED_BUILD=0"
set "NEED_INSTALL=0"
set "HAS_GIT=0"

where git >nul 2>&1
if not errorlevel 1 set "HAS_GIT=1"

if "%HAS_GIT%"=="1" goto :sync_with_git
goto :sync_with_zip

:sync_with_git
if exist ".git" goto :git_pull_existing
echo [1/4] Git 저장소를 연결하고 최신 버전을 동기화합니다...
git init
git remote add origin "%REPO_URL%"
git fetch origin main
if errorlevel 1 (
  echo [경고] 원격 저장소 연결에 실패했습니다. 기존 파일 기준으로 진행합니다.
  goto :check_install
)
git checkout -B main origin/main
set "NEED_BUILD=1"
set "NEED_INSTALL=1"
goto :check_install

:git_pull_existing
for /f "delims=" %%H in ('git rev-parse HEAD 2^>nul') do set "PREV_HEAD=%%H"
echo [1/4] 원격 저장소에서 최신 패치를 확인합니다...
git pull --ff-only
for /f "delims=" %%H in ('git rev-parse HEAD 2^>nul') do set "NEXT_HEAD=%%H"
if not "%PREV_HEAD%"=="%NEXT_HEAD%" (
  set "NEED_BUILD=1"
  set "NEED_INSTALL=1"
)
goto :check_install

:sync_with_zip
echo [1/4] Git 미설치 환경: GitHub 최신 패치를 확인합니다...
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\setup-helper.ps1" -Action sync-zip -RootDir "%ROOT_DIR%" -ZipUrl "%ZIP_URL%"
if errorlevel 1 (
  echo [경고] 온라인 패치 다운로드에 실패했습니다. 기존 파일 기준으로 진행합니다.
  goto :check_install
)
set "NEED_BUILD=1"
set "NEED_INSTALL=1"
goto :check_install

:check_install
if not exist "node_modules" set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="0" goto :skip_install
echo [2/4] 필수 패키지를 설치합니다...
call npm.cmd install
if errorlevel 1 goto :install_fail
goto :check_build

:skip_install
echo [2/4] 패키지 상태가 최신입니다.

:check_build
if not exist "dist\index.html" set "NEED_BUILD=1"
if "%NEED_BUILD%"=="0" goto :skip_build
echo [3/4] 프론트엔드 빌드를 실행합니다...
call npm.cmd run build
if errorlevel 1 goto :build_fail
goto :make_shortcuts

:skip_build
echo [3/4] 프론트엔드 빌드가 최신입니다.

:make_shortcuts
echo [4/4] 바탕화면 바로가기 아이콘을 생성합니다...
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\setup-helper.ps1" -Action shortcuts -RootDir "%ROOT_DIR%"
if errorlevel 1 (
  echo [경고] 바로가기 생성 중 오류가 발생했습니다.
)

echo.
echo [완료] 설치 및 업데이트가 완료되었습니다.
echo        바탕화면의 [Agent Office CLI] 아이콘으로 실행하세요.
echo        이미 브리지 서버가 실행 중이었다면 기존 서버 창을 닫고 다시 실행하세요.
pause
exit /b 0

:no_node
echo [오류] Node.js가 설치되어 있지 않습니다.
echo        https://nodejs.org 에서 Node.js v16 이상을 먼저 설치한 뒤 다시 실행해 주세요.
pause
exit /b 1

:install_fail
echo [오류] 패키지 설치 중 문제가 발생했습니다.
pause
exit /b 1

:build_fail
echo [오류] 프론트엔드 빌드 중 문제가 발생했습니다.
pause
exit /b 1
