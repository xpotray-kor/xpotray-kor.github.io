@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist node_modules\qrcode goto envcheck
if exist node_modules goto update
echo [1/2] 처음 실행: 필요한 프로그램을 설치합니다. 몇 분 걸립니다.
call npm install
if errorlevel 1 goto fail
call npx playwright install chromium
if errorlevel 1 goto fail
goto envcheck

:update
echo 새 기능에 필요한 프로그램을 추가로 설치합니다.
call npm install
if errorlevel 1 goto fail

:envcheck
if exist .env goto tunnel
copy .env.example .env >nul
echo .env 파일에 스피드옥션 아이디와 비밀번호를 적고 저장한 뒤 메모장을 닫아 주세요.
notepad .env

:tunnel
findstr /i /b "PUBLIC_URL=on" .env >nul 2>nul
if errorlevel 1 goto run
if exist cloudflared.exe goto run
echo 외부 주소용 Cloudflare 터널 프로그램을 받습니다. 처음 한 번만 받습니다.
curl -L -o cloudflared.exe https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
if errorlevel 1 echo 받지 못했습니다. 외부 주소 없이 실행합니다.

:run
start "" http://localhost:7777
node server.js
pause
exit /b 0

:nonode
echo Node.js가 없습니다. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요.
pause
exit /b 1

:fail
echo 설치 중 오류가 났습니다. 위 내용을 캡처해 로비에게 보내 주세요.
pause
exit /b 1
