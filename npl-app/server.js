// NPL 분석기 로컬 서버: 검색 페이지 → (법원 선택) → 분석 페이지
// 대표님 PC에서만 열리도록 127.0.0.1에만 붙습니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { SpeedAuction } = require('./lib/speedauction');
const { parseRegistry } = require('./lib/registry');
const { analyze } = require('./lib/analyze');
const { getTrades } = require('./lib/molit');
const { render } = require('./lib/report');

const PORT = Number(process.env.PORT || 7777);

// .env 읽기 (SPEEDAUCTION_ID, SPEEDAUCTION_PW)
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
// 휴대폰 접속: .env 에 ACCESS_PIN 이 있으면 같은 네트워크(와이파이·Tailscale)의 다른 기기도 접속 가능, PIN 입력 필수
const PIN = (process.env.ACCESS_PIN || '').trim();
const HOST = PIN ? '0.0.0.0' : '127.0.0.1';
const crypto = require('crypto');
const os = require('os');
// 쿠키 값: 이 PC에만 저장된 무작위 비밀값 + PIN 으로 만든 값 (PIN을 바꾸면 다시 입력)
const secretFile = path.join(__dirname, '.session-secret');
if (PIN && !fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'));
const TOKEN = PIN ? crypto.createHash('sha256').update(fs.readFileSync(secretFile, 'utf8') + ':' + PIN).digest('hex') : '';
const fails = new Map(); // ip → {n, until}
const isLocal = ip => /^(::1|127\.|::ffff:127\.)/.test(ip || '');
// 터널(cloudflared)을 거쳐 온 접속은 PC 안에서 온 것처럼 보이므로, 전달 헤더가 있으면 외부 접속으로 봄
const fromOutside = req => !isLocal(req.socket.remoteAddress) || !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['cf-ray']);
const hasToken = req => (req.headers.cookie || '').split(/;\s*/).includes('npl=' + TOKEN);

let sa = null;
const client = () => (sa ||= new SpeedAuction({ id: process.env.SPEEDAUCTION_ID, pw: process.env.SPEEDAUCTION_PW }));
// 스피드옥션 요청은 한 번에 하나씩
let queue = Promise.resolve();
const serial = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
const withRetry = async fn => {
  try { return await fn(); }
  catch (e) { if (sa) await sa.close().catch(() => {}); sa = null; return await fn(); }
};

const cache = new Map(); // key → html (서버가 켜져 있는 동안만)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COURT_RE = /^[A-Z]\d{2}$/;

async function runSearch(year, no) {
  return serial(() => withRetry(async () => (await client().search(year, no)).filter(x => x.year === year && x.no === no)));
}

async function runReport(court, year, no, obj) {
  const key = [court, year, no, obj].join('|');
  if (cache.has(key)) return cache.get(key);
  const html = await serial(() => withRetry(async () => {
    const c = client();
    const list = await c.search(year, no);
    const listing = list.find(x => x.court === court && x.obj === obj && x.year === year && x.no === no);
    const detail = await c.detail(court, year, no, obj);
    const pdfs = await c.registryPdfs(detail.docs);
    const comps = await c.comparables(detail.compLinks).catch(() => []);
    const tradeHistory = await getTrades(c, detail).catch(() => null);
    const registries = [];
    for (const p of pdfs) registries.push({ label: p.label, parsed: await parseRegistry(p.buf) });
    return render(analyze({ detail, registries, listing, comps, tradeHistory }), { back: "/" });
  }));
  cache.set(key, html);
  return html;
}

