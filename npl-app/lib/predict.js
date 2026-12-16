// 낙찰가 예측: 비슷한 물건의 최근 매각가율 + 같은 단지 실거래 시세 → 예상 낙찰가와 매각 회차
const median = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const wmean = (vals, ws) => { const W = ws.reduce((a, b) => a + b, 0); return W ? vals.reduce((a, v, i) => a + v * ws[i], 0) / W : null; };
const round100 = n => Math.round(n / 1e5) * 1e5; // 10만원 단위

function predict({ info, schedule, comps = [], trades = [], use, areaM2, today = new Date() }) {
  const appraisal = Number((info['감정가'] || '').replace(/[^\d]/g, '')) || 0;
  const cutoff = new Date(today); cutoff.setFullYear(cutoff.getFullYear() - 2);
  const pyeongOf = m2 => m2 / 3.3058;
  const myPy = areaM2 ? pyeongOf(areaM2) : 0;

  // 1) 경매 사례: 최근 2년, 매각된 것, 같은 용도, 지분·재매각 제외
  const sold = comps.filter(c => c.price > 0 && c.appraisal > 0 && c.date && new Date(c.date) >= cutoff && (!use || c.use === use) && !/지분/.test(c.flags));
  const used = sold.map(c => {
    const months = (today - new Date(c.date)) / (30.4 * 864e5);
    let w = c.scope === 'same' ? 2 : 1;
    if (myPy && c.area && Math.abs(c.area - myPy) / myPy <= 0.15) w *= 1.5;
    if (/임차|재매각/.test(c.flags)) w *= 0.5;
    w *= Math.max(0.3, 1 - months / 30);
    return { ...c, rate: c.price / c.appraisal, w };
  });
  const rates = used.map(u => u.rate);
  const rate = used.length ? wmean(rates, used.map(u => u.w)) : null;
  const byRate = rate && appraisal ? appraisal * rate : null;

  // 2) 실거래: 같은 단지 비슷한 면적(±10%) 최근 12개월 매매 평균 × 경매 할인(0.9)
  const tcut = new Date(today); tcut.setFullYear(tcut.getFullYear() - 1);
  const similar = trades.filter(t => t.price && t.area && areaM2 && Math.abs(t.area - areaM2) / areaM2 <= 0.1 && t.date >= tcut);
  const market = similar.length ? similar.reduce((a, t) => a + t.price, 0) / similar.length : null;
  const AUCTION_DISCOUNT = 0.9;
  const byMarket = market ? market * AUCTION_DISCOUNT : null;

  const parts = [byRate, byMarket].filter(Boolean);
  if (!parts.length) return null;
  const point = round100(parts.reduce((a, b) => a + b, 0) / parts.length);
  const low = round100(Math.min(...[appraisal * (quant(rates, 0.25) || rate || 0), byMarket || Infinity].filter(x => x > 0 && isFinite(x))));
  const high = round100(Math.max(appraisal * (quant(rates, 0.75) || rate || 0), byMarket || 0));

  // 3) 매각 회차: 저감률은 비교 사례의 1회 유찰 최저가/감정가에서 추정 (없으면 30%)
  const oneFail = comps.filter(c => c.fails === 1 && c.appraisal && c.minPrice).map(c => c.minPrice / c.appraisal);
  const step = oneFail.length ? 1 - Math.round(median(oneFail) * 10) / 10 : 0.3;
  const sched = (schedule || []).filter(s => s.min);
  const current = sched.length ? sched[sched.length - 1].min : appraisal;
  let roundMin = current, roundNo = sched.length || 1, k = 0;
  while (roundMin > point && k < 6) { roundMin = Math.round(roundMin * (1 - step)); roundNo++; k++; }
  const roundLabel = roundNo === 1 ? '신건' : `${roundNo}차`;

  return {
    appraisal, point, low, high, rate, byRate, market, byMarket, discount: AUCTION_DISCOUNT,
    used: used.sort((a, b) => b.date.localeCompare(a.date)), similarTrades: similar,
    step, expectRound: roundLabel, expectRoundMin: roundMin, roundsFromNow: k,
  };
}

module.exports = { predict };
