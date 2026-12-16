// 장중 타점 알림: live.json + 일봉으로 단타·스윙 타점을 계산하고, 새로 생긴 이벤트만 ntfy로 푸시한다.
// 사용: NTFY_TOPIC=... node scripts/alert.js <live.json> <상태파일>
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const E = require(path.join(root, "stock", "engine.js"));
const [livePath, statePath] = process.argv.slice(2);
const TOPIC = process.env.NTFY_TOPIC;
const fmt = n => Math.round(n).toLocaleString("ko-KR");

function check(live, st) {
  const events = [];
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
    const s = st[key] = st[key] || { fired: {} };
    const p = L.price, band = x => Math.round(x / (p * 0.005));
    const fire = (id, title, msg, tags) => {
      if (s.fired[id]) return;
      s.fired[id] = live.updated;
      events.push({ title: `${L.name} ${title}`, msg, tags });
    };
    if (R && L.status === "OPEN") {
      if (p <= R.buy.price * 1.003 && p > R.stop)
        fire(`buy@${band(R.buy.price)}`, `매수가 도달 ${fmt(p)}`, `매수 ${fmt(R.buy.price)} (${R.buy.label})\n목표 ${fmt(R.sell.price)} · 손절 ${fmt(R.stop)} · 손익비 ${R.rr.toFixed(2)}\n${R.bias}`, "red_circle");
      if (s.sell && p >= s.sell * 0.998)
        fire(`sell@${band(s.sell)}`, `매도가 도달 ${fmt(p)}`, `목표가 ${fmt(s.sell)} 도달. 분할 매도를 검토하세요.`, "large_blue_circle");
      if (s.stop && p <= s.stop)
        fire(`stop@${band(s.stop)}`, `손절가 이탈 ${fmt(p)}`, `손절가 ${fmt(s.stop)} 이탈. 원칙대로 정리를 검토하세요.`, "warning");
      s.sell = R.sell.price; s.stop = R.stop;
    }
    const v = an.verdict.label;
    if (s.verdict && s.verdict !== v) fire(`v:${v}`, `스윙 판단 변경`, `${s.verdict} → ${v} (${an.verdict.score}점) · 현재가 ${fmt(p)}`, "chart_with_upwards_trend");
    s.verdict = v;
    an.events.filter(e => e.t === L.day.t).forEach(e =>
      fire(`sig:${e.sid}:${e.side}`, `${e.side === "buy" ? "매수" : "매도"} 신호`, `${e.name}: ${e.note} · 현재가 ${fmt(p)}`, e.side === "buy" ? "red_circle" : "large_blue_circle"));
  }
  return events;
}

async function main() {
  const live = JSON.parse(fs.readFileSync(livePath, "utf8"));
  let st = {};
  try { st = JSON.parse(fs.readFileSync(statePath, "utf8")); } catch (e) { /* 처음 */ }
  const firstRun = !Object.keys(st).some(k => k.endsWith(Object.values(live.stocks)[0]?.day?.t));
  const events = check(live, st);
  const today = Object.values(live.stocks)[0]?.day?.t;
  for (const k of Object.keys(st)) if (today && !k.endsWith(today)) delete st[k];
  fs.writeFileSync(statePath, JSON.stringify(st));
  for (const ev of events) {
    console.log("ALERT", ev.title, "|", ev.msg.replace(/\n/g, " / "));
    if (!TOPIC) continue;
    await fetch(`https://ntfy.sh/${TOPIC}`, {
      method: "POST",
      headers: { Title: encodeURIComponent(ev.title), Tags: ev.tags, Click: "https://xpotray-kor.github.io/stock/", "X-Priority": ev.tags === "warning" ? "5" : "4", "Content-Type": "text/plain; charset=utf-8" },
      body: ev.msg + "\n(투자 판단 참고용)",
    }).catch(e => console.error("ntfy 실패", e.message));
  }
  if (firstRun) console.log("오늘 첫 점검: 기준값 저장");
}
main();