const PAGE_CSS = `:root{color-scheme:light dark;--bg:light-dark(#fff,#101418);--ink:light-dark(#101418,#e8ecef);--mute:light-dark(#5a6470,#9aa5b1);--line:light-dark(#e3e7eb,#262d35);--acc:light-dark(#101418,#ffd84a);--acc-ink:light-dark(#fff,#101418);--red:light-dark(#d0021b,#ff5a5f)}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif}
main{max-width:600px;margin:0 auto;padding:12vh 16px 56px}h1{font-size:34px;line-height:1.1;margin:0 0 8px}p{color:var(--mute)}
form,.list{border:1px solid var(--line);border-radius:14px;padding:20px;display:grid;gap:14px}
.case{display:flex;gap:8px;align-items:stretch}.case select,.case input{font:inherit;font-size:17px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:12px;min-height:48px}
.case select{width:7.5em}.case b{display:flex;align-items:center;font-size:17px}.case input{flex:1;width:0}
button,.btn{font:inherit;font-weight:700;min-height:48px;border:0;border-radius:10px;background:var(--acc);color:var(--acc-ink);cursor:pointer;text-decoration:none;display:flex;align-items:center;justify-content:center}
:focus-visible{outline:2px solid var(--red);outline-offset:2px}.err{color:var(--red);min-height:1.4em;margin:0}
.list a{display:block;padding:14px;border:1px solid var(--line);border-radius:10px;color:var(--ink);text-decoration:none}.list a:hover{border-color:var(--ink)}.list small{display:block;color:var(--mute)}
.ttl{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.ttl h1{margin:0 0 8px}.pbtn{display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:13px;font-weight:700;line-height:1;padding:7px 12px;min-height:32px;border:0;border-radius:999px;background:#38bdf8;color:#05324a;text-decoration:none;cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.12);white-space:nowrap;width:auto}.pbtn:hover{background:#7dd3fc}.pbtn:focus-visible{outline:2px solid #0284c7;outline-offset:2px}.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}.qr{background:#fff;border-radius:14px;padding:12px;max-width:320px;margin:8px auto}.qr svg{display:block;width:100%;height:auto}.url{text-align:center;word-break:break-all}
.spin{width:36px;height:36px;border:4px solid var(--line);border-top-color:var(--ink);border-radius:50%;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(1turn)}}.xm-lights{position:fixed;top:0;left:0;right:0;height:34px;display:flex;justify-content:space-between;padding:0 10px;pointer-events:none;z-index:5;background:radial-gradient(120% 60% at 50% -30%,transparent 62%,#2e4a3a 63%,#2e4a3a 66%,transparent 67%) 0 0/90px 34px repeat-x}.xm-lights i{width:10px;height:15px;margin-top:14px;border-radius:50% 50% 45% 45%;background:var(--c);box-shadow:0 0 10px 2px var(--c);animation:xm-tw 1.6s ease-in-out var(--d) infinite alternate}.xm-lights i:nth-child(even){margin-top:20px}@keyframes xm-tw{from{opacity:1}to{opacity:.35;box-shadow:none}}.xm-snow{position:fixed;inset:-40px 0 0;pointer-events:none;z-index:0;background-image:radial-gradient(5px 5px at 20px 30px,#fff 50%,transparent 51%),radial-gradient(4px 4px at 90px 120px,#fff 50%,transparent 51%),radial-gradient(6px 6px at 160px 60px,#fff 50%,transparent 51%),radial-gradient(4px 4px at 230px 170px,#fff 50%,transparent 51%),radial-gradient(7px 7px at 300px 90px,#fff 50%,transparent 51%);background-size:320px 220px;filter:drop-shadow(0 0 2px rgba(90,130,180,.95)) drop-shadow(0 0 1px rgba(90,130,180,.95));opacity:1;animation:xm-fall 14s linear infinite}.xm-s2{background-size:420px 300px;opacity:.6;animation-duration:22s;transform:scale(1.3)}@keyframes xm-fall{from{background-position:0 0}to{background-position:60px 660px}}main{position:relative;z-index:1}.xm-tree{flex:none;margin-right:6px;vertical-align:-6px}.xm-bg{position:fixed;inset:0;z-index:-1;background:linear-gradient(180deg,#dfece6 0%,#f3ede4 100%)}.xm-card{position:relative;border-top:6px solid transparent!important;border-image:repeating-linear-gradient(45deg,#d32f2f 0 12px,#fff 12px 24px,#2e7d32 24px 36px,#fff 36px 48px) 6 0 0 0;border-radius:0 0 14px 14px!important;background:light-dark(#fff,#1a211e)!important;box-shadow:0 8px 24px rgba(46,74,58,.12)}.xm-eyebrow{font-size:13px;font-weight:700;letter-spacing:.06em;color:#2e7d32;margin:0 0 6px}.xm-msg{font-weight:800;color:#c62828;letter-spacing:.04em}.sbtn.xm{background:linear-gradient(135deg,#d32f2f,#8e1b1b);box-shadow:0 6px 16px rgba(198,40,40,.32),inset 0 0 0 2px rgba(255,215,0,.45)}.sbtn.xm:hover{box-shadow:0 10px 22px rgba(198,40,40,.4),inset 0 0 0 2px rgba(255,215,0,.7)}@media(prefers-color-scheme:dark){.xm-bg{background:linear-gradient(180deg,#0f1d17,#16120f)}}@media(prefers-reduced-motion:reduce){.xm-snow,.xm-lights i{animation:none}}.sbtn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:52px;border:0;border-radius:999px;background:linear-gradient(135deg,#2563eb,#1f4e9c);color:#fff;font-size:17px;font-weight:800;letter-spacing:.04em;box-shadow:0 6px 16px rgba(37,99,235,.28);cursor:pointer;transition:transform .15s,box-shadow .15s,filter .15s}.sbtn:hover{transform:translateY(-1px);box-shadow:0 10px 22px rgba(37,99,235,.36);filter:brightness(1.06)}.sbtn:active{transform:translateY(0);box-shadow:0 3px 8px rgba(37,99,235,.3)}.sbtn:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}@media(prefers-reduced-motion:reduce){.sbtn{transition:none}}@media(prefers-reduced-motion:reduce){.spin{animation:none}}`;

