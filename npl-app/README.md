# NPL 분석기 (PC용)

경매사건번호를 넣으면 스피드옥션에서 사건정보와 등기사항증명서를 받아 권리분석 페이지를 만듭니다.
개인 근저당권자의 이름, 생년월일, 주소와 주요사항(경매 권리상 문제는 빨간 글씨, NPL 관점 쟁점은 빨간 굵은 글씨)을 보여줍니다.

## 처음 한 번
1. https://nodejs.org 에서 Node.js LTS를 설치합니다.
2. 이 `npl-app` 폴더를 PC에 받습니다.
3. `start.bat`을 더블클릭합니다. 필요한 프로그램을 설치하고, 메모장이 열리면 스피드옥션 아이디와 비밀번호를 적고 저장합니다.

## 쓸 때
- `start.bat`을 실행해 두면 브라우저에 검색 화면(http://localhost:7777)이 열립니다.
- 홈페이지 https://xpotray-kor.github.io/npl/ 에서 검색해도 이 분석기로 넘어옵니다.
- 같은 사건번호가 여러 법원에 있으면 법원을 고르는 화면이 먼저 나옵니다. 분석은 보통 30초에서 1분 걸립니다.

## 개인정보
분석기는 이 PC 안(127.0.0.1)에서만 열리고, 계정 정보는 `.env`에만 저장됩니다. 결과에 개인정보가 있으니 공개 장소에 올리지 마세요.

명령줄로 한 건만 파일로 뽑으려면: `node run.js 2025 11300 I03 --out report.html`

## 휴대폰에서 쓰기

1. `.env` 에 `ACCESS_PIN=` 뒤에 6자리 이상 숫자를 적고 start.bat 을 다시 실행합니다. 처음 한 번 Windows 방화벽 창이 뜨면 "개인 네트워크"만 허용합니다.
2. 검은 창에 "휴대폰에서 접속할 주소"가 나옵니다 (예: `http://192.168.0.10:7777`).
3. 휴대폰 브라우저로 그 주소를 열고 PIN을 입력하면 검색 화면이 나옵니다. 30일 동안 다시 묻지 않습니다.
   - 홈페이지(xpotray-kor.github.io/npl/)에서 검색하려면 아래 "분석기 주소"에 같은 주소를 저장하세요.
4. 같은 와이파이에서만 됩니다. 밖에서도 쓰려면 PC와 휴대폰에 [Tailscale](https://tailscale.com/download)을 설치하고 같은 계정으로 로그인하세요. 검은 창에 `100.`으로 시작하는 주소가 함께 나오고, 그 주소로 어디서든 접속됩니다.

## 밖에서(LTE) 휴대폰으로 쓰기 — 외부 주소

1. `.env` 에 `ACCESS_PIN=` (6자리 이상)과 `PUBLIC_URL=on` 을 넣고 start.bat 을 다시 실행합니다.
2. 처음 한 번 Cloudflare 터널 프로그램(cloudflared.exe, 공식 배포본)을 자동으로 받습니다.
3. 검은 창에 `https://○○○.trycloudflare.com` 외부 주소가 나오고, 같은 주소가 `외부주소.txt` 에도 저장됩니다.
4. 휴대폰에서 그 주소를 열고 PIN을 넣으면 됩니다. 분석기를 다시 켤 때마다 주소가 바뀝니다.
   (고정 주소가 필요하면 Cloudflare 계정과 도메인으로 이름 있는 터널을 만들거나 Tailscale을 쓰세요.)

## Vercel(인터넷 주소)로 쓰기 — PC를 켜 두지 않아도 됨

1. Vercel에서 **Add New → Project → Import Git Repository**로 `xpotray-kor.github.io` 저장소를 고릅니다.
2. **Root Directory**: `npl-app` (Edit 눌러 선택). **Framework Preset**: `Other`. Build/Output 설정은 비워 둡니다 (`vercel.json`에 들어 있음).
3. **Environment Variables**에 넣을 값
   - `SPEEDAUCTION_ID`, `SPEEDAUCTION_PW`: 스피드옥션 계정
   - `ACCESS_PIN`: 6자리 이상 숫자 (인터넷에 공개되는 주소라 꼭 필요)
   - `SESSION_SECRET` (선택): 아무 긴 문자열. 바꾸면 모든 기기에서 PIN을 다시 묻습니다.
4. **Deploy**를 누르면 `https://○○○.vercel.app` 주소가 생깁니다. 홈페이지(xpotray-kor.github.io/npl/)의 "분석기 주소"에 이 주소를 저장하면 거기서 검색해도 됩니다.

- 분석 한 건은 서울 리전(icn1)에서 보통 40초에서 1분 걸립니다. 함수 최대 실행 시간은 300초로 잡혀 있습니다.
- Vercel에서는 서버리스용 크롬(@sparticuz/chromium)을 쓰고, 결과는 저장하지 않습니다 (같은 사건을 다시 열면 다시 분석).
- 휴대폰 연결(QR)·외부 주소 화면은 PC 실행에서만 나옵니다.
- PC에서 start.bat 으로 쓰는 방법은 그대로 동작합니다.
