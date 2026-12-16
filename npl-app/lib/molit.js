// 국토교통부 아파트 매매 실거래가 (공공데이터포털 오픈API)
// 1) .env 의 MOLIT_API_KEY 가 있으면 공공데이터포털 API
// 2) 없으면 국토부 실거래가 공개시스템(rt.molit.go.kr) 화면에서 단지 거래내역을 읽음
// 3) 둘 다 안 되면 스피드옥션 실거래내역
const URL = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev';

const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)); return m ? m[1].trim() : ''; };

// pnucode(19자리) → 시군구코드 5자리, 지번 "218" 또는 "218-3"
function fromPnu(pnu) {
  if (!pnu || pnu.length < 19) return null;
  const bon = Number(pnu.slice(11, 15)), bu = Number(pnu.slice(15, 19));
  return { lawd: pnu.slice(0, 5), jibun: bu ? `${bon}-${bu}` : String(bon) };
}

function months(n, today = new Date()) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    out.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

async function fetchMolit({ key, pnu, years = 3, today = new Date() }) {
  const loc = fromPnu(pnu);
  if (!key || !loc) return null;
  const out = [];
  for (const ym of months(years * 12 + 1, today)) {
    for (let page = 1; page < 20; page++) {
      const q = `?serviceKey=${encodeURIComponent(decodeURIComponent(key))}&LAWD_CD=${loc.lawd}&DEAL_YMD=${ym}&pageNo=${page}&numOfRows=1000`;
      const res = await fetch(URL + q, { signal: AbortSignal.timeout(20000) });
      const xml = await res.text();
      const code = tag(xml, 'resultCode');
      if (code && !/^0+$/.test(code)) throw new Error(`국토부 API 오류: ${tag(xml, 'resultMsg') || code}`);
      const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
      for (const it of items) {
        if (tag(it, 'jibun') !== loc.jibun) continue;
        if (tag(it, 'cdealType')) continue; // 해제된 거래 제외
        out.push({
          date: `${tag(it, 'dealYear')}-${tag(it, 'dealMonth').padStart(2, '0')}-${tag(it, 'dealDay').padStart(2, '0')}`,
          area: Number(tag(it, 'excluUseAr')), floor: tag(it, 'floor'),
          price: Number(tag(it, 'dealAmount').replace(/[^\d]/g, '')) * 10000,
          name: tag(it, 'aptNm'), dong: tag(it, 'umdNm'),
        });
      }
      const total = Number(tag(xml, 'totalCount') || 0);
      if (page * 1000 >= total) break;
    }
  }
  return out;
}

// 최근 N년만 남기고 최신순 정렬
function recent(trades, years = 3, today = new Date()) {
  const cut = new Date(today); cut.setFullYear(cut.getFullYear() - years);
  const c = cut.toISOString().slice(0, 10);
  return trades.filter(t => t.date >= c).sort((a, b) => b.date.localeCompare(a.date));
}

// 국토부 실거래가 공개시스템 GIS 화면: 시도·시군구·읍면동을 고르고 단지를 찾아 연도별 거래표를 읽음
const RT = 'https://rt.molit.go.kr/pt/gis/gis.do';
async function fetchRtSite(page, { pnu, name, years = 3, today = new Date() }) {
  const loc = fromPnu(pnu);
  if (!loc) return null;
  const sido = pnu.slice(0, 2), emd = pnu.slice(0, 8) + '00';
  const pick = async (sel, value) => {
    await page.waitForFunction(([s, v]) => { const e = document.querySelector(s); return e && [...e.options].some(o => o.value === v); }, [sel, value], { timeout: 15000 });
    await page.selectOption(sel, value);
  };
  await page.goto(RT, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await pick('#srhSidoCodeS', sido);
  await pick('#srhSignguCodeS', loc.lawd);
  await pick('#srhEmdCodeS', emd);
  await page.fill('#srhBldgNmI', (name || '').replace(/아파트$/, ''));
  await page.evaluate(() => fnDanjiList());
  // 지번이 같은 단지를 고름 (이름이 달라도 지번으로 찾음)
  await page.waitForTimeout(2500);
  const clickDanji = () => page.evaluate(jibun => {
    const re = new RegExp('\\s' + jibun.replace('-', '\\-') + '(\\s|$)');
    for (const a of document.querySelectorAll('a.link')) {
      const box = a.closest('li, div');
      if (box && re.test(box.innerText) && a.innerText.trim()) { a.click(); return a.innerText.trim(); }
    }
    return null;
  }, loc.jibun);
  let hit = await clickDanji();
  if (!hit && name) { await page.fill('#srhBldgNmI', ''); await page.evaluate(() => fnDanjiList()); await page.waitForTimeout(2500); hit = await clickDanji(); }
  if (!hit) return null;
  await page.waitForSelector('#dtlYearS', { timeout: 15000 });
  const out = [];
  const y0 = today.getFullYear();
  for (let y = y0; y >= y0 - years; y--) {
    await pick('#dtlYearS', String(y));
    await page.waitForTimeout(2500);
    const rows = await page.evaluate(year => {
      const res = [];
      for (const t of document.querySelectorAll('table')) {
        const cap = (t.innerText || '').match(/^(\d{2})월 거래내역/);
        if (!cap) continue;
        for (const tr of t.rows) {
          const c = [...tr.cells].map(x => x.innerText.trim());
          if (c.length >= 10 && /^\d+(\.\d+)?$/.test(c[0])) res.push({ year, mon: cap[1], day: c[1], area: c[0], cancel: c[2], price: c[5], floor: c[7] });
        }
      }
      return res;
    }, String(y));
    for (const r of rows) {
      if (r.cancel === 'Y') continue; // 해제된 거래 제외
      out.push({ date: `${r.year}-${r.mon}-${r.day.padStart(2, '0')}`, area: Number(r.area), floor: r.floor, price: Number(r.price.replace(/[^\d]/g, '')) * 10000 });
    }
  }
  return out;
}

// PC 분석기·CLI에서 공통으로 쓰는 진입점
async function getTrades(sa, detail, { key = process.env.MOLIT_API_KEY, years = 3 } = {}) {
  const pnu = ((detail.liveLink || '').match(/pnucode=(\d{19})/) || [])[1];
  if (key && pnu) {
    try {
      const rows = await fetchMolit({ key, pnu, years });
      if (rows) return { source: '국토교통부 실거래가 공개 API', rows: recent(rows, years), years };
    } catch (e) { console.error(e.message); }
  }
  if (pnu) {
    const page = await sa.newPage();
    try {
      const name = ((detail.address || '').match(/([가-힣A-Za-z0-9]+(?:아파트)?)\s+\d+동/) || [])[1];
      const rows = await fetchRtSite(page, { pnu, name, years });
      if (rows && rows.length) return { source: '국토교통부 실거래가 공개시스템', rows: recent(rows, years), years };
    } catch (e) { console.error('국토부 실거래가 공개시스템:', e.message); } finally { await page.close(); }
  }
  const rows = await sa.tradeHistory(detail.liveLink).catch(() => []);
  return { source: '국토교통부 신고 자료 (스피드옥션 실거래내역)', rows: recent(rows, years), years };
}

module.exports = { fetchMolit, fetchRtSite, getTrades, recent, fromPnu, months };