const shell = (title, body) => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body><main>${body}</main></body></html>`;

function searchPage(err = '', year = '', no = '', local = false) {
  const y0 = new Date().getFullYear();
  const years = Array.from({ length: y0 - 1999 }, (_, i) => y0 - i).map(y => `<option${String(y) === year ? ' selected' : ''}>${y}</option>`).join('');
  return shell('NPL 분석기 · 사건 검색', `
<div class="xm-bg" aria-hidden="true"></div><div class="xm-lights" aria-hidden="true"><i style="--c:#e53935;--d:0.00s"></i><i style="--c:#fbc02d;--d:0.35s"></i><i style="--c:#43a047;--d:0.70s"></i><i style="--c:#1e88e5;--d:1.05s"></i><i style="--c:#e53935;--d:0.00s"></i><i style="--c:#fbc02d;--d:0.35s"></i><i style="--c:#43a047;--d:0.70s"></i><i style="--c:#1e88e5;--d:1.05s"></i><i style="--c:#e53935;--d:0.00s"></i><i style="--c:#fbc02d;--d:0.35s"></i><i style="--c:#43a047;--d:0.70s"></i><i style="--c:#1e88e5;--d:1.05s"></i><i style="--c:#e53935;--d:0.00s"></i><i style="--c:#fbc02d;--d:0.35s"></i><i style="--c:#43a047;--d:0.70s"></i><i style="--c:#1e88e5;--d:1.05s"></i><i style="--c:#e53935;--d:0.00s"></i><i style="--c:#fbc02d;--d:0.35s"></i><i style="--c:#43a047;--d:0.70s"></i><i style="--c:#1e88e5;--d:1.05s"></i><i style="--c:#e53935;--d:0.00s"></i><i style="--c:#fbc02d;--d:0.35s"></i></div><div class="xm-snow" aria-hidden="true"></div><div class="xm-snow xm-s2" aria-hidden="true"></div><p class="xm-eyebrow">NPL Auto Analytics · <span class="xm-msg">Merry Christmas</span></p>
${local ? `<div class="ttl"><h1><svg class="xm-tree" viewBox="0 0 40 48" width="34" height="40" aria-hidden="true"><path d="M20 2l2.2 4.6 5 .6-3.7 3.4 1 5L20 13.2 15.5 15.6l1-5-3.7-3.4 5-.6z" fill="#fbc02d"/><path d="M20 12 8 26h6L5 37h30l-9-11h6z" fill="#2e7d32"/><rect x="17" y="37" width="6" height="8" rx="1" fill="#6d4c41"/><circle cx="15" cy="25" r="1.8" fill="#e53935"/><circle cx="25" cy="30" r="1.8" fill="#fbc02d"/><circle cx="18" cy="33" r="1.8" fill="#1e88e5"/><circle cx="23" cy="21" r="1.6" fill="#e53935"/></svg>NPL(경매) 자동 분석기</h1><a class="pbtn" href="/phone" title="휴대폰에서 쓸 외부 주소와 QR 코드 보기"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>휴대폰 연결</a></div>` : '<h1><svg class="xm-tree" viewBox="0 0 40 48" width="34" height="40" aria-hidden="true"><path d="M20 2l2.2 4.6 5 .6-3.7 3.4 1 5L20 13.2 15.5 15.6l1-5-3.7-3.4 5-.6z" fill="#fbc02d"/><path d="M20 12 8 26h6L5 37h30l-9-11h6z" fill="#2e7d32"/><rect x="17" y="37" width="6" height="8" rx="1" fill="#6d4c41"/><circle cx="15" cy="25" r="1.8" fill="#e53935"/><circle cx="25" cy="30" r="1.8" fill="#fbc02d"/><circle cx="18" cy="33" r="1.8" fill="#1e88e5"/><circle cx="23" cy="21" r="1.6" fill="#e53935"/></svg>NPL(경매) 자동 분석기</h1>'}<p>사건 연도를 고르고 사건번호를 입력한 뒤 검색을 누르세요.</p>
<form action="/analyze" method="get" autocomplete="off" class="xm-card">
  <div class="case"><select name="year" aria-label="사건 연도">${years}</select><b>타경</b><input name="no" value="${esc(no)}" autocomplete="off" inputmode="numeric" pattern="[0-9]*" maxlength="7" placeholder="예: 12345" aria-label="사건번호" required autofocus></div>
  <p class="err" role="alert">${esc(err)}</p>
  <button type="submit" class="sbtn xm"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4.2-4.2"/></svg>검색</button>
