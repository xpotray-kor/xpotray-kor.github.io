// 서버리스(Vercel) 크롬이 도메인 주소를 직접 찾지 못하는 문제(net::ERR_NAME_NOT_RESOLVED) 대응:
// 이 프로세스 안에 작은 프록시를 띄우고 크롬이 모든 요청을 여기로 보내게 합니다.
// 주소 찾기와 연결은 Node가 하므로 크롬의 DNS를 쓰지 않습니다. 127.0.0.1 에만 열립니다.
const http = require('http');
const net = require('net');

let started = null;

function startDnsProxy() {
  return (started ||= new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      // 일반 http:// 요청 (크롬이 전체 주소를 보냄)
      let target;
      try { target = new URL(req.url); } catch (e) { res.writeHead(400); return res.end(); }
      if (target.protocol !== 'http:') { res.writeHead(400); return res.end(); }
      const headers = { ...req.headers };
      delete headers['proxy-connection'];
      const up = http.request({ host: target.hostname, port: target.port || 80, method: req.method, path: target.pathname + target.search, headers }, r => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(up);
    });
    // https:// 요청: CONNECT 터널 (내용은 암호화된 채로 그대로 전달)
    server.on('connect', (req, client, head) => {
      const [host, port] = req.url.split(/:(?=\d+$)/);
      const up = net.connect(Number(port) || 443, host, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head && head.length) up.write(head);
        up.pipe(client); client.pipe(up);
      });
      const close = () => { up.destroy(); client.destroy(); };
      up.on('error', () => { if (client.writable) client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); close(); });
      client.on('error', close);
    });
    server.on('error', e => { started = null; reject(e); });
    server.listen(0, '127.0.0.1', () => {
      server.unref();
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  }));
}

module.exports = { startDnsProxy };
