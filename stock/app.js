/* 매매 타점 레이더 화면. 데이터(data/*.json) → StockEngine.analyze → 화면·차트 */
(function () {
  "use strict";
  const E = window.StockEngine;
  const $ = id => document.getElementById(id);
  const won = n => Math.round(n).toLocaleString("ko-KR") + "원";
  const pct = (x, d = 1) => (x >= 0 ? "+" : "") + (x * 100).toFixed(d) + "%";
  const UP = "#f04452", DOWN = "#3d8bfd";
  const SHORT = { pullback: "눌림", basebar: "기준봉", squeeze: "스퀴즈", divergence: "다이버", macd: "MACD", stoch: "스토캐", ichimoku: "구름", flow: "수급", breakout: "돌파" };

  const state = { code: "005930", range: 125, sub: "flow", cache: {}, charts: [], live: null, liveKey: "" };
  const REPO = "xpotray-kor/xpotray-kor.github.io";
  const LIVE_SOURCES = [
    // GitHub API는 캐시가 없어 가장 빠르다(IP당 시간 60회). 막히면 5분 캐시가 있는 raw 주소로.
    { url: `https://api.github.com/repos/${REPO}/contents/live.json?ref=live-data`, headers: { Accept: "application/vnd.github.raw+json" } },
    { url: `https://raw.githubusercontent.com/${REPO}/live-data/live.json`, headers: {} },
  ];

  async function load(code) {
    if (!state.cache[code]) {
      const res = await fetch(`data/${code}.json?v=${Date.now().toString().slice(0, -5)}`);
      if (!res.ok) throw new Error(`데이터를 받지 못했습니다 (${res.status})`);
      state.cache[code] = { base: await res.json() };
    }
    const entry = state.cache[code], L = state.live && state.live.stocks[code];
    const key = L && L.day ? state.live.updated : "base";
    if (entry.key !== key) {
      // 실시간 당일 봉을 일봉 끝에 붙이거나(새 날) 바꿔 끼운다(같은 날)
      const candles = entry.base.candles.slice();
      if (L && L.day) {
        const last = candles[candles.length - 1];
        const bar = { ...L.day, ...(last.t === L.day.t ? { f: last.f, i: last.i } : {}) };
        if (last.t === L.day.t) candles[candles.length - 1] = bar;
        else if (last.t < L.day.t) candles.push(bar);
      }
      entry.doc = { ...entry.base, candles };
      entry.an = E.analyze(candles);
      entry.key = key;
    }
    return entry;
  }

  async function fetchLive() {
    for (const src of LIVE_SOURCES) {
      try {
        const res = await fetch(src.url, { headers: src.headers, cache: "no-store" });
        if (!res.ok) continue;
        const live = await res.json();
        if (live && live.stocks) return live;
      } catch (e) { /* 다음 소스 */ }
    }
    return null;
  }

  function kstNow() {
    const d = new Date(Date.now() + 9 * 3600e3);
    return { day: d.getUTCDay(), hm: d.getUTCHours() * 100 + d.getUTCMinutes() };
  }
  const marketOpen = () => { const k = kstNow(); return k.day >= 1 && k.day <= 5 && k.hm >= 855 && k.hm <= 1545; };

  async function pollLive() {
    const live = await fetchLive();
    if (live && live.updated !== state.liveKey) {
      state.live = live; state.liveKey = live.updated;
      render();
    }
    clearTimeout(state.pollTimer);
    state.pollTimer = setTimeout(pollLive, marketOpen() ? 75e3 : 10 * 60e3);
  }

  async function render() {
    let data;
    try { data = await load(state.code); }
    catch (e) { $("loading").hidden = false; $("loading").textContent = e.message; return; }
    $("loading").hidden = true;
    ["hero", "plan", "swing-title", "reasons-panel", "chart-panel", "score-panel", "recent-panel"].forEach(id => $(id).hidden = false);
    const { doc, an } = data;
    renderHero(doc, an);
    renderLive(doc, an);
    renderPlan(doc, an);
    renderReasons(an);
    renderChart(doc, an);
    renderScore(doc, an);
    renderRecent(doc, an);
    renderJournal();
  }

  function renderHero(doc, an) {
    const cs = doc.candles, last = cs[cs.length - 1], prev = cs[cs.length - 2];
    const chg = last.c - prev.c, r = chg / prev.c;
    $("q-name").textContent = `${doc.name} (${doc.code})`;
    $("q-price").textContent = won(last.c);
    $("q-chg").textContent = `${chg >= 0 ? "▲" : "▼"} ${Math.abs(chg).toLocaleString()} (${pct(r, 2)})`;
    $("q-chg").className = chg >= 0 ? "up" : "down";
    const L = state.live && state.live.stocks[doc.code];
    if (L && L.day && L.day.t === last.t) {
      $("q-chg").textContent = `${L.chg >= 0 ? "▲" : "▼"} ${Math.abs(L.chg).toLocaleString()} (${L.rate >= 0 ? "+" : ""}${L.rate.toFixed(2)}%)`;
      $("q-chg").className = L.chg >= 0 ? "up" : "down";
      $("q-date").textContent = L.status === "OPEN" ? `실시간 · ${state.live.updated.slice(11, 16)} 기준` : `${last.t} 장 마감 · 마지막 확인 ${state.live.updated.slice(5, 16)}`;
    } else $("q-date").textContent = `${last.t} 종가 기준 · 데이터 갱신 ${doc.updated}`;
    const v = an.verdict;
    $("gauge-needle").style.left = (v.score + 100) / 2 + "%";
    $("v-label").textContent = v.label;
    $("v-label").className = v.score >= 15 ? "up" : v.score <= -15 ? "down" : "";
    $("v-score").textContent = `종합 점수 ${v.score > 0 ? "+" : ""}${v.score} / 100`;
  }

  function renderLive(doc, an) {
    const L = state.live && state.live.stocks[doc.code];
    const cs = doc.candles, n = cs.length;
    if (!L || !L.minutes || !L.minutes.length || !L.day) { $("live-panel").hidden = true; return; }
    const idx = cs.findIndex(c => c.t === L.day.t);
    const prev = cs[(idx > 0 ? idx : n) - 1];
    const R = E.intraday(L.minutes, prev, an.levels.atr, L.price);
    if (!R) { $("live-panel").hidden = true; return; }
    $("live-panel").hidden = false;
    const open = L.status === "OPEN";
    $("live-badge").textContent = open ? `실시간 ${state.live.updated.slice(11, 16)}` : `장 마감 · ${L.day.t.slice(5)} 기준`;
    $("live-badge").className = "live-badge" + (open ? " on" : "");
    $("live-bias").textContent = `현재가 ${won(R.price)} · VWAP ${won(R.vw)} · ${R.bias}`
      + (open ? "" : " · 다음 장 시작 전에는 직전 거래일 기준으로 보여 드립니다");
    const d = x => `<small class="muted">${pct(x / R.price - 1)}</small>`;
    $("l-buy").innerHTML = `${R.buy.price.toLocaleString()} ${d(R.buy.price)}`;
    $("l-buy-why").textContent = (R.biasSide > 0 ? "눌림 매수: " : R.biasSide < 0 ? "반등 대기: " : "지지 확인: ") + R.buy.label;
    $("l-sell").innerHTML = `${R.sell.price.toLocaleString()} ${d(R.sell.price)}`;
    $("l-sell-why").textContent = "저항: " + R.sell.label;
    $("l-stop").innerHTML = `${R.stop.toLocaleString()} ${d(R.stop)}`;
    $("l-rr").textContent = `손익비 ${R.rr.toFixed(2)} · ${R.rr >= 2 ? "유리" : R.rr >= 1 ? "보통" : "불리, 진입 보류 권장"}`;
    const all = R.levels.concat([{ price: Math.round(R.price), label: "▶ 현재가", now: true }]).sort((a, b) => b.price - a.price);
    $("l-levels").innerHTML = all.map(x => `<li class="${x.now ? "now" : ""}"><span>${x.label}</span><b>${x.price.toLocaleString()}</b></li>`).join("");

    // 1분봉 차트
    if (state.liveChart) { state.liveChart.remove(); state.liveChart = null; }
    const el = $("chart-live"), LW = window.LightweightCharts;
    const ch = LW.createChart(el, { ...baseOpts(el.clientHeight), width: el.clientWidth });
    ch.applyOptions({ timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#263040" } });
    state.liveChart = ch;
    const [Y, M, D] = L.day.t.split("-").map(Number);
    const ts = hhmm => Date.UTC(Y, M - 1, D, +hhmm.slice(0, 2), +hhmm.slice(2)) / 1000; // KST 시각을 그대로 표시
    const cd = ch.addCandlestickSeries({
      upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN,
      // 손절·목표선이 화면 밖으로 나가지 않게 세로 범위에 포함
      autoscaleInfoProvider: orig => {
        const r = orig(); if (!r) return r;
        r.priceRange.minValue = Math.min(r.priceRange.minValue, R.stop, R.buy.price);
        r.priceRange.maxValue = Math.max(r.priceRange.maxValue, R.sell.price);
        return r;
      },
    });
    cd.setData(L.minutes.map(m => ({ time: ts(m[0]), open: m[1], high: m[2], low: m[3], close: m[4] })));
    const vw = ch.addLineSeries({ color: "#e2c044", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    vw.setData(L.minutes.map((m, k) => ({ time: ts(m[0]), value: R.vwap[k] })));
    cd.createPriceLine({ price: R.buy.price, color: UP, lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "매수" });
    cd.createPriceLine({ price: R.sell.price, color: DOWN, lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "매도" });
    cd.createPriceLine({ price: R.stop, color: "#f5a524", lineStyle: 1, lineWidth: 1, axisLabelVisible: true, title: "손절" });
    ch.timeScale().fitContent();
  }

  function lvlList(el, arr, c) {
    el.innerHTML = arr.map(x => `<li><span>${x.label}</span><b>${x.price.toLocaleString()} <small class="muted">${pct(x.price / c - 1)}</small></b></li>`).join("")
      || `<li><span>가까운 지지·저항이 없습니다</span></li>`;
  }

  function renderPlan(doc, an) {
    const c = doc.candles[doc.candles.length - 1].c, L = an.levels, s = an.verdict.score;
    const s1 = L.supports[0], s2 = L.supports[1];
    let buy;
    if (s >= 15) buy = `현재가 ~ ${s1 ? s1.price.toLocaleString() : won(c - L.atr)} 분할 매수`;
    else if (s > -15) buy = s1 ? `${s1.price.toLocaleString()} 지지 확인 시 1차 매수` : "지지 확인 전 대기";
    else buy = s2 ? `보류 · ${s2.price.toLocaleString()} 부근 지지 확인 후` : s1 ? `보류 · ${s1.price.toLocaleString()} 지지 확인 후` : "매수 보류";
    $("p-buy").textContent = buy;
    lvlList($("p-supports"), L.supports, c);

    $("p-sell").textContent = s <= -15
      ? `반등 시 ${L.t1.toLocaleString()} 부근 비중 축소`
      : `1차 ${L.t1.toLocaleString()} · 2차 ${L.t2.toLocaleString()}`;
    lvlList($("p-resist"), L.resist, c);

    $("p-stop").textContent = `${L.stop.toLocaleString()} (${pct(L.stop / c - 1)})`;
    const rr = L.rr;
    $("p-risk").innerHTML = [
      ["기준", "1차 지지선 - ATR 0.5배"],
      ["ATR(하루 평균 변동폭)", `${Math.round(L.atr).toLocaleString()} (${(L.atr / c * 100).toFixed(1)}%)`],
      ["손익비 (1차 목표 / 손절폭)", `${rr.toFixed(2)} ${rr >= 2 ? "· 유리" : rr >= 1 ? "· 보통" : "· 불리"}`],
    ].map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join("");
  }

  function renderReasons(an) {
    $("reasons").innerHTML = an.verdict.parts.map(p => {
      const cls = p.pts > 0.5 ? "up" : p.pts < -0.5 ? "down" : "muted";
      return `<li><span class="pts ${cls}">${p.pts > 0 ? "+" : ""}${Math.round(p.pts)}</span><span>${p.label}</span></li>`;
    }).join("");
  }

  // ---------- 차트 ----------
  function baseOpts(height) {
    return {
      height, layout: { background: { color: "transparent" }, textColor: "#8b98a9", fontFamily: "Pretendard Variable, sans-serif" },
      grid: { vertLines: { color: "#1c2430" }, horzLines: { color: "#1c2430" } },
      rightPriceScale: { borderColor: "#263040" }, timeScale: { borderColor: "#263040", rightOffset: 3 },
      crosshair: { mode: 0 }, localization: { locale: "ko-KR", priceFormatter: p => Math.round(p).toLocaleString() },
    };
  }

  function renderChart(doc, an) {
    if (state.ro) state.ro.disconnect();
    state.charts.forEach(ch => ch.remove());
    state.charts = [];
    const LW = window.LightweightCharts, cs = doc.candles, I = an.I;
    const mainEl = $("chart-main"), subEl = $("chart-sub");
    const main = LW.createChart(mainEl, { ...baseOpts(mainEl.clientHeight), width: mainEl.clientWidth });
    const sub = LW.createChart(subEl, { ...baseOpts(subEl.clientHeight), width: subEl.clientWidth });
    state.charts.push(main, sub);

    const candle = main.addCandlestickSeries({ upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN });
    candle.setData(cs.map(x => ({ time: x.t, open: x.o, high: x.h, low: x.l, close: x.c })));
    const vol = main.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    main.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(cs.map(x => ({ time: x.t, value: x.v, color: x.c >= x.o ? "rgba(240,68,82,.35)" : "rgba(61,139,253,.35)" })));
    candle.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } });

    const line = (arr, color, width = 1, style = 0) => {
      const s = main.addLineSeries({ color, lineWidth: width, lineStyle: style, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      s.setData(cs.map((x, i) => arr[i] == null ? { time: x.t } : { time: x.t, value: arr[i] }));
      return s;
    };
    const groups = {
      ma: [line(I.ma5, "#e2c044"), line(I.ma20, "#ff8a3d", 2), line(I.ma60, "#3fd07f", 2), line(I.ma120, "#b18cff", 2)],
      bb: [line(I.bbU, "rgba(160,170,190,.7)", 1, 2), line(I.bbL, "rgba(160,170,190,.7)", 1, 2)],
      cloud: [line(I.cloudA, "rgba(240,68,82,.55)", 1), line(I.cloudB, "rgba(61,139,253,.55)", 1)],
    };
    const applyToggles = () => {
      groups.ma.forEach(s => s.applyOptions({ visible: $("t-ma").checked }));
      groups.bb.forEach(s => s.applyOptions({ visible: $("t-bb").checked }));
      groups.cloud.forEach(s => s.applyOptions({ visible: $("t-cloud").checked }));
      candle.setMarkers($("t-sig").checked ? an.events.map(e => ({
        time: e.t, position: e.side === "buy" ? "belowBar" : "aboveBar", color: e.side === "buy" ? UP : DOWN,
        shape: e.side === "buy" ? "arrowUp" : "arrowDown", text: SHORT[e.sid],
      })) : []);
    };
    ["t-ma", "t-bb", "t-cloud", "t-sig"].forEach(id => $(id).onchange = applyToggles);
    applyToggles();

    // 지지·저항·손절 가격선
    const L = an.levels;
    if (L.supports[0]) candle.createPriceLine({ price: L.supports[0].price, color: UP, lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "1차 지지" });
    candle.createPriceLine({ price: L.t1, color: DOWN, lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "1차 목표" });
    candle.createPriceLine({ price: L.stop, color: "#f5a524", lineStyle: 1, lineWidth: 1, axisLabelVisible: true, title: "손절" });

    // 보조 차트
    const whitespace = (arr, fn) => cs.map((x, i) => arr[i] == null ? { time: x.t } : { time: x.t, ...fn(arr[i], i) });
    const subLine = (arr, color, w = 2) => { const s = sub.addLineSeries({ color, lineWidth: w, priceLineVisible: false, lastValueVisible: false }); s.setData(whitespace(arr, v => ({ value: v }))); return s; };
    if (state.sub === "flow") {
      const f = sub.addHistogramSeries({ color: "#ff8a3d", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
      const ins = sub.addHistogramSeries({ color: "#3fd07f", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
      f.setData(whitespace(I.f, v => ({ value: v })));
      ins.setData(whitespace(I.inst, v => ({ value: v })));
    } else if (state.sub === "rsi") {
      const s = subLine(I.rsi, "#b18cff");
      [70, 30].forEach(p => s.createPriceLine({ price: p, color: "#3a4a63", lineStyle: 2, lineWidth: 1, axisLabelVisible: false }));
    } else if (state.sub === "macd") {
      const h = sub.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
      h.setData(whitespace(I.macdHist, v => ({ value: v, color: v >= 0 ? "rgba(240,68,82,.6)" : "rgba(61,139,253,.6)" })));
      subLine(I.macd, "#ff8a3d"); subLine(I.macdSig, "#8b98a9", 1);
    } else {
      const s = subLine(I.stK, "#ff8a3d"); subLine(I.stD, "#8b98a9", 1);
      [80, 20].forEach(p => s.createPriceLine({ price: p, color: "#3a4a63", lineStyle: 2, lineWidth: 1, axisLabelVisible: false }));
    }

    // 두 차트 스크롤·확대 동기화
    let syncing = false;
    const link = (a, b) => a.timeScale().subscribeVisibleLogicalRangeChange(r => {
      if (syncing || !r) return; syncing = true; b.timeScale().setVisibleLogicalRange(r); syncing = false;
    });
    link(main, sub); link(sub, main);
    const n = cs.length;
    main.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - state.range), to: n + 2 });

    // 범례
    const byDate = {};
    an.events.forEach(e => (byDate[e.t] = byDate[e.t] || []).push(e));
    const legend = i => {
      const x = cs[i]; if (!x) return;
      const sig = (byDate[x.t] || []).map(e => `<span class="${e.side === "buy" ? "up" : "down"}">${e.side === "buy" ? "▲" : "▼"} ${e.name}</span>`).join(" ");
      const m = (a, c, label) => a[i] == null ? "" : `<span><i style="background:${c}"></i>${label} ${Math.round(a[i]).toLocaleString()}</span>`;
      $("legend").innerHTML = `<span>${x.t}</span><span>시 ${x.o.toLocaleString()} 고 ${x.h.toLocaleString()} 저 ${x.l.toLocaleString()} 종 <b class="${x.c >= x.o ? "up" : "down"}">${x.c.toLocaleString()}</b></span>`
        + m(I.ma5, "#e2c044", "5") + m(I.ma20, "#ff8a3d", "20") + m(I.ma60, "#3fd07f", "60") + m(I.ma120, "#b18cff", "120")
        + (x.f != null ? `<span>외국인 ${E.fmtQty(x.f)} · 기관 ${E.fmtQty(x.i)}</span>` : "") + sig;
    };
    legend(n - 1);
    main.subscribeCrosshairMove(p => {
      if (!p || p.logical == null) return legend(n - 1);
      legend(Math.max(0, Math.min(n - 1, Math.round(p.logical))));
    });

    state.ro = new ResizeObserver(() => {
      main.applyOptions({ width: mainEl.clientWidth, height: mainEl.clientHeight });
      sub.applyOptions({ width: subEl.clientWidth, height: subEl.clientHeight });
      if (state.liveChart) state.liveChart.applyOptions({ width: $("chart-live").clientWidth });
    });
    state.ro.observe(mainEl);
  }

  function renderScore(doc, an) {
    const cs = doc.candles;
    $("score-sub").textContent = `(${cs[0].t} ~ ${cs[cs.length - 1].t}, 신호 뒤 ${E.HORIZON}거래일 기준)`;
    const cell = st => {
      if (!st.n) return `<td class="num muted">신호 없음</td>`;
      const r = st.rate, cls = r >= 0.6 ? "good" : r < 0.45 ? "bad" : "";
      return `<td class="num"><span class="rate ${cls}">${(r * 100).toFixed(0)}%</span> <span class="muted">(${st.wins}/${st.n})</span><br><span class="muted small">평균 ${pct(st.avg)}</span></td>`;
    };
    $("score-body").innerHTML = E.STRATEGIES.map(s => {
      const last = an.events.filter(e => e.sid === s.id).pop();
      return `<tr><td><details><summary>${s.name}</summary><p>${s.desc}</p></details></td>`
        + cell(an.card[s.id + ":buy"]) + cell(an.card[s.id + ":sell"])
        + `<td class="num">${last ? `<span class="pill ${last.side}">${last.side === "buy" ? "매수" : "매도"}</span><br><span class="muted small">${last.t}</span>` : "-"}</td></tr>`;
    }).join("");
  }

  function renderRecent(doc, an) {
    $("recent-body").innerHTML = an.events.slice(-25).reverse().map(e => `<tr>
      <td class="num">${e.t}</td>
      <td><span class="pill ${e.side}">${e.side === "buy" ? "매수" : "매도"}</span></td>
      <td>${e.name}</td><td class="muted">${e.note}</td>
      <td class="num">${e.price.toLocaleString()}</td>
      <td class="num ${e.fwd == null ? "muted" : e.fwd >= 0 ? "up" : "down"}">${e.fwd == null ? "진행 중" : pct(e.fwd)}</td></tr>`).join("");
  }

  function renderJournal() {
    const all = (state.live && state.live.journal) || [];
    const rows = all.filter(j => state.jf === "all" || j.code === state.jf).slice(-150).reverse();
    if (!rows.length) {
      const who = state.jf === "all" ? "" : state.jf === "005930" ? "삼성전자 " : "SK하이닉스 ";
      $("journal-body").innerHTML = `<tr><td colspan="6" class="muted">아직 기록된 ${who}신호가 없습니다. 장중에 신호가 뜨면 1분 안에 여기 기록됩니다.</td></tr>`;
      return;
    }
    const KIND = { buy: "매수", sell: "매도", stop: "손절" };
    $("journal-body").innerHTML = rows.map(j => `<tr>
      <td class="num">${j.at.slice(5).replace("-", "/")}</td><td>${j.name}</td>
      <td><span class="pill ${j.kind}">${KIND[j.kind] || j.kind}</span></td>
      <td class="muted">${j.what}</td>
      <td class="num">${j.price.toLocaleString()}</td><td class="num muted">${j.level ? j.level.toLocaleString() : "-"}</td></tr>`).join("");
  }

  // ---------- 조작 ----------
  state.jf = "all";
  $("journal-seg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    pressed("journal-seg", b); state.jf = b.dataset.j; renderJournal();
  });
  function pressed(groupId, btn, attr = "aria-pressed") {
    $(groupId).querySelectorAll("button").forEach(b => b.setAttribute(attr, String(b === btn)));
  }
  $("stock-tabs").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    pressed("stock-tabs", b, "aria-selected");
    state.code = b.dataset.code;
    history.replaceState(null, "", "#" + state.code);
    render();
  });
  $("range-seg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    pressed("range-seg", b); state.range = +b.dataset.range;
    const n = state.cache[state.code].doc.candles.length;
    state.charts[0].timeScale().setVisibleLogicalRange({ from: Math.max(0, n - state.range), to: n + 2 });
  });
  $("sub-seg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    pressed("sub-seg", b); state.sub = b.dataset.sub; render();
  });

  const fromHash = location.hash.slice(1);
  if (fromHash === "000660") { state.code = fromHash; pressed("stock-tabs", document.querySelector('[data-code="000660"]'), "aria-selected"); }
  render().then(pollLive);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollLive(); });
})();