</form>`);
}

// 휴대폰 연결: 외부 주소와 QR 코드 (PC에서만 열림)
async function qrSvg(text) {
  try { return await require('qrcode').toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }); }
  catch (e) { return ''; }
}
// Tailscale(100.x.x.x) 주소가 있으면 그것을 우선 사용 (고정 주소, 어디서든 접속)
const tailscaleUrl = () => {
  const ip = Object.values(os.networkInterfaces()).flat().find(n => n && n.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(n.address));
  return ip ? `http://${ip.address}:${PORT}` : '';
};
async function phonePage() {
  const ts = PIN ? tailscaleUrl() : '';
  const target = ts || publicUrl;
  if (!target) return shell('휴대폰 연결', `<h1>휴대폰 연결</h1>
<p>아직 밖에서 접속할 주소가 없습니다.</p>
<p>${PIN ? '가장 쉬운 방법: 이 PC와 휴대폰에 Tailscale(무료)을 설치하고 같은 계정으로 로그인한 뒤 이 화면을 새로고침하세요. 고정 주소와 QR 코드가 나옵니다.' : '.env 에 ACCESS_PIN(6자리 이상)을 넣고 분석기를 다시 켜세요.'}</p>
<p><a class="btn" href="https://tailscale.com/download" target="_blank" rel="noopener">Tailscale 받기</a></p>
<p><a class="btn ghost" href="/phone">새로고침</a></p><p><a href="/">검색으로 돌아가기</a></p>`);
  const svg = await qrSvg(target);
  return shell('휴대폰 연결', `<h1>휴대폰 연결</h1>
<p>휴대폰 카메라로 QR 코드를 찍어 들어가세요. 처음 한 번 PIN을 물어봅니다.${ts ? ' 휴대폰에서 Tailscale 앱이 켜져 있어야 합니다.' : ''}</p>
<div class="qr">${svg || '<p class="err">QR 코드를 만들지 못했습니다. 아래 주소를 직접 입력하세요.</p>'}</div>
<p class="url"><b>${esc(target)}</b></p>
<p><button type="button" onclick="navigator.clipboard.writeText('${esc(target)}').then(()=>this.textContent='복사했습니다')">주소 복사</button></p>
<p>${ts ? 'Tailscale 주소는 바뀌지 않으니 휴대폰 홈 화면에 추가해 두면 편합니다.' : '분석기를 다시 켜면 주소와 QR 코드가 바뀝니다.'}</p><p><a href="/">검색으로 돌아가기</a></p>`);
}

