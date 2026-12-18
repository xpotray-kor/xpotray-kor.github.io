// 접속 진단: 이 서버(Vercel 함수 등)에서 스피드옥션에 실제로 연결되는지 확인
const net = require('net');
const { resolveHost } = require('./dnsproxy');

const tcp = (host, port, ms = 8000) => new Promise(resolve => {
  const t0 = Date.now();
  const s = net.connect({ host, port });
  const done = (ok, why) => { s.destroy(); resolve({ ok, ms: Date.now() - t0, why }); };
  s.setTimeout(ms, () => done(false, `시간 초과(${ms / 1000}초)`));
  s.on('connect', () => done(true, '연결됨'));
  s.on('error', e => done(false, e.code || e.message));
});

async function httpGet(url, ms = 10000) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(ms) });
    return { ok: true, ms: Date.now() - t0, why: `HTTP ${r.status}` };
  } catch (e) { return { ok: false, ms: Date.now() - t0, why: (e.cause && (e.cause.code || e.cause.message)) || e.message }; }
}

async function runCheck() {
  const out = { time: new Date().toISOString(), region: process.env.VERCEL_REGION || '(Vercel 아님)', rows: [] };
  try {
    const j = await (await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(5000) })).json();
    out.ip = `${j.ip} · ${j.org || ''} · ${[j.city, j.country].filter(Boolean).join(', ')}`;
  } catch (e) { out.ip = '확인 실패: ' + e.message; }
  const targets = [
    ['www.speedauction.co.kr', [443, 80]],
    ['deunggi.speedauction.co.kr', [443]],
    ['www.google.com', [443]],
  ];
  await Promise.all(targets.map(async ([host, ports]) => {
    let ip;
    try { ip = await resolveHost(host); } catch (e) { out.rows.push({ host, step: 'DNS', ok: false, why: e.message }); return; }
    out.rows.push({ host, step: 'DNS', ok: true, why: ip });
    for (const port of ports) out.rows.push({ host, step: `TCP ${port}`, ...(await tcp(ip, port)) });
  }));
  out.rows.push({ host: 'www.speedauction.co.kr', step: 'HTTPS 요청', ...(await httpGet('https://www.speedauction.co.kr/')) });
  out.rows.push({ host: 'www.google.com', step: 'HTTPS 요청', ...(await httpGet('https://www.google.com/')) });
  const order = t => targets.findIndex(x => x[0] === t);
  out.rows.sort((a, b) => order(a.host) - order(b.host));
  const sa = out.rows.filter(r => /speedauction/.test(r.host) && r.step !== 'DNS');
  out.verdict = sa.every(r => r.ok) ? '스피드옥션에 연결됩니다.'
    : out.rows.some(r => r.host === 'www.google.com' && r.step !== 'DNS' && r.ok) ? '구글은 연결되는데 스피드옥션만 안 됩니다. 스피드옥션이 이 서버의 IP를 막는 것으로 보입니다.'
    : '바깥 인터넷 연결 자체가 안 됩니다.';
  return out;
}

module.exports = { runCheck };
