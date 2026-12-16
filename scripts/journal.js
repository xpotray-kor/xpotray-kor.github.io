// 장중 신호 일지: live.json + 일봉으로 단타·스윙 타점을 계산하고, 새로 생긴 매수·매도·손절 신호를 시간과 함께 기록한다.
// 기록은 상태 파일에 쌓이고, 화면이 한 번에 받도록 live.json 안에도 journal 로 넣는다.
// 사용: node scripts/journal.js <live.json> <상태파일>
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const E = require(path.join(root, "stock", "engine.js"));
const [livePath, statePath] = process.argv.slice(2);
const KEEP = 400; // 일지 최대 보관 건수

function check(live, st) {
  for (const code of Object.keys(live.stocks)) {
    const L = live.stocks[code];
    if (!L || !L.day || !L.minutes || !L.minutes.length) continue;
    const base = JSON.parse(fs.readFileSync(path.join(root, "stock", "data", `${code}.json`), "utf8"));
    const cs = base.candles.slice(), last = cs[cs.length - 1];
    if (last.t === L.day.t) cs[cs.length - 1] = { ...L.day, f: last.f, i: last.i };
    else if (last.t < L.day.t) cs.push(L.day);
    const an = E.analyze(cs);
    const idx = cs.findIndex(c => c.t === L.day.t);
    const R = E.intraday(L.minutes, cs[idx - 1], an.levels.atr, L.price);
    const key = code + ":" + L.day.t;
    const s = st.days[key] = st.days[key] || { fired: {} };
    const p = L.price, band = x => Math.round(x / (p * 0.005));
    const log = (id, kind, what, level) => {
      if (s.fired[id]) return;
      s.fired[id] = live.updated;
      st.journal.push({ at: live.updated.slice(0, 16), code, name: L.name, kind, what, price: Math.round(p), level: level && Math.round(level) });
    };
    if (R && L.status === "OPEN") {
      if (p <= R.buy.price * 1.003 && p > R.stop) log(`buy@${band(R.buy.price)}`, "buy", `단타 매수가 도달 (${R.buy.label})`, R.buy.price);
      if (s.sell && p >= s.sell * 0.998) log(`sell@${band(s.sell)}`, "sell", "단타 매도가(목표) 도달", s.sell);
      if (s.stop && p <= s.stop) log(`stop@${band(s.stop)}`, "stop", "단타 손절가 이탈", s.stop);
      s.sell = R.sell.price; s.stop = R.stop;
      // 스윙 손절가 이탈
      if (p <= an.levels.stop) log(`swingstop@${band(an.levels.stop)}`, "stop", "스윙 손절가 이탈", an.levels.stop);
    }
    // 일봉 기법 신호(장중 현재가 기준으로 오늘 새로 뜬 것)
    if (L.status === "OPEN") an.events.filter(e => e.t === L.day.t).forEach(e =>
      log(`sig:${e.sid}:${e.side}`, e.side, `스윙 ${e.side === "buy" ? "매수" : "매도"} 신호: ${e.name}`));
  }
}

const live = JSON.parse(fs.readFileSync(livePath, "utf8"));
let st = { days: {}, journal: [] };
try { st = { ...st, ...JSON.parse(fs.readFileSync(statePath, "utf8")) }; } catch (e) { /* 처음 */ }
const before = st.journal.length;
check(live, st);
const today = Object.values(live.stocks)[0]?.day?.t;
for (const k of Object.keys(st.days)) if (today && !k.endsWith(today)) delete st.days[k];
st.journal = st.journal.slice(-KEEP);
fs.writeFileSync(statePath, JSON.stringify(st));
live.journal = st.journal;
fs.writeFileSync(livePath, JSON.stringify(live));
st.journal.slice(before).forEach(j => console.log("일지", j.at, j.name, j.what, j.price));