function choosePage(year, no, hits) {
  return shell(`${year}타경${no} 법원 선택`, `
<h1>${esc(year)}타경${esc(no)}</h1><p>같은 사건번호가 ${hits.length}곳에 있습니다. 분석할 물건을 고르세요.</p>
<div class="list">${hits.map(h => {
    const court = (h.row.match(/^선택\s+(\S+\s*\d+계)/) || [])[1] || h.court;
    return `<a href="/analyze?year=${esc(year)}&no=${esc(no)}&court=${esc(h.court)}&obj=${esc(h.obj)}"><b>${esc(court)}${h.obj !== '1' ? ' · 물건 ' + esc(h.obj) : ''}</b><small>${esc(h.address)}</small></a>`;
  }).join('')}</div>
<p><a href="/">다시 검색</a></p>`);
}

function loadingPage(params) {
  return shell('분석 중', `
<div class="spin" aria-hidden="true"></div><h1>분석 중입니다</h1>
<p id="msg">스피드옥션에서 사건정보와 등기부를 받아 정리하고 있습니다. 보통 30초에서 1분 걸립니다.</p>
<script>
{ const t0 = Date.now(), msg = document.getElementById('msg');
  const tick = setInterval(() => { msg.textContent = '스피드옥션에서 사건정보와 등기부를 받아 정리하고 있습니다. ' + Math.round((Date.now() - t0) / 1000) + '초 지남'; }, 1000);
  fetch('/report?${params}').then(async r => {
    const html = await r.text(); clearInterval(tick);
    document.open(); document.write(html); document.close();
  }).catch(e => { clearInterval(tick); msg.textContent = '분석에 실패했습니다: ' + e.message; });
}
</script>`);
}

const pinPage = (err = '', next = '/') => shell('NPL 분석기 · PIN', `
<h1>PIN 입력</h1><p>PC의 NPL 분석기에 접속하려면 .env 에 정한 접속 PIN을 입력하세요. 한 번 맞히면 이 기기에서는 30일 동안 다시 묻지 않습니다.</p>
<form action="/login" method="post"><input type="hidden" name="next" value="${esc(next)}">
  <div class="case"><input name="pin" type="password" inputmode="numeric" autocomplete="current-password" aria-label="접속 PIN" required autofocus></div>
  <p class="err" role="alert">${esc(err)}</p><button type="submit">들어가기</button></form>`);

