// 사용법: node run.js <연도> <사건번호> [법원코드] [물건번호] [--out 파일]
// 법원코드가 없고 여러 법원에 같은 번호가 있으면 목록만 보여줍니다.
const fs = require('fs');
const path = require('path');
const { SpeedAuction } = require('./lib/speedauction');
const { parseRegistry } = require('./lib/registry');
const { analyze } = require('./lib/analyze');
const { getTrades, recent } = require('./lib/molit');
const { render } = require('./lib/report');

(async () => {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const out = outIdx >= 0 ? args.splice(outIdx, 2)[1] : null;
  const trIdx = args.indexOf('--trades');
  const tradesFile = trIdx >= 0 ? args.splice(trIdx, 2)[1] : null; // 미리 받아 둔 실거래 JSON {source, years, rows}
  const [year, no, court, obj] = args;
  if (!year || !no) { console.error('사용법: node run.js <연도> <사건번호> [법원코드] [물건번호] [--out 파일]'); process.exit(1); }
  const sa = new SpeedAuction({ id: process.env.SPEEDAUCTION_ID, pw: process.env.SPEEDAUCTION_PW });
  try {
    const list = await sa.search(year, no);
    let hits = list.filter(x => x.no === String(Number(no)) && x.year === String(year));
    if (court) hits = hits.filter(x => x.court === court);
    if (obj) hits = hits.filter(x => x.obj === String(obj));
    if (!hits.length) { console.log(JSON.stringify({ status: 'not_found', list })); return; }
    const courts = [...new Set(hits.map(h => h.court))];
    if (courts.length > 1) { console.log(JSON.stringify({ status: 'choose_court', hits }, null, 1)); return; }
    const target = hits[0];
    const detail = await sa.detail(target.court, target.year, target.no, target.obj);
    const pdfs = await sa.registryPdfs(detail.docs);
    const comps = await sa.comparables(detail.compLinks).catch(() => []);
    const tradeHistory = tradesFile ? (t => ({ ...t, rows: recent(t.rows, t.years || 2) }))(JSON.parse(fs.readFileSync(tradesFile, 'utf8'))) : await getTrades(sa, detail).catch(() => null);
    const registries = [];
    for (const p of pdfs) registries.push({ label: p.label, parsed: await parseRegistry(p.buf) });
    const a = analyze({ detail, registries, listing: target, comps, tradeHistory });
    const html = render(a);
    const file = out || path.join(process.cwd(), `report_${a.caseNo || year + '-' + no}.html`);
    fs.writeFileSync(file, html);
    console.log(JSON.stringify({ status: 'ok', file, caseNo: a.caseNo, court: a.court, others: hits.length > 1 ? hits.map(h => h.obj) : [], private: a.privateMortgages.length, notes: a.notes }, null, 1));
  } finally { await sa.close(); }
})().catch(e => { console.error(e.message); process.exit(2); });
