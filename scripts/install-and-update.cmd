@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0.."
set "ROOT_DIR=%CD%"
set "REPO_URL=https://github.com/Jangsung-kor/agent-office-cli.git"
set "ZIP_URL=https://github.com/Jangsung-kor/agent-office-cli/archive/refs/heads/main.zip"

set "NO_PAUSE=0"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"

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
if not exist ".git" (
  echo [1/4] Git 저장소를 연결하고 최신 버전을 동기화합니다...
  git init
  if errorlevel 1 goto :git_fail
  git remote add origin "%REPO_URL%"
) else (
  echo [1/4] 원격 저장소에서 최신 패치를 확인합니다...
  git remote get-url origin >nul 2>&1
  if errorlevel 1 (
    git remote add origin "%REPO_URL%"
  ) else (
    git remote set-url origin "%REPO_URL%"
  )
)

for /f "delims=" %%H in ('git rev-parse --verify HEAD 2^>nul') do set "PREV_HEAD=%%H"

git fetch origin main
if errorlevel 1 goto :git_fail

if "%PREV_HEAD%"=="" (
  echo [1/4] 배포본 파일을 Git main 브랜치로 강제 동기화합니다...
  git checkout -f -B main origin/main
  if errorlevel 1 goto :git_fail
  set "NEED_BUILD=1"
  set "NEED_INSTALL=1"
  goto :check_install
)

git pull --ff-only origin main
if errorlevel 1 goto :git_fail

for /f "delims=" %%H in ('git rev-parse --verify HEAD 2^>nul') do set "NEXT_HEAD=%%H"
if "%NEXT_HEAD%"=="" goto :git_fail

if not "%PREV_HEAD%"=="%NEXT_HEAD%" (
  echo [1/4] 새 버전이 반영되었습니다. ^(%PREV_HEAD:~0,7% -^> %NEXT_HEAD:~0,7%^)
  set "NEED_BUILD=1"
  set "NEED_INSTALL=1"
) else (
  echo [1/4] 이미 최신 커밋^(%NEXT_HEAD:~0,7%^)입니다.
)
goto :check_install

:sync_with_zip
echo [1/4] Git 미설치 환경: GitHub 최신 패치를 확인합니다...
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\setup-helper.ps1" -Action sync-zip -RootDir "%ROOT_DIR%" -ZipUrl "%ZIP_URL%"
if errorlevel 1 goto :git_fail
set "NEED_BUILD=1"
set "NEED_INSTALL=1"
goto :check_install

:check_install
if not exist "node_modules" set "NEED_INSTALL=1"
if not exist "node_modules\playwright-core" set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="0" goto :skip_install
echo [2/4] 필수 패키지를 설치합니다...
where yarn.cmd >nul 2>&1
if not errorlevel 1 (
  call yarn.cmd install
) else (
  call npm.cmd install --no-package-lock
)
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
if "%NO_PAUSE%"=="0" pause
exit /b 0

:no_node
echo [오류] Node.js가 설치되어 있지 않습니다.
echo        https://nodejs.org 에서 Node.js v16 이상을 먼저 설치한 뒤 다시 실행해 주세요.
if "%NO_PAUSE%"=="0" pause
exit /b 1

:git_fail
echo [오류] 원격 저장소 동기화에 실패했습니다. 인터넷 연결 및 Git 상태를 확인한 뒤 다시 실행해 주세요.
if "%NO_PAUSE%"=="0" pause
exit /b 1

:install_fail
echo [오류] 패키지 설치 중 문제가 발생했습니다.
if "%NO_PAUSE%"=="0" pause
exit /b 1

:build_fail
echo [오류] 프론트엔드 빌드 중 문제가 발생했습니다.
if "%NO_PAUSE%"=="0" pause
exit /b 1