const errorPage = (m) => shell('오류', `<h1>분석하지 못했습니다</h1><p class="err">${esc(m)}</p><p><a href="/">다시 검색</a></p>`);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const q = url.searchParams;
  const send = (code, html) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(html); };
  try {
    // 다른 기기(휴대폰)에서 들어오면 PIN 확인
    const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
    // 외부 주소·QR 은 이 PC에서만 (홈페이지 검색 화면이 이 PC의 분석기에 물어볼 때 포함)
    if (url.pathname === '/tunnel-log') {
      if (fromOutside(req)) return send(403, errorPage('이 화면은 분석기가 켜진 PC에서만 열 수 있습니다.'));
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(`외부 주소: ${publicUrl || '(없음)'}\n\n` + tunnelLog.join('\n'));
    }
    if (url.pathname === '/phone' || url.pathname === '/public-url') {
      if (fromOutside(req)) return send(403, errorPage('이 화면은 분석기가 켜진 PC에서만 열 수 있습니다.'));
      if (url.pathname === '/phone') return send(200, await phonePage());
      const origin = req.headers.origin || '';
      const cors = /^https:\/\/xpotray-kor\.github\.io$/.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Private-Network': 'true', 'Vary': 'Origin' } : {};
      if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors });
      return res.end(JSON.stringify({ url: publicUrl, qr: publicUrl ? await qrSvg(publicUrl) : '' }));
    }
    if (fromOutside(req) && url.pathname !== '/health') {
      if (!PIN) return send(403, errorPage('외부 접속은 .env 에 ACCESS_PIN 을 넣어야 열립니다.'));
      if (url.pathname === '/login' && req.method === 'POST') {
        const f = fails.get(ip) || { n: 0, until: 0 };
        if (f.until > Date.now()) return send(429, pinPage('입력 실패가 많아 10분 동안 잠겼습니다.'));
        let body = ''; for await (const c of req) { body += c; if (body.length > 1000) break; }
        const pin = new URLSearchParams(body).get('pin') || '';
        const next = new URLSearchParams(body).get('next') || '/';
        if (pin && crypto.timingSafeEqual(Buffer.from(crypto.createHash('sha256').update(pin).digest('hex')), Buffer.from(crypto.createHash('sha256').update(PIN).digest('hex')))) {
          fails.delete(ip);
          res.writeHead(303, { 'Set-Cookie': `npl=${TOKEN}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax`, Location: next.startsWith('/') ? next : '/' });
          return res.end();
        }
        f.n++; if (f.n >= 10) { f.n = 0; f.until = Date.now() + 600000; } fails.set(ip, f);
        return send(401, pinPage('PIN이 맞지 않습니다.', next));
      }
      if (!hasToken(req)) return send(401, pinPage('', url.pathname + url.search));
    }
    if (url.pathname === '/' || url.pathname === '/index.html') return send(200, searchPage('', '', '', !fromOutside(req)));
    if (url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' }); return res.end('ok'); }
    const year = (q.get('year') || '').trim();
    const no = String(Number((q.get('no') || '').replace(/\D/g, '')) || '');
    const court = (q.get('court') || '').trim();
    const obj = (q.get('obj') || '1').replace(/\D/g, '') || '1';
    if (url.pathname === '/analyze' || url.pathname === '/report') {
      if (!/^\d{4}$/.test(year) || !no) return send(400, searchPage('사건번호를 숫자로 입력해 주세요.', year, q.get('no') || ''));
      if (court && !COURT_RE.test(court)) return send(400, errorPage('법원 코드가 올바르지 않습니다.'));
      // 검색 페이지에서 바로 넘어오면 먼저 '분석 중' 화면을 띄우고, 실제 작업은 /report 에서
      if (url.pathname === '/analyze') return send(200, loadingPage(url.searchParams.toString()));
      if (court) return send(200, await runReport(court, year, no, obj));
      const hits = await runSearch(year, no);
      if (!hits.length) return send(404, searchPage(`${year}타경${no} 사건을 찾지 못했습니다.`, year, no));
      if (new Set(hits.map(h => h.court)).size > 1 || hits.length > 1 && !q.get('obj')) return send(200, choosePage(year, no, hits));
      return send(200, await runReport(hits[0].court, year, no, hits[0].obj));
    }
    send(404, errorPage('없는 페이지입니다.'));
  } catch (e) {
    console.error(e);
    send(500, errorPage(e.message));
  }
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.log(`이미 다른 창에서 분석기가 실행 중입니다 (포트 ${PORT}). 기존 검은 창을 쓰거나 닫고 다시 실행하세요.`);
  else console.log('분석기를 시작하지 못했습니다: ' + e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`NPL 분석기 실행 중: http://localhost:${PORT}`);
  if (PIN) {
    const ips = Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address);
    console.log('휴대폰에서 접속할 주소 (PIN 필요):');
    for (const a of ips) console.log(`  http://${a}:${PORT}` + (a.startsWith('100.') ? '   ← Tailscale (밖에서도 접속)' : '   ← 같은 와이파이'));
  } else console.log('휴대폰에서 쓰려면 .env 에 ACCESS_PIN=숫자 를 넣고 다시 실행하세요.');
  if (PIN && /^(on|1|yes)$/i.test(process.env.PUBLIC_URL || '')) startTunnel();
  if (!process.env.SPEEDAUCTION_ID || !process.env.SPEEDAUCTION_PW) console.log('주의: .env 파일에 SPEEDAUCTION_ID / SPEEDAUCTION_PW 를 넣어 주세요.');
});
// 외부 주소: Cloudflare 무료 임시 터널 (계정 필요 없음). 실행할 때마다 주소가 바뀜
let tunnel = null;
let publicUrl = '';
let tunnelLog = [];
// 주소가 실제로 인터넷 DNS에 올라왔는지 확인 (휴대폰에서 '사이트에 연결할 수 없음' 방지). 최대 90초
async function waitDns(url, proc) {
  const dns = require('dns').promises;
  const r = new dns.Resolver(); r.setServers(['1.1.1.1', '8.8.8.8']);
  const host = new URL(url).hostname;
  for (let i = 0; i < 18; i++) {
    if (proc.exitCode !== null) return false;
    try { if ((await r.resolve4(host)).length) return true; }
    catch (e) {
      // 공용 DNS(1.1.1.1)에 못 묻는 환경이면 PC 기본 DNS로 확인
      if (!/ENOTFOUND|ENODATA/.test(e.code || '')) { try { await dns.lookup(host); return true; } catch (e2) { /* 아직 없음 */ } }
    }
    await new Promise(res => setTimeout(res, 5000));
  }
  return false;
}
// 순서: 1) http2(일반 TCP) 2) quic. 주소를 받은 뒤 실제 연결("Registered tunnel connection")이 될 때만 주소를 알림
function startTunnel(attempt = 1) {
  const exe = ['cloudflared.exe', 'cloudflared'].map(f => path.join(__dirname, f)).find(f => fs.existsSync(f)) || 'cloudflared';
  const { spawn } = require('child_process');
  const protocol = attempt % 2 === 1 ? 'http2' : 'quic';
  tunnel = spawn(exe, ['tunnel', '--no-autoupdate', '--protocol', protocol, '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true, cwd: __dirname });
  const me = tunnel;
  let url = '', ready = false, checking = false;
  const log = [];
  tunnelLog = log;
  const announce = () => {
    ready = true; publicUrl = url; tunnelLog = log;
    console.log('\n========================================');
    console.log(' 밖에서(LTE) 접속할 외부 주소 (PIN 필요):');
    console.log(' ' + url);
    console.log(' 분석기 검색 화면의 [휴대폰 연결] 버튼에서 QR 코드로도 볼 수 있습니다.');
    console.log('========================================\n');
    fs.writeFileSync(path.join(__dirname, '외부주소.txt'), url + '\r\n');
  };
  const scan = buf => {
    const t = String(buf);
    log.push(...t.split(/\r?\n/).filter(Boolean)); if (log.length > 60) log.splice(0, log.length - 60);
    const m = t.match(/https:\/\/(?!api\.)[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/);
    if (m && !url) url = m[0];
    if (url && !ready && !checking && /Registered tunnel connection/i.test(t)) { checking = true; waitDns(url, me).then(ok => { if (me !== tunnel) return; if (ok) announce(); else { log.push('DNS 등록 안 됨: ' + url); console.log('외부 주소가 인터넷에 등록되지 않았습니다. 새 주소로 다시 만듭니다.'); me.kill(); } }); }
  };
  me.stdout.on('data', scan); me.stderr.on('data', scan);
  // 40초 안에 실제 연결이 안 되면 다른 방식으로 다시
  const guard = setTimeout(() => {
    if (ready || me !== tunnel) return;
    fs.writeFileSync(path.join(__dirname, 'tunnel-log.txt'), log.join('\r\n'));
    console.log(`외부 주소 연결이 되지 않습니다 (${protocol} 방식). 마지막 메시지:`);
    for (const l of log.slice(-5)) console.log('  ' + l.replace(/^\S+Z\s+/, ''));
    me.kill();
  }, Number(process.env.TUNNEL_WAIT_MS || 150000));
  me.on('error', e => console.log('외부 주소를 만들지 못했습니다 (cloudflared.exe 실행 실패): ' + e.message));
  me.on('exit', code => {
    clearTimeout(guard);
    if (me !== tunnel) return;
    if (ready) {
      publicUrl = '';
      console.log('외부 주소 터널이 끊겼습니다. 10초 뒤 새 주소로 다시 연결합니다.');
      return setTimeout(() => startTunnel(1), 10000);
    }
    fs.writeFileSync(path.join(__dirname, 'tunnel-log.txt'), log.join('\r\n'));
    if (attempt < 4) { console.log(`외부 주소 다시 시도 (${attempt + 1}번째)...`); return setTimeout(() => startTunnel(attempt + 1), 3000); }
    console.log('외부 주소를 만들지 못했습니다. 분석기 폴더의 tunnel-log.txt 를 로비에게 보내 주세요. 같은 와이파이 주소는 계속 쓸 수 있습니다.');
  });
}
process.on('exit', () => { if (tunnel) tunnel.kill(); });

process.on('SIGINT', async () => { if (sa) await sa.close().catch(() => {}); process.exit(0); });
