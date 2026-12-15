/* 매매 타점 분석 엔진 — 지표 계산, 기법별 신호, 과거 적중률, 종합 판단.
 * 브라우저(window.StockEngine)와 Node(require) 양쪽에서 쓴다. 외부 의존성 없음. */
(function (root) {
  "use strict";

  // ---------- 기본 지표 ----------
  const sma = (a, n) => a.map((_, i) => {
    if (i < n - 1) return null;
    let s = 0; for (let k = i - n + 1; k <= i; k++) s += a[k];
    return s / n;
  });
  function ema(a, n) {
    const out = new Array(a.length).fill(null), k = 2 / (n + 1);
    let prev = null, start = a.findIndex(v => v != null);
    if (start < 0) return out;
    for (let i = start; i < a.length; i++) {
      if (a[i] == null) continue;
      if (prev == null) {
        if (i - start + 1 < n) continue;
        let s = 0; for (let j = i - n + 1; j <= i; j++) s += a[j];
        prev = s / n;
      } else prev = a[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }
  function stdev(a, n, m) {
    return a.map((_, i) => {
      if (m[i] == null) return null;
      let s = 0; for (let k = i - n + 1; k <= i; k++) s += (a[k] - m[i]) ** 2;
      return Math.sqrt(s / n);
    });
  }
  function rsi(c, n = 14) {
    const out = new Array(c.length).fill(null);
    let g = 0, l = 0;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } continue; }
      g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function atr(h, l, c, n = 14) {
    const tr = h.map((_, i) => i === 0 ? h[0] - l[0] :
      Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
    const out = new Array(c.length).fill(null);
    let prev = null;
    for (let i = 0; i < c.length; i++) {
      if (i < n - 1) continue;
      if (prev == null) { let s = 0; for (let k = 0; k < n; k++) s += tr[k]; prev = s / n; }
      else prev = (prev * (n - 1) + tr[i]) / n;
      out[i] = prev;
    }
    return out;
  }
  const highest = (a, n, i) => { let m = -Infinity; for (let k = Math.max(0, i - n + 1); k <= i; k++) m = Math.max(m, a[k]); return m; };
  const lowest = (a, n, i) => { let m = Infinity; for (let k = Math.max(0, i - n + 1); k <= i; k++) m = Math.min(m, a[k]); return m; };

  function indicators(candles) {
    const o = candles.map(x => x.o), h = candles.map(x => x.h), l = candles.map(x => x.l),
      c = candles.map(x => x.c), v = candles.map(x => x.v);
    const ma5 = sma(c, 5), ma20 = sma(c, 20), ma60 = sma(c, 60), ma120 = sma(c, 120);
    const sd = stdev(c, 20, ma20);
    const bbU = ma20.map((m, i) => m == null ? null : m + 2 * sd[i]);
    const bbL = ma20.map((m, i) => m == null ? null : m - 2 * sd[i]);
    const bbW = ma20.map((m, i) => m == null ? null : (bbU[i] - bbL[i]) / m);
    const e12 = ema(c, 12), e26 = ema(c, 26);
    const macd = c.map((_, i) => e12[i] == null || e26[i] == null ? null : e12[i] - e26[i]);
    const macdSig = ema(macd, 9);
    const macdHist = macd.map((m, i) => m == null || macdSig[i] == null ? null : m - macdSig[i]);
    // 스토캐스틱 슬로우 (14,3,3)
    const fastK = c.map((_, i) => {
      if (i < 13) return null;
      const hh = highest(h, 14, i), ll = lowest(l, 14, i);
      return hh === ll ? 50 : (c[i] - ll) / (hh - ll) * 100;
    });
    const stK = sma(fastK.map(x => x ?? 0), 3).map((x, i) => i < 15 ? null : x);
    const stD = sma(stK.map(x => x ?? 0), 3).map((x, i) => i < 17 ? null : x);
    // 일목균형표 (9,26,52). 선행스팬은 26일 앞으로 그려지므로, 오늘의 구름 = 26일 전에 계산한 값
    const mid = (n, i) => i < n - 1 ? null : (highest(h, n, i) + lowest(l, n, i)) / 2;
    const tenkan = c.map((_, i) => mid(9, i)), kijun = c.map((_, i) => mid(26, i));
    const spanA0 = c.map((_, i) => tenkan[i] == null || kijun[i] == null ? null : (tenkan[i] + kijun[i]) / 2);
    const spanB0 = c.map((_, i) => mid(52, i));
    const cloudA = c.map((_, i) => i >= 26 ? spanA0[i - 26] : null);
    const cloudB = c.map((_, i) => i >= 26 ? spanB0[i - 26] : null);
    return {
      o, h, l, c, v, ma5, ma20, ma60, ma120, bbU, bbL, bbW, macd, macdSig, macdHist,
      rsi: rsi(c), atr: atr(h, l, c), volMa: sma(v, 20), stK, stD, tenkan, kijun, cloudA, cloudB,
      spanA0, spanB0,
      f: candles.map(x => x.f), inst: candles.map(x => x.i),
    };
  }

  // ---------- 고점·저점(스윙) ----------
  function pivots(I, k = 5) {
    const lows = [], highs = [];
    for (let i = k; i < I.c.length - k; i++) {
      let isL = true, isH = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (I.l[j] < I.l[i]) isL = false;
        if (I.h[j] > I.h[i]) isH = false;
      }
      if (isL) lows.push(i);
      if (isH) highs.push(i);
    }
    return { lows, highs };
  }

  // ---------- 기법 정의 ----------
  // 각 기법은 (I, i) => null | {side:'buy'|'sell', note}. i일 종가 기준으로 확인되는 신호만 낸다(미래 데이터 사용 금지).
  const up = (a, i, n) => a[i] != null && a[i - n] != null && a[i] > a[i - n];
  const cross = (a, b, i) => a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] <= b[i - 1] && a[i] > b[i];
  const crossDn = (a, b, i) => cross(b, a, i);
  const pct = x => (x * 100).toFixed(1) + "%";

  const STRATEGIES = [
    {
      id: "pullback", name: "정배열 20일선 눌림목",
      desc: "20·60·120일선이 정배열로 올라가는 추세에서, 주가가 거래량이 줄며 20일선까지 밀렸다가 양봉으로 지지받는 자리. 스윙 고수들이 가장 많이 쓰는 '추세 속 눌림 매수'. 반대로 거래량 실린 20일선 이탈은 매도.",
      check(I, i) {
        if (I.ma120[i] == null) return null;
        const trend = I.ma20[i] > I.ma60[i] && I.ma60[i] > I.ma120[i] && up(I.ma60, i, 5);
        const dryVol = (I.v[i - 1] + I.v[i - 2] + I.v[i - 3]) / 3 < I.volMa[i];
        if (trend && I.l[i] <= I.ma20[i] * 1.01 && I.c[i] > I.ma20[i] && I.c[i] > I.o[i] && dryVol)
          return { side: "buy", note: "정배열 중 20일선 지지 양봉" };
        if (I.c[i - 1] > I.ma20[i - 1] && I.c[i] < I.ma20[i] && I.v[i] > I.volMa[i] * 1.5 && I.ma5[i] < I.ma5[i - 1])
          return { side: "sell", note: "거래량 실린 20일선 이탈" };
        return null;
      },
    },
    {
      id: "basebar", name: "기준봉 중심값 지지",
      desc: "최근 20일 안에 거래량이 평소의 2배 이상 터지며 3% 넘게 오른 장대양봉(기준봉)을 찾고, 그 몸통 절반(중심값)까지 되돌림을 줄 때 지지 확인 후 매수. 세력 평단 근처에서 사는 국내 단타·스윙 고수 기법. 중심값을 종가로 깨면 매도.",
      check(I, i) {
        const b = baseBar(I, i);
        if (!b) return null;
        const mid = (I.o[b] + I.c[b]) / 2;
        if (i - b >= 2 && I.l[i] <= mid * 1.01 && I.c[i] >= mid && I.c[i] >= I.o[i])
          return { side: "buy", note: `기준봉(${b}) 중심값 ${Math.round(mid).toLocaleString()} 지지` };
        if (i - b >= 1 && I.c[i - 1] >= mid && I.c[i] < mid * 0.98)
          return { side: "sell", note: "기준봉 중심값 이탈" };
        return null;
      },
    },
    {
      id: "squeeze", name: "볼린저 스퀴즈 돌파",
      desc: "볼린저밴드 폭이 6개월 중 가장 좁게 수렴(에너지 응축)한 뒤 거래량과 함께 상단을 뚫는 첫 날. 존 볼린저가 직접 꼽은 추세 시작 신호. 상단 돌파 뒤 다시 밴드 안으로 밀려 내려오면 매도.",
      check(I, i) {
        if (I.bbW[i - 1] == null || i < 140) return null;
        const w = I.bbW.slice(i - 120, i).filter(x => x != null).sort((a, b) => a - b);
        const tight = I.bbW[i - 1] <= w[Math.floor(w.length * 0.2)];
        if (tight && I.c[i] > I.bbU[i] && I.v[i] > I.volMa[i] * 1.5) return { side: "buy", note: "밴드 수렴 후 상단 돌파" };
        if (I.c[i - 2] > I.bbU[i - 2] && I.c[i - 1] > I.bbU[i - 1] && I.c[i] < I.bbU[i] && I.rsi[i] > 65)
          return { side: "sell", note: "과열권에서 상단 밴드 안으로 복귀" };
        return null;
      },
    },
    {
      id: "divergence", name: "RSI 다이버전스",
      desc: "주가는 저점을 낮추는데 RSI는 저점을 높이는 상승 다이버전스(매수), 주가는 고점을 높이는데 RSI는 고점을 낮추는 하락 다이버전스(매도). 바닥·천장을 미리 잡는 고수들의 대표 역추세 신호. 저점·고점은 3일 뒤 확인된 것만 쓴다.",
      check(I, i) {
        const k = 3;
        const p = i - k; // 확인된 피벗 후보
        if (p < 40) return null;
        const isLow = j => { for (let m = j - k; m <= j + k; m++) if (m !== j && I.l[m] < I.l[j]) return false; return true; };
        const isHigh = j => { for (let m = j - k; m <= j + k; m++) if (m !== j && I.h[m] > I.h[j]) return false; return true; };
        if (isLow(p)) {
          for (let q = p - 8; q >= p - 50 && q > k; q--) {
            if (!isLow(q)) continue;
            if (I.l[p] < I.l[q] && I.rsi[p] > I.rsi[q] + 2 && I.rsi[q] < 35) return { side: "buy", note: `상승 다이버전스 (RSI ${I.rsi[q].toFixed(0)}→${I.rsi[p].toFixed(0)})` };
            break;
          }
        }
        if (isHigh(p)) {
          for (let q = p - 8; q >= p - 50 && q > k; q--) {
            if (!isHigh(q)) continue;
            if (I.h[p] > I.h[q] && I.rsi[p] < I.rsi[q] - 2 && I.rsi[q] > 65) return { side: "sell", note: `하락 다이버전스 (RSI ${I.rsi[q].toFixed(0)}→${I.rsi[p].toFixed(0)})` };
            break;
          }
        }
        return null;
      },
    },
    {
      id: "macd", name: "MACD 추세 크로스",
      desc: "MACD가 시그널선을 상향 돌파하고 60일선이 우상향일 때만 매수(추세 필터로 잦은 속임수 제거). 0선 위에서 하향 돌파하고 주가가 20일선 아래면 매도.",
      check(I, i) {
        if (cross(I.macd, I.macdSig, i) && up(I.ma60, i, 5) && I.macd[i] < I.c[i] * 0.03)
          return { side: "buy", note: "MACD 골든크로스(60일선 상승 중)" };
        if (crossDn(I.macd, I.macdSig, i) && I.macd[i] > 0 && I.c[i] < I.ma20[i])
          return { side: "sell", note: "0선 위 MACD 데드크로스 + 20일선 아래" };
        return null;
      },
    },
    {
      id: "stoch", name: "스토캐스틱 침체권 반전",
      desc: "슬로우 스토캐스틱(14,3,3) %K가 20 아래 침체권에서 %D를 상향 돌파하면 단기 반등 매수, 80 위 과열권에서 하향 돌파하면 단기 매도. 단기 매매 고수들의 타이밍 도구.",
      check(I, i) {
        if (cross(I.stK, I.stD, i) && I.stD[i] < 25) return { side: "buy", note: `침체권 골든크로스 (%K ${I.stK[i].toFixed(0)})` };
        if (crossDn(I.stK, I.stD, i) && I.stD[i] > 75) return { side: "sell", note: `과열권 데드크로스 (%K ${I.stK[i].toFixed(0)})` };
        return null;
      },
    },
    {
      id: "ichimoku", name: "일목균형표 구름대 돌파",
      desc: "주가가 구름대(선행스팬1·2) 위로 올라서고 전환선이 기준선 위에 있으면 매수. 구름대 아래로 떨어지면 매도. 일본 기관 투자가에서 시작해 국내 고수들도 즐겨 쓰는 추세 지표.",
      check(I, i) {
        const top = j => I.cloudA[j] == null || I.cloudB[j] == null ? null : Math.max(I.cloudA[j], I.cloudB[j]);
        const bot = j => I.cloudA[j] == null || I.cloudB[j] == null ? null : Math.min(I.cloudA[j], I.cloudB[j]);
        if (top(i) == null || top(i - 1) == null) return null;
        if (I.c[i - 1] <= top(i - 1) && I.c[i] > top(i) && I.tenkan[i] > I.kijun[i]) return { side: "buy", note: "구름대 상향 돌파" };
        if (I.c[i - 1] >= bot(i - 1) && I.c[i] < bot(i)) return { side: "sell", note: "구름대 하향 이탈" };
        return null;
      },
    },
    {
      id: "flow", name: "외국인·기관 쌍끌이 수급",
      desc: "외국인과 기관이 3일 연속 함께 순매수하고 주가가 20일선 위면 매수. 3일 연속 함께 순매도하고 20일선 아래면 매도. 대형 반도체주는 결국 큰손 수급이 방향을 정한다는 고수들의 원칙.",
      check(I, i) {
        const ok = j => I.f[j] != null && I.inst[j] != null;
        if (!ok(i) || !ok(i - 1) || !ok(i - 2) || !ok(i - 3)) return null;
        const both = j => I.f[j] > 0 && I.inst[j] > 0, bothS = j => I.f[j] < 0 && I.inst[j] < 0;
        if (both(i) && both(i - 1) && both(i - 2) && !both(i - 3) && I.c[i] > I.ma20[i]) return { side: "buy", note: "외국인·기관 3일 연속 동반 순매수" };
        if (bothS(i) && bothS(i - 1) && bothS(i - 2) && !bothS(i - 3) && I.c[i] < I.ma20[i]) return { side: "sell", note: "외국인·기관 3일 연속 동반 순매도" };
        return null;
      },
    },
    {
      id: "breakout", name: "60일 신고가 돌파 / 20일 저점 이탈",
      desc: "60일 최고가를 거래량과 함께 종가로 돌파하면 매수(다바스 박스·터틀 트레이딩). 20일 최저가를 종가로 깨면 추세 이탈로 보고 매도(손절 기준). 강세장에서 '비싸게 사서 더 비싸게 판다'는 추세추종 고수들의 원칙.",
      check(I, i) {
        if (i < 61) return null;
        const hh = highest(I.h, 60, i - 1), ll = lowest(I.l, 20, i - 1);
        if (I.c[i] > hh && I.c[i - 1] <= hh && I.v[i] > I.volMa[i] * 1.3) return { side: "buy", note: `60일 고점 ${hh.toLocaleString()} 돌파` };
        if (I.c[i] < ll && I.c[i - 1] >= ll) return { side: "sell", note: `20일 저점 ${ll.toLocaleString()} 이탈` };
        return null;
      },
    },
  ];

  function baseBar(I, i) {
    for (let b = i; b >= Math.max(20, i - 20); b--) {
      if (I.volMa[b - 1] && I.v[b] >= I.volMa[b - 1] * 2 && I.c[b] >= I.o[b] * 1.03) return b;
    }
    return null;
  }

  // ---------- 신호 생성 + 과거 적중률 ----------
  const HORIZON = 10, COOLDOWN = 5;

  function runSignals(candles, I) {
    const events = [];
    for (const s of STRATEGIES) {
      let lastBuy = -99, lastSell = -99;
      for (let i = 30; i < candles.length; i++) {
        const r = s.check(I, i);
        if (!r) continue;
        if (r.side === "buy" ? i - lastBuy < COOLDOWN : i - lastSell < COOLDOWN) continue;
        if (r.side === "buy") lastBuy = i; else lastSell = i;
        const fwd = i + HORIZON < candles.length ? I.c[i + HORIZON] / I.c[i] - 1 : null;
        events.push({ i, t: candles[i].t, side: r.side, sid: s.id, name: s.name, note: r.note.replace(/기준봉\((\d+)\)/, (_, b) => `기준봉(${candles[b].t.slice(5)})`), price: I.c[i], fwd });
      }
    }
    events.sort((a, b) => a.i - b.i);
    return events;
  }

  function scorecard(events) {
    const out = {};
    for (const s of STRATEGIES) {
      for (const side of ["buy", "sell"]) {
        const ev = events.filter(e => e.sid === s.id && e.side === side && e.fwd != null);
        const wins = ev.filter(e => side === "buy" ? e.fwd > 0 : e.fwd < 0).length;
        const avg = ev.length ? ev.reduce((a, e) => a + e.fwd, 0) / ev.length : 0;
        // 표본이 적으면 50%쪽으로 당겨서(베이지안 축소) 가중치에 쓴다
        const shrunk = (wins + 5) / (ev.length + 10);
        out[s.id + ":" + side] = { n: ev.length, wins, rate: ev.length ? wins / ev.length : null, avg, weight: shrunk - 0.5 };
      }
    }
    return out;
  }

  // ---------- 지지·저항 & 타점 가격 ----------
  function levels(I, candles) {
    const i = I.c.length - 1, c = I.c[i];
    const P = pivots(I, 3);
    const cands = [];
    const add = (price, label) => { if (price && isFinite(price)) cands.push({ price: Math.round(price), label }); };
    add(I.ma20[i], "20일선"); add(I.ma60[i], "60일선"); add(I.ma120[i], "120일선");
    add(I.bbL[i], "볼린저 하단"); add(I.bbU[i], "볼린저 상단");
    if (I.cloudA[i] != null) { add(Math.max(I.cloudA[i], I.cloudB[i]), "일목 구름 상단"); add(Math.min(I.cloudA[i], I.cloudB[i]), "일목 구름 하단"); }
    add(I.kijun[i], "일목 기준선");
    const b = baseBar(I, i);
    if (b != null) add((I.o[b] + I.c[b]) / 2, `기준봉 중심값(${candles[b].t.slice(5)})`);
    const tag = (j, kind) => (kind === "l" ? (I.l[j] < c ? "저점" : "깨진 저점(저항 전환)") : (I.h[j] > c ? "고점" : "돌파한 고점(지지 전환)")) + `(${candles[j].t.slice(2).replace(/-/g, ".")})`;
    P.lows.filter(j => j > i - 250).slice(-6).forEach(j => add(I.l[j], tag(j, "l")));
    P.highs.filter(j => j > i - 250).slice(-6).forEach(j => add(I.h[j], tag(j, "h")));
    add(highest(I.h, 60, i), "60일 최고가"); add(lowest(I.l, 20, i), "20일 최저가"); add(lowest(I.l, 120, i), "120일 최저가");
    const dedupe = arr => arr.filter((x, k) => !arr.slice(0, k).some(y => Math.abs(y.price - x.price) / c < 0.006));
    const supports = dedupe(cands.filter(x => x.price < c * 0.997).sort((a, b) => b.price - a.price)).slice(0, 4);
    const resist = dedupe(cands.filter(x => x.price > c * 1.003).sort((a, b) => a.price - b.price)).slice(0, 4);
    const a = I.atr[i];
    // 손절: 1차 지지선을 ATR 절반만큼 깨는 자리. 단, 현재가에서 ATR 2.5배보다 멀면 거기서 자른다
    const stop = Math.round(Math.max(c - 2.5 * a, (supports[0]?.price ?? c - 2 * a) - 0.5 * a));
    const t1 = resist[0]?.price ?? Math.round(c + 2 * a), t2 = resist[1]?.price ?? Math.round(c + 4 * a);
    return { supports, resist, atr: a, stop, t1, t2, rr: (t1 - c) / Math.max(1, c - stop) };
  }

  // ---------- 종합 판단 ----------
  function verdict(I, events, card) {
    const i = I.c.length - 1, c = I.c[i];
    const parts = [];
    let score = 0;
    // 1) 최근 5거래일 기법 신호 (적중률 가중, 오래될수록 감쇠)
    for (const e of events.filter(e => e.i > i - 5)) {
      const w = card[e.sid + ":" + e.side].weight; // -0.5..0.5
      const decay = 1 - (i - e.i) * 0.15;
      const pts = (e.side === "buy" ? 1 : -1) * (12 + Math.max(0, w) * 120) * decay;
      score += pts;
      parts.push({ label: `${e.name}: ${e.note}`, pts });
    }
    // 2) 추세 상태
    const tr = (I.c[i] > I.ma60[i] ? 1 : -1) + (I.ma20[i] > I.ma60[i] ? 1 : -1) + (I.ma60[i] > I.ma120[i] ? 1 : -1);
    parts.push({ label: `추세: ${tr >= 2 ? "상승(정배열 쪽)" : tr <= -2 ? "하락(역배열 쪽)" : "혼조"} — 주가 ${c > I.ma60[i] ? "60일선 위" : "60일선 아래"}`, pts: tr * 6 });
    score += tr * 6;
    // 3) 과열·침체
    const r = I.rsi[i];
    let rp = 0;
    if (r < 30) rp = 12; else if (r < 40) rp = 5; else if (r > 75) rp = -12; else if (r > 68) rp = -5;
    parts.push({ label: `RSI ${r.toFixed(0)} (${r < 30 ? "과매도" : r < 40 ? "침체 근접" : r > 70 ? "과매수" : r > 65 ? "과열 근접" : "중립"})`, pts: rp });
    score += rp;
    const bbPos = (c - I.bbL[i]) / (I.bbU[i] - I.bbL[i]);
    const bp = bbPos < 0.1 ? 6 : bbPos > 0.95 ? -6 : 0;
    parts.push({ label: `볼린저 위치 ${(bbPos * 100).toFixed(0)}% (0=하단, 100=상단)`, pts: bp });
    score += bp;
    // 4) 수급 5일 합
    const fs = I.f.slice(-5), is = I.inst.slice(-5);
    if (fs.every(x => x != null)) {
      const f5 = fs.reduce((a, b) => a + b, 0), i5 = is.reduce((a, b) => a + (b ?? 0), 0);
      const fp = (f5 > 0 ? 5 : -5) + (i5 > 0 ? 4 : -4);
      parts.push({ label: `5일 수급: 외국인 ${fmtQty(f5)}, 기관 ${fmtQty(i5)}`, pts: fp });
      score += fp;
    }
    // 5) MACD 히스토그램 방향
    const mh = I.macdHist[i] - I.macdHist[i - 1];
    parts.push({ label: `MACD 히스토그램 ${mh > 0 ? "개선" : "악화"} 중`, pts: mh > 0 ? 3 : -3 });
    score += mh > 0 ? 3 : -3;

    score = Math.max(-100, Math.min(100, Math.round(score)));
    const label = score >= 40 ? "강한 매수 타점" : score >= 15 ? "매수 관심(분할 매수)" : score > -15 ? "관망" : score > -40 ? "매도 관심(비중 축소)" : "강한 매도 타점";
    return { score, label, parts: parts.sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)) };
  }

  function fmtQty(n) {
    const a = Math.abs(n), s = n >= 0 ? "+" : "-";
    return a >= 1e4 ? s + (a / 1e4).toFixed(a >= 1e5 ? 0 : 1) + "만주" : s + a.toLocaleString() + "주";
  }

  function analyze(candles) {
    const I = indicators(candles);
    const events = runSignals(candles, I);
    const card = scorecard(events);
    return { I, events, card, levels: levels(I, candles), verdict: verdict(I, events, card) };
  }

  // ---------- 장중(당일) 단타 타점 ----------
  // minutes: [[HHMM, o, h, l, c, v], ...] 1분봉, prev: 전일 일봉 {h,l,c}, dayAtr: 일봉 ATR
  function intraday(minutes, prev, dayAtr, price) {
    if (!minutes || !minutes.length) return null;
    let pv = 0, vv = 0;
    const vwap = minutes.map(m => { const tp = (m[2] + m[3] + m[4]) / 3; pv += tp * m[5]; vv += m[5]; return vv ? pv / vv : tp; });
    const p = price || minutes[minutes.length - 1][4];
    const dayH = Math.max(...minutes.map(m => m[2]), p), dayL = Math.min(...minutes.map(m => m[3]), p);
    const open = minutes[0][1];
    const or = minutes.filter(m => m[0] < "0930");
    const orH = or.length ? Math.max(...or.map(m => m[2])) : null, orL = or.length ? Math.min(...or.map(m => m[3])) : null;
    const P = (prev.h + prev.l + prev.c) / 3, rng = prev.h - prev.l;
    const piv = { P, R1: 2 * P - prev.l, S1: 2 * P - prev.h, R2: P + rng, S2: P - rng };
    const vw = vwap[vwap.length - 1], vwPrev = vwap[Math.max(0, vwap.length - 16)];
    const levels = [
      { price: vw, label: "VWAP(당일 평균단가)" }, { price: open, label: "시가" },
      { price: prev.c, label: "전일 종가" }, { price: prev.h, label: "전일 고가" }, { price: prev.l, label: "전일 저가" },
      { price: piv.P, label: "피봇 P" }, { price: piv.R1, label: "피봇 R1" }, { price: piv.R2, label: "피봇 R2" },
      { price: piv.S1, label: "피봇 S1" }, { price: piv.S2, label: "피봇 S2" },
      { price: dayH, label: "당일 고가" }, { price: dayL, label: "당일 저가" },
    ];
    if (orH != null && minutes.length > 30) levels.push({ price: orH, label: "30분 시초 고가" }, { price: orL, label: "30분 시초 저가" });
    levels.forEach(x => x.price = Math.round(x.price));
    const tick = Math.max(1, p * 0.0015);
    const below = levels.filter(x => x.price < p - tick).sort((a, b) => b.price - a.price);
    const above = levels.filter(x => x.price > p + tick).sort((a, b) => a.price - b.price);
    const bull = p > vw && vw >= vwPrev;
    const bear = p < vw && vw <= vwPrev;
    // 매수가: 상승 우위면 바로 아래 지지(눌림), 하락 우위면 한 단계 더 아래(반등 대기)
    const buyLv = (bull ? below[0] : below[1] || below[0]) || { price: Math.round(p - 0.3 * dayAtr), label: "ATR 0.3배 아래" };
    const nextSup = levels.filter(x => x.price < buyLv.price - tick).sort((a, b) => b.price - a.price)[0];
    let stop = nextSup ? nextSup.price - 0.1 * dayAtr : buyLv.price - 0.4 * dayAtr;
    stop = Math.round(Math.max(stop, buyLv.price - 0.45 * dayAtr));
    if (stop >= buyLv.price) stop = Math.round(buyLv.price - 0.25 * dayAtr);
    const sellLv = levels.filter(x => x.price > Math.max(p + tick, buyLv.price + 0.2 * dayAtr)).sort((a, b) => a.price - b.price)[0]
      || { price: Math.round(Math.max(p, buyLv.price) + 0.5 * dayAtr), label: "ATR 0.5배 위" };
    return {
      vwap, vw, price: p, dayH, dayL, open, orH, orL, piv, levels,
      bias: bull ? "상승 우위 (VWAP 위, VWAP 상승)" : bear ? "하락 우위 (VWAP 아래, VWAP 하락)" : "방향 탐색 중",
      biasSide: bull ? 1 : bear ? -1 : 0,
      buy: buyLv, sell: sellLv, stop,
      rr: (sellLv.price - buyLv.price) / Math.max(1, buyLv.price - stop),
      supports: below.slice(0, 4), resist: above.slice(0, 4),
    };
  }

  const api = { analyze, intraday, indicators, STRATEGIES, HORIZON, fmtQty, sma, ema, rsi };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.StockEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
