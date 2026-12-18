// 서버리스(Vercel)에서 스피드옥션 주소를 못 찾는 문제 대응.
// 스피드옥션 도메인은 네임서버 설정이 불완전해서(NS 하나가 'win-ubopbs8k9h2.' 같은 잘못된 이름)
// 클라우드 서버의 기본 DNS가 주소를 못 찾는 경우가 있습니다.
// 그래서 크롬의 모든 연결을 이 프로세스 안의 작은 프록시(127.0.0.1 전용)로 보내고,
// 프록시가 주소를 찾아(기본 DNS → 구글·클라우드플레어 DNS → DNS over HTTPS 순) 직접 연결합니다.
const http = require('http');
const net = require('net');
const dns = require('dns').promises;

let started = null;
let lastError = '';
const cache = new Map(); // host → { ip, until }

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function resolveHost(host) {
  if (net.isIP(host)) return host;
  const hit = cache.get(host);
  if (hit && hit.until > Date.now()) return hit.ip;
  const tries = [];
  const steps = [
    ['기본 DNS', async () => (await withTimeout(dns.lookup(host, { family: 4 }), 4000)).address],
    ['8.8.8.8/1.1.1.1', async () => { const r = new dns.Resolver({ timeout: 3000, tries: 1 }); r.setServers(['8.8.8.8', '1.1.1.1']); return (await withTimeout(r.resolve4(host), 7000))[0]; }],
    ...['https://dns.google/resolve', 'https://cloudflare-dns.com/dns-query'].map(u => [u.split('/')[2], async () => {
      const r = await fetch(`${u}?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
      const a = ((await r.json()).Answer || []).find(x => x.type === 1);
      if (!a) throw new Error('응답 없음');
      return a.data;
    }]),
  ];
  for (const [name, fn] of steps) {
    try {
      const ip = await fn();
      if (ip) { cache.set(host, { ip, until: Date.now() + 10 * 60 * 1000 }); if (tries.length) console.log(`[dnsproxy] ${host} → ${ip} (${name}, 앞 단계 실패: ${tries.join('; ')})`); return ip; }
    } catch (e) { tries.push(`${name}: ${e.code || e.message}`); }
  }
  throw new Error(`${host} 주소를 찾지 못함 (${tries.join('; ')})`);
}

function fail(msg) { lastError = msg; console.error('[dnsproxy] ' + msg); }

function startDnsProxy() {
  return (started ||= new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      // 일반 http:// 요청 (크롬이 전체 주소를 보냄)
      let target;
      try { target = new URL(req.url); } catch (e) { res.writeHead(400); return res.end(); }
      if (target.protocol !== 'http:') { res.writeHead(400); return res.end(); }
      let ip;
      try { ip = await resolveHost(target.hostname); } catch (e) { fail(e.message); res.writeHead(502); return res.end(); }
      const headers = { ...req.headers };
      delete headers['proxy-connection'];
      const up = http.request({ host: ip, port: target.port || 80, method: req.method, path: target.pathname + target.search, headers }, r => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      up.on('error', e => { fail(`${target.host} 연결 실패: ${e.code || e.message}`); if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(up);
    });
    // https:// 요청: CONNECT 터널 (내용은 암호화된 채로 그대로 전달)
    server.on('connect', async (req, client, head) => {
      client.on('error', () => client.destroy());
      const [host, port] = req.url.split(/:(?=\d+$)/);
      let ip;
      try { ip = await resolveHost(host); }
      catch (e) { fail(e.message); return client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); }
      const up = net.connect({ host: ip, port: Number(port) || 443, timeout: 15000 }, () => {
        up.setTimeout(0);
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head && head.length) up.write(head);
        up.pipe(client); client.pipe(up);
      });
      up.on('timeout', () => up.destroy(Object.assign(new Error('연결 시간 초과'), { code: 'ETIMEDOUT' })));
      up.on('error', e => { fail(`${host}(${ip}):${port} 연결 실패: ${e.code || e.message}`); if (client.writable) client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); });
      client.on('close', () => up.destroy());
    });
    server.on('error', e => { started = null; reject(e); });
    server.listen(0, '127.0.0.1', () => {
      server.unref();
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  }));
}

// 크롬 오류(ERR_TUNNEL_CONNECTION_FAILED 등)에 프록시가 본 실제 원인을 붙여 줌
const proxyError = () => lastError;

module.exports = { startDnsProxy, resolveHost, proxyError };
