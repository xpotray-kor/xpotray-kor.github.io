// 스피드옥션 접속: 로그인, 사건 검색, 물건 상세, 등기부 PDF 내려받기
const { chromium } = require('playwright');
const { startDnsProxy, proxyError } = require('./dnsproxy');

const BASE = 'https://www.speedauction.co.kr';
// Vercel 같은 서버리스에서는 Playwright 브라우저 대신 @sparticuz/chromium(서버리스용 크롬)을 씁니다
const SERVERLESS = !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

class SpeedAuction {
  constructor({ id, pw, headless = true }) {
    this.id = id; this.pw = pw; this.headless = headless;
    this.browser = null; this.ctx = null; this.loggedIn = false;
  }

  async open() {
    if (this.ctx) return;
    if (SERVERLESS) {
      const sparticuz = (await import('@sparticuz/chromium')).default;
      // 크롬이 주소(DNS)를 못 찾는 경우가 있어, 연결은 Node 쪽 작은 프록시가 대신함 (lib/dnsproxy.js)
      const proxy = await startDnsProxy();
      this.browser = await chromium.launch({
        args: sparticuz.args,
        executablePath: await sparticuz.executablePath(), headless: true, proxy: { server: proxy },
      });
      this.proxy = proxy;
    } else {
      this.browser = await chromium.launch({ headless: this.headless });
    }
    // 등기부 PDF 내려받기(ctx.request)도 같은 프록시를 쓰도록 컨텍스트에도 지정
    this.ctx = await this.browser.newContext({ locale: 'ko-KR', ...(this.proxy ? { proxy: { server: this.proxy } } : {}) });
  }

  async newPage() {
    await this.open();
    const p = await this.ctx.newPage();
    p.on('dialog', d => d.dismiss().catch(() => {}));
    return p;
  }

