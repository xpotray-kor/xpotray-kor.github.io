// 스피드옥션 마이페이지 > 관심경매물건 > ★쌈박물건★ / ★종료 쌈박물건★ 폴더를 읽어
// 모의입찰 노트 앱 형식의 JSON으로 출력한다.
// 먼저 `node /root/.claude/speedauction/login.js`로 state.json을 만들어 둘 것.
// 사용: node speedauction-sync.js [출력경로]   (기본 /tmp/auction-sync/items.json)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const STATE = '/root/.claude/speedauction/state.json';
const OUT = process.argv[2] || '/tmp/auction-sync/items.json';
const FOLDERS = [ { name: '★쌈박물건★', label: '쌈박물건' }, { name: '★종료 쌈박물건★', label: '종료 쌈박물건' } ];
const USE = { '아파트': '아파트', '오피스텔': '오피스텔', '다세대(빌라)': '빌라·다세대', '다가구(원룸등)': '단독·다가구', '주택': '단독·다가구', '근린상가': '상가', '근린시설': '상가', '숙박시설': '숙박시설', '대지': '토지', '임야': '토지', '전': '토지', '답': '토지' };
const num = s => { const m = String(s || '').replace(/\([^)]*\)/g, '').replace(/[^\d]/g, ''); return m ? Number(m) : null; };

function listUrl(code) {
  return 'https://www.speedauction.co.kr/member/sub/!/mypage/01?page=1&gubun=' + code + '&list_view_cnt=150&autosubmit=1&courtNo_main=00&courtNo_sub=00&lastresultcode=99&region_code1=0&region_code2=0&region_code3=0&usagecode=0&gubun_in=0&lowpricemin=0&lowpricemax=0&gubun_my=' + code + '&star=0';
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ storageState: STATE });
  const p = await ctx.newPage();
  p.on('dialog', d => d.dismiss());
  await p.goto('https://www.speedauction.co.kr/member/sub/!/mypage/01', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForTimeout(2500);
  if (!/로그아웃/.test(await p.innerText('body'))) { console.error('NOT_LOGGED_IN'); process.exit(2); }
  const codes = await p.$$eval('select[name=gubun_my] option', os => os.map(o => [o.textContent.trim(), o.value]));
  const out = [];
  for (const f of FOLDERS) {
    const c = codes.find(([t]) => t === f.name);
    if (!c) { console.error('폴더 없음: ' + f.name); continue; }
    await p.goto(listUrl(c[1]), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForTimeout(3500);
    const total = Number(((await p.innerText('body')).match(/총\s*([\d,]+)\s*건이 검색/) || [, '0'])[1].replace(/,/g, ''));
    const rows = await p.$$eval('.list_wish > .con', cons => cons.map(con => {
      const oc = (con.querySelector('.top [onclick*=view_product]') || {}).getAttribute?.call(con.querySelector('.top [onclick*=view_product]'), 'onclick') || '';
      const m = oc.match(/view_product\('([^']*)','([^']*)','([^']*)','([^']*)'\)/) || [];
      const img = (con.innerHTML.match(/url\((https:\/\/img1\.speedauction[^)]+)\)/) || [])[1] || '';
      const memo = (con.querySelector('textarea') || {}).value || '';
      return { courtCode: m[1], year: m[2], no: m[3], objSeq: m[4], text: con.innerText, img, memo };
    }));
    for (const r of rows) {
      const t = r.text;
      const g = k => { const m = t.match(new RegExp('(?:^|\\n)' + k + '\\s*\\n([^\\n]*)')); return m ? m[1].trim() : ''; };
      const h = t.match(/\[(.+?)\]\s*(\d{4})\s*타경\s*(\d+)(?:\s*물번\s*(\d+))?/) || [];
      const objNo = h[4] || '';
      const caseNo = (h[2] || r.year) + '타경' + (h[3] || r.no) + (objNo ? '-' + objNo : '');
      const fails = num(g('유찰횟수')) || 0;
      const sold = t.match(/\[입찰인원\s*(\d+)명\]\s*\n?\s*(\d{4}-\d{2}-\d{2})\s*매각\s*\n?\s*([\d,]+)원\s*\n?\s*\((\d+)%\)/);
      const usage = g('물건용도');
      out.push({
        id: 'sp' + caseNo.replace('타경', 't').replace('-', '_'),
        folder: f.label, kind: '경매', caseNo, court: h[1] || '', use: USE[usage] || '기타', usageRaw: usage,
        address: g('소재지'), appraisal: num(g('감정가')), minPrice: num(g('최저가')),
        minPct: Number((g('최저가').match(/\((\d+)%\)/) || [])[1]) || null,
        fails, bidDate: g('매각기일'), lastResult: g('최근결과'), notes: g('주의사항'),
        saMemo: r.memo.trim(), photo: r.img,
        sale: sold ? { bidders: Number(sold[1]), date: sold[2], price: num(sold[3]), pct: Number(sold[4]) } : null,
        key: { courtCode: r.courtCode, year: r.year, no: r.no, objSeq: r.objSeq },
      });
    }
    console.error(f.name + ': ' + rows.length + '/' + total + '건');
    if (rows.length !== total) console.error('경고: 화면 건수와 총 건수가 다름');
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ syncedAt: new Date().toISOString(), items: out }, null, 1));
  console.log('OK ' + out.length + ' -> ' + OUT);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
