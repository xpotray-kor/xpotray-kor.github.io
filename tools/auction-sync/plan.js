// speedauction-sync.js 결과를 앱 DB에 넣을 db_write ops로 바꾼다.
// 사용: node plan.js <items.json> <state.json> [출력폴더]
//   state.json = { "versions": {"문서id": 버전, ...}, "hashes": {...meta/sync 문서의 hashes}, "metaVersion": meta/sync 버전 또는 null }
// 출력: 출력폴더/ops-1.json, ops-2.json ... (각 50개 이하), summary.txt
// 사용자 입력 칸(myBid, myBidAt, myReason, memo, div, tracks, hidden)은 건드리지 않는다.
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const [itemsPath, statePath, outDir = '/tmp/auction-sync/ops'] = process.argv.slice(2);
const { syncedAt, items } = JSON.parse(fs.readFileSync(itemsPath, 'utf8'));
const st = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const versions = st.versions || {}, oldHashes = st.hashes || {};
const RES = { '매각': '낙찰', '취하': '취하', '변경': '변경', '기각': '기각', '불허': '불허가', '대금미납': '대금미납', '정지': '변경', '취소': '취하', '각하': '기각' };

function auto(x) {
  // 앱이 id(sp...)로 자동 물건임을 알고 보증금·출처·기본 칸을 채우므로 꼭 필요한 값만 쓴다
  let status = '';
  if (x.sale) status = '낙찰';
  else if (x.folder === '종료 쌈박물건' || (x.bidDate && x.bidDate < syncedAt.slice(0, 10))) status = RES[x.lastResult] || (x.lastResult === '유찰' ? '유찰' : '');
  const a = { caseNo: x.caseNo, court: x.court, use: x.use, address: x.address, appraisal: x.appraisal, minPrice: x.minPrice,
    minPct: x.minPct, fails: x.fails, bidDate: x.bidDate, lastResult: x.lastResult, notes: x.notes, saMemo: x.saMemo, folder: x.folder };
  if (status) a.result = { status, winPrice: x.sale ? x.sale.price : null, bidders: x.sale ? x.sale.bidders : null, saleDate: x.sale ? x.sale.date : '' };
  return a;
}
const ops = [], newHashes = {}, log = [];
const seen = new Set();
for (const x of items) {
  if (seen.has(x.id)) continue; seen.add(x.id);
  const a = auto(x);
  const h = crypto.createHash('sha1').update(JSON.stringify(a)).digest('hex').slice(0, 12);
  newHashes[x.id] = h;
  const exists = versions[x.id] != null;
  if (exists && oldHashes[x.id] === h) continue;
  const data = Object.assign({}, a);
  if (!exists) {
    // 나머지 칸(모의입찰가, 배당, 관찰 등)은 앱이 열 때 기본값으로 채운다
    
    ops.push({ op: 'set', path: 'items/' + x.id, data }); log.push('추가 ' + x.caseNo);
  } else {
    data.removed = false; ops.push({ op: 'merge', path: 'items/' + x.id, ifVersion: versions[x.id], data }); log.push('갱신 ' + x.caseNo);
  }
}
// 폴더에서 빠진 스피드옥션 물건은 지우지 않고 removed 표시 (모의입찰가 보존)
for (const id of Object.keys(versions)) {
  if (!id.startsWith('sp') || seen.has(id)) continue;
  if (oldHashes[id] === 'removed') { newHashes[id] = 'removed'; continue; }
  ops.push({ op: 'merge', path: 'items/' + id, ifVersion: versions[id], data: { removed: true } });
  newHashes[id] = 'removed'; log.push('폴더에서 빠짐 ' + id);
}
const meta = { op: st.metaVersion ? 'set' : 'set', path: 'meta/sync', data: { syncedAt, count: seen.size, changed: ops.length, hashes: newHashes } };
if (st.metaVersion) meta.ifVersion = st.metaVersion;
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));
const batches = [];
for (let i = 0; i < ops.length; i += 40) batches.push(ops.slice(i, i + 40));
batches.forEach((b, i) => fs.writeFileSync(path.join(outDir, 'ops-' + (i + 1) + '.json'), JSON.stringify(b)));
// 첫 실행 이후에는 바뀐 물건만 나오므로 보통 몇 건뿐이다
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify([meta]));
fs.writeFileSync(path.join(outDir, 'summary.txt'), log.join('\n') + '\n');
console.log(`물건 ${seen.size}건 · 쓰기 ${ops.length}건 (배치 ${batches.length}개) · meta 1건`);
console.log(log.join('\n'));