  async login() {
    if (this.loggedIn) return;
    if (!this.id || !this.pw) throw new Error('스피드옥션 아이디/비밀번호가 설정되지 않았습니다 (.env 파일 확인).');
    const p = await this.newPage();
    try {
      await p.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => {
        const why = SERVERLESS && proxyError();
        throw new Error(why ? `스피드옥션에 연결하지 못했습니다: ${why}` : e.message);
      });
      await p.fill('#id', this.id);
      await p.fill('#pw', this.pw);
      await p.press('#pw', 'Enter');
      await p.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(2000);
      const ok = /로그아웃/.test(await p.innerText('body').catch(() => ''));
      if (!ok) throw new Error('스피드옥션 로그인에 실패했습니다. 아이디/비밀번호를 확인해 주세요.');
      this.loggedIn = true;
    } finally { await p.close(); }
  }

  // 연도 + 사건번호로 검색 → 법원별 물건 목록
  async search(year, no) {
    await this.login();
    const p = await this.newPage();
    try {
      const url = `${BASE}/search/sub/!/auction/01?topsearch=1&strcode=top&eventno1=${encodeURIComponent(year)}&eventno2=${encodeURIComponent(no)}`;
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.waitForFunction(() => document.querySelector('a[onclick*="view_product("]') || /검색된 (물건|결과)이? ?없/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
      return await p.evaluate(() => {
        const out = new Map();
        for (const a of document.querySelectorAll('a[onclick*="view_product("]')) {
          const m = a.getAttribute('onclick').match(/view_product\('([^']+)','(\d+)','(\d+)','(\d+)'/);
          if (!m) continue;
          const key = m.slice(1, 5).join('|');
          const text = a.innerText.replace(/\s+/g, ' ').trim();
          const row = a.closest('tr');
          const rowText = row ? row.innerText.replace(/\s+/g, ' ').trim() : '';
          const prev = out.get(key);
          if (!prev || (!prev.address && text)) {
            out.set(key, { court: m[1], year: m[2], no: m[3], obj: m[4], address: text, row: rowText });
          }
        }
        return [...out.values()];
      });
    } finally { await p.close(); }
  }

  // 물건 상세 페이지 정리
  async detail(court, year, no, obj) {
    await this.login();
    const p = await this.newPage();
    try {
      const token = [court, year, no, obj].join('|');
      await p.goto(`${BASE}/pop/open/!/view/product?token=${token}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.waitForFunction(() => /등기 사항|명세서 요약사항/.test(document.body.innerText), null, { timeout: 25000 }).catch(() => {});
      await p.waitForTimeout(800);
      const data = await p.evaluate(() => {
        const clean = s => (s || '').replace(/\s+/g, ' ').trim();
        const res = { sections: {}, info: {}, docs: [] };
        // 상단: 법원, 사건, 주소
        const body = document.body.innerText;
        const head = body.match(/\n([^\n]*(?:법원|지원))\n\s*(\d{4}\s*타경\s*\d+[^\n]*)/);
        if (head) { res.courtName = clean(head[1]); res.caseLine = clean(head[2]); }
        const addr = body.match(/\(\d{5}\)\s*([^\n]+)/) || body.match(/\n\s*((?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청|충북|충남|전라|전북|전남|경상|경북|경남|제주)[^\n]{4,})/);
        if (addr) res.address = clean(addr[1]);
        // 상단 표 (th/td 쌍)
        const top = document.querySelector('tbody.top_of_t');
        if (top) {
          for (const tr of top.querySelectorAll('tr')) {
            const cells = [...tr.children];
            for (let i = 0; i < cells.length - 1; i++) {
              if (cells[i].tagName === 'TH' && clean(cells[i].innerText)) res.info[clean(cells[i].innerText)] = clean(cells[i + 1].innerText);
            }
          }
        }
        // 섹션별 표
        for (const h2 of document.querySelectorAll('div.con h2')) {
          const st = h2.querySelector('strong');
          const title = clean(st ? st.innerText : h2.innerText);
          if (!title) continue;
          const con = h2.closest('div.con');
          if (!con || con.classList.contains('dis-none')) continue;
          const sub = clean([...h2.querySelectorAll('span')].map(s => s.innerText).join(' '));
          const tables = [...con.querySelectorAll('table')].map(t => [...t.querySelectorAll('tr')].map(tr => [...tr.children].map(c => clean(c.innerText))));
          const extra = clean((con.querySelector('.info_price') || {}).innerText);
          if (!res.sections[title]) res.sections[title] = { sub, extra, tables };
        }
        // 등기부 문서 링크
        for (const a of document.querySelectorAll('a[onclick*="view/document"]')) {
          const t = clean(a.innerText).replace(/arrow_right_alt|north_east/g, '').trim();
          if (!/등기/.test(t)) continue;
          const m = a.getAttribute('onclick').match(/'(\/pop\/open\/!\/view\/document\?[^']+)'/);
          if (m && !res.docs.find(d => d.url === m[1])) res.docs.push({ label: t, url: m[1].replace(/&amp;/g, '&') });
        }
        res.compLinks = {};
        for (const a of document.querySelectorAll('a[onclick*="usa/end_list"]')) {
          const m = a.getAttribute('onclick').match(/'(\/pop\/open\/!\/usa\/end_list\?t=(\d+)[^']+)'/);
          if (m) res.compLinks[m[2]] = m[1].replace(/&amp;/g, '&');
        }
        // 시세 팝업(국토부 실거래가) 주소: t=02 실거래내역
        const live = document.querySelector('a[onclick*="price/live?t=02"]');
        const lm = live && live.getAttribute('onclick').match(/'(\/pop\/open\/!\/price\/live\?t=02[^']+)'/);
        res.liveLink = lm ? lm[1].replace(/&amp;/g, '&') : null;
        return res;
      });
      data.token = token;
      return data;
    } finally { await p.close(); }
  }

  // 등기부 문서 페이지에서 PDF 주소를 찾아 내려받기
  async registryPdfs(docs) {
    await this.login();
    const out = [];
    const seen = new Set();
    for (const d of docs) {
      const p = await this.newPage();
      try {
        await p.goto(BASE + d.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await p.waitForTimeout(1000);
        const html = await p.content();
        const urls = [...new Set((html.match(/https?:\/\/deunggi\.speedauction\.co\.kr\/[^"'\s<>]+\.pdf/gi) || []))];
        for (const u of urls) {
          if (seen.has(u)) continue; seen.add(u);
          const r = await this.ctx.request.get(encodeURI(decodeURI(u)), { headers: { Referer: BASE + '/' } });
          if (r.ok()) out.push({ label: d.label, url: u, buf: await r.body() });
        }
      } finally { await p.close(); }
    }
    return out;
  }

  // 비교 사례: t=03 해당번지(같은 단지) 경매사례, t=02 인근 매각물건
  async comparables(links) {
    await this.login();
    const out = [];
    for (const [t, scope] of [['03', 'same'], ['02', 'near']]) {
      if (!links || !links[t]) continue;
      const p = await this.newPage();
      try {
        await p.goto(BASE + links[t], { waitUntil: 'domcontentloaded', timeout: 60000 });
        await p.waitForTimeout(1500);
        const rows = await p.$$eval('table tr', trs => trs.map(tr => [...tr.children].map(c => c.innerText.replace(/\s+/g, ' ').trim())));
        for (const r of rows) {
          if (r.length < 7 || !/^\d{4}-\d+/.test(r[1])) continue;
          const nums = (r[4].replace(/,/g, '').match(/\d+/g) || []).map(Number);
          const sold = /매각\s*([\d,]+)/.exec(r[4]);
          out.push({
            scope, caseNo: r[1].split(' ')[0], address: r[2], use: r[3],
            appraisal: nums[0] || 0, minPrice: nums[1] || 0, price: sold ? Number(sold[1].replace(/,/g, '')) : 0,
            date: (r[5].match(/\d{4}-\d{2}-\d{2}/) || [''])[0], bidders: Number((r[5].match(/입찰\s*(\d+)명/) || [])[1] || 0),
            result: r[6].split(' ')[0], fails: Number((r[6].match(/(\d+)회/) || [])[1] || 0),
            pyeong: Number((r[2].match(/\[([\d.]+)평형\]/) || [])[1] || 0),
            area: Number((r[2].match(/전용\s*([\d.]+)평/) || [])[1] || 0),
            flags: (r[2].match(/\[([^\]]*(?:임차|재매각|지분|중복|공동)[^\]]*)\]/) || [])[1] || '',
          });
        }
      } finally { await p.close(); }
    }
    // 같은 사건이 두 목록에 다 있으면 하나만
    const seen = new Set();
    return out.filter(c => { const k = c.caseNo + c.address; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // 실거래내역(국토부 신고 자료를 스피드옥션이 보여주는 것): 단지 전체 매매 거래
  async tradeHistory(link) {
    if (!link) return [];
    await this.login();
    const p = await this.newPage();
    try {
      await p.goto(BASE + link, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.waitForTimeout(2500);
      // 매매만 (item-1). 전세(item-2)·월세(item-3) 줄은 숨겨진 채 같은 표에 있음
      const rows = await p.$$eval('tr.item-1', trs => trs.map(tr => [...tr.children].map(c => c.textContent.replace(/\s+/g, ' ').trim())));
      const out = [];
      for (const r of rows) {
        if (r.length < 6 || !/^\d{4}\.\d{2}\.\d{2}$/.test(r[2])) continue;
        out.push({ date: r[2].replace(/\./g, '-'), area: Number(r[3]), floor: r[4], price: Number(r[5].replace(/[^\d]/g, '')) * 10000 });
      }
      return out.filter(t => t.price && t.area);
    } finally { await p.close(); }
  }

  async close() { if (this.browser) await this.browser.close(); this.browser = this.ctx = null; this.loggedIn = false; }
}

module.exports = { SpeedAuction };
