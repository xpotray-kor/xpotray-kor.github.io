// 국토교통부 아파트 매매 실거래가 (공공데이터포털 오픈API)
// 인증키가 .env 의 MOLIT_API_KEY 에 있으면 국토부에서 직접 가져오고, 없으면 스피드옥션 실거래내역을 씁니다.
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

// PC 분석기·CLI에서 공통으로 쓰는 진입점
async function getTrades(sa, detail, { key = process.env.MOLIT_API_KEY, years = 3 } = {}) {
  const pnu = ((detail.liveLink || '').match(/pnucode=(\d{19})/) || [])[1];
  if (key && pnu) {
    try {
      const rows = await fetchMolit({ key, pnu, years });
      if (rows) return { source: '국토교통부 실거래가 공개 API', rows: recent(rows, years), years };
    } catch (e) { console.error(e.message); }
  }
  const rows = await sa.tradeHistory(detail.liveLink).catch(() => []);
  return { source: '국토교통부 신고 자료 (스피드옥션 실거래내역)', rows: recent(rows, years), years };
}

module.exports = { fetchMolit, getTrades, recent, fromPnu, months };
