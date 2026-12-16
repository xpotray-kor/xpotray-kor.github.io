@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js가 없습니다. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요. & pause & exit /b 1)
if not exist node_modules (
  echo 처음 실행: 필요한 프로그램을 설치합니다. 몇 분 걸립니다.
  call npm install || (pause & exit /b 1)
  call npx playwright install chromium || (pause & exit /b 1)
)
if not exist .env (
  copy .env.example .env >nul
  echo .env 파일에 스피드옥션 아이디와 비밀번호를 적고 저장한 뒤 메모장을 닫아 주세요.
  notepad .env
)
findstr /i /r "^PUBLIC_URL=on" .env >nul 2>nul && if not exist cloudflared.exe (
  echo 외부 주소용 Cloudflare 터널 프로그램을 받습니다. 처음 한 번만 받습니다.
  curl -L -o cloudflared.exe https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe || echo 받지 못했습니다. 외부 주소 없이 실행합니다.
)
start "" http://localhost:7777
node server.js
pause
