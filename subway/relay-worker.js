// 씐나게 지하철 전용 중계 (Cloudflare Workers 무료 플랜용)
// 서울시 실시간 지하철 API는 http만 지원해서 https 앱에서 바로 부를 수 없다. 이 워커가 대신 불러 준다.
// 설정: 워커 환경변수(Secret) SEOUL_KEY 에 실시간 지하철 인증키를 넣으면 앱에는 키를 안 넣어도 된다.
// 앱 설정 > 전용 중계 주소 에 https://<워커이름>.<계정>.workers.dev 를 넣는다.
export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,OPTIONS' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const u = new URL(req.url);
    const m = u.pathname.match(/^\/(realtimeStationArrival|realtimePosition)\/(\d+)\/(\d+)\/([^/]+)$/);
    if (!m) return new Response('not found', { status: 404, headers: cors });
    const key = env.SEOUL_KEY || u.searchParams.get('key') || 'sample';
    const api = `http://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(key)}/json/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
    const r = await fetch(api, { cf: { cacheTtl: 10, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
};
