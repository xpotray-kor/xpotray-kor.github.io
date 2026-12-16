// 분석 결과 → 한 장짜리 HTML 리포트
const st = require('./smalltenant');
const an = require('./analyze');
const theme = require('./theme');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// NPL 수익 판정 스탬프와 기준
// 아래 두 함수는 리포트 화면에서 매입 비율을 바꿀 때도 그대로 쓰므로 바깥 함수에 기대지 않고 eok, esc를 받는다.
function stampHtml(n, eok, esc) {
  const own = n.items.filter(x => x.private !== false);
  const one = (v, line, extra) => `<div class="stamp ${v === '부적합' ? 'bad' : 'good'}${extra}" title="${esc(line)}"><b>${esc(v)}</b><span>${esc(line)}</span></div>`;
  if (own.length > 1) return `<div id="nplStamp" class="stamps">${own.map(x => one(x.verdict, `을구 ${x.no}번 · 수익 ${eok(x.profit)}`, ' sm')).join('')}</div>`;
  return `<div id="nplStamp" class="stamps">${one(n.verdict, `NPL 예상수익 ${eok(n.profit)}`, '')}</div>`;
}
function basisHtml(n, saleText, eok, esc) {
  const own = n.items.filter(x => x.private !== false);
  const vcls = v => v === '부적합' ? 'vbad' : 'vgood';
  const pct = (x, y) => y ? Math.round(x / y * 100) + '%' : '-';
  const rows = n.items.map(x => `<tr class="${x.private === false ? 'inst' : 'prow'}"><td>${x.rank != null ? x.rank + '순위' : ''}</td><td>을구 ${x.no}번</td><td>${esc(x.who)}</td><td class="n">${x.maxAmount != null ? esc(eok(x.maxAmount)) : ''}</td><td class="n">${esc(eok(x.paid))} <small>${pct(x.paid, x.maxAmount)}</small></td><td class="n">${esc(eok(x.buy))} <small>${Math.round(x.rate * 100)}%</small></td><td class="n">${esc(eok(x.fee))}</td><td class="n"><b>${esc(eok(x.profit))}</b>${x.altProfit != null && x.altProfit !== x.profit ? `<br><small>가족 임차인 배척 시 ${esc(eok(x.altProfit))}</small>` : ''}</td><td><b class="${vcls(x.verdict)}">${esc(x.verdict)}</b>${x.full ? '<br><em class="fullb">채권 전액 회수 가능</em>' : ''}</td><td class="n">${x.breakEven != null ? esc(eok(x.breakEven)) : ''}</td></tr>`).join('');
  const head = own.length > 1
    ? `<p><b>근저당별 판정</b>: 개인 근저당 ${own.length}건 중 가장 나은 것은 <b>을구 ${n.best.no}번 (<span class="${vcls(n.best.verdict)}">${esc(n.best.verdict)}</span>, 예상수익 ${esc(eok(n.best.profit))})</b>. 모두 사면 합계 ${esc(eok(n.profit))}.</p>`
    : `<p><b>판정: <span class="${vcls(n.verdict)}">${esc(n.verdict)}</span></b> (예상수익 ${esc(eok(n.profit))}${n.altProfit != null ? `, 가족 임차인 배척 시 ${esc(eok(n.altProfit))}` : ''})</p>`;
  return `<div id="nplBox" class="nplbox">${head}<div class="scroll"><table class="npltab"><thead><tr><th>배당순위</th><th>근저당</th><th>근저당권자</th><th>채권최고액</th><th>예상 배당 <small>(회수율)</small></th><th>매입가</th><th>이전비용</th><th>예상수익</th><th>판정</th><th>손실 시작 낙찰가</th></tr></thead><tbody>${rows}</tbody></table></div><p class="sub">기준: 각 개인 근저당 채권을 예상 배당액에 근저당별 매입 비율(표의 매입가 옆 %)을 곱한 값에 사서 배당으로 회수한다고 가정. 이전비용은 채권최고액의 0.24%(등록면허세·교육세)와 법무사 등 30만원. 배당은 ${esc(saleText)} 기준 배당표 값입니다. 추정 원금은 채권최고액이 보통 원금의 100~150%로 설정되는 점을 감안해, 흔한 설정 비율(130·120·150·140·125·110%)로 나눠 원금이 딱 떨어지는 값을 추정 원금으로 잡았습니다. 손실 시작 낙찰가는 이 근저당이 채권최고액을 다 받지 못하기 시작하는 매각가입니다. 500만원 미만 부적합, 500만~2,000만원 적합, 2,000만원 이상 적극추천.</p></div>`;
}
// 원금 추정: 채권최고액은 보통 원금의 100~150%로 설정한다. 흔한 설정 비율로 나눠 보고
// 원금이 딱 떨어지는(1천만·5백만·1백만 단위) 비율을 고른다. 같은 단위면 흔히 쓰는 비율을 먼저.
function guessPrincipal(max) {
  const RATES = [1.3, 1.2, 1.5, 1.4, 1.25, 1.1, 1.0];
  const unit = p => { for (const u of [1e7, 5e6, 1e6]) if (Math.abs(p / u - Math.round(p / u)) < 1e-9) return u; return 0; };
  const cands = RATES.map(r => ({ r, p: Math.round(max / r), u: unit(max / r) })).filter(c => c.u);
  const pick = cands.filter(c => c.r > 1).sort((x, y) => y.u - x.u)[0] || cands[0] || null;
  return { pick, cands };
}
// 예상 배당이 채권최고액·추정 원금의 몇 %인지
function ratioHtml(x, eok, esc) {
  if (!x.maxAmount) return '';
  const pct = v => Math.round(v * 100) + '%';
  const lo = Math.round(x.maxAmount / 1.5 / 1e4) * 1e4, hi = x.maxAmount;
  const g = guessPrincipal(x.maxAmount);
  const base = g.pick ? g.pick.p : null;
  const r = base ? x.paid / base : null;
  const pLo = x.paid / hi, pHi = x.paid / lo;
  const ok = base ? r >= 1 : pLo >= 1, mid = !ok && pHi >= 1;
  const tag = ok ? '원금 전액 회수' : mid ? '원금 전액 회수 가능성 있음' : '원금 일부만 회수';
  const guess = base ? `<br>추정 원금 <b>${esc(eok(base))}</b> <small>(채권최고액을 원금의 ${Math.round(g.pick.r * 100)}%로 잡았다고 보면 딱 떨어짐${g.cands.filter(c => c !== g.pick && c.r > 1).length ? ', 다른 후보 ' + g.cands.filter(c => c !== g.pick && c.r > 1).map(c => `${Math.round(c.r * 100)}%→${esc(eok(c.p))}`).join(', ') : ''})</small>의 <b>${pct(r)}</b>` : '';
  return `<span class="ratio">예상 배당은 채권최고액 ${esc(eok(x.maxAmount))}의 <b>${pct(x.paid / x.maxAmount)}</b> · 원금 범위(설정 100~150%) ${esc(eok(lo))}~${esc(eok(hi))}의 <b>${pct(pLo)}~${pct(pHi)}</b>${guess} <em class="${ok ? 'ok' : mid ? 'mid' : 'no'}">${tag}</em></span>`;
}
function buyListHtml(n, eok, esc) {
  const own = n.items.filter(x => x.private !== false);
  return `<ul id="nplBuyList">${own.map(x => `<li><span class="who">을구 ${x.no}번 ${esc(x.who)} <em id="nplV${x.no}" class="mini ${x.verdict === '부적합' ? 'bad' : 'good'}">${esc(x.verdict)} · ${esc(eok(x.profit))}</em>${x.full ? '<em class="fullb">채권 전액 회수 가능</em>' : ''}</span><span class="fx">예상 배당 ${esc(eok(x.paid))} × 매입 비율 <input class="nplRate" data-no="${x.no}" type="number" inputmode="numeric" min="1" max="100" step="1" value="${Math.round(x.rate * 100)}" aria-label="을구 ${x.no}번 매입 비율(%)">% = <b id="nplBuy${x.no}">${esc(eok(x.buy))}</b></span>${ratioHtml(x, eok, esc)}</li>`).join('')}</ul>`;
}
// 상단 큰 글씨: 예상 배당으로 채권최고액 전액을 받는 개인 근저당
function fullHead(a) {
  if (!a.npl) return '';
  const full = a.npl.items.filter(x => x.private !== false && x.full);
  if (!full.length) return '';
  const which = a.npl.items.filter(x => x.private !== false).length > 1 ? ` <small>(${full.map(x => `을구 ${x.no}번`).join(', ')})</small>` : '';
  // 만화식 폭발 말풍선: 타원 둘레를 따라 뾰족한 점을 번갈아 찍은 다각형
  const N = 26, pts = [];
  for (let i = 0; i < N * 2; i++) {
    const t = (i / (N * 2)) * Math.PI * 2, out = i % 2 === 0;
    const jit = out ? 1 + ((i * 37) % 7) / 40 : 0.84 + ((i * 53) % 5) / 60;
    pts.push(`${(50 + Math.cos(t) * 48 * jit).toFixed(1)},${(50 + Math.sin(t) * 46 * jit).toFixed(1)}`);
  }
  return `<div class="fullhead"><svg viewBox="-4 -6 108 112" preserveAspectRatio="none" aria-hidden="true"><polygon points="${pts.join(' ')}"/></svg><span>채권 전액 회수 가능${which}</span></div>`;
}
const stamp = a => a.npl ? stampHtml(a.npl, an.eok, esc) : '';
const saleTextOf = a => a.sim ? `${a.sim.basis} ${an.eok(a.sim.salePrice)}` : '';
const nplBasis = a => a.npl ? basisHtml(a.npl, saleTextOf(a), an.eok, esc) : '';

// 매입 비율 입력 → 매입가 카드·스탬프·판정 기준 다시 계산
function nplScript(a) {
  if (!a.npl) return '';
  const base = a.npl.items.map(({ buy, profit, verdict, altProfit, ...x }) => x);
  return `<script>
{
const eok = ${an.eok.toString()};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
${an.nplCalc.toString()}
${stampHtml.toString()}
${basisHtml.toString()}
${buyListHtml.toString()}
${guessPrincipal.toString()}
${ratioHtml.toString()}
const BASE = ${JSON.stringify(base).replace(/</g, '\\u003c')}, SALE = ${JSON.stringify(saleTextOf(a)).replace(/</g, '\\u003c')};
const inputs = [...document.querySelectorAll('.nplRate')];
function redraw() {
  const rates = {};
  for (const el of inputs) { const r = Number(el.value); if (!(r > 0 && r <= 100)) return; rates[el.dataset.no] = r / 100; }
  const n = nplCalc(BASE, rates);
  for (const x of n.items) {
    const b = document.getElementById('nplBuy' + x.no); if (b) b.textContent = eok(x.buy);
    const v = document.getElementById('nplV' + x.no); if (v) { v.textContent = x.verdict + ' · ' + eok(x.profit); v.className = 'mini ' + (x.verdict === '부적합' ? 'bad' : 'good'); }
  }
  document.getElementById('nplStamp').outerHTML = stampHtml(n, eok, esc);
  const box = document.getElementById('nplBox'); if (box) box.outerHTML = basisHtml(n, SALE, eok, esc);
}
for (const el of inputs) el.addEventListener('input', redraw);
}
</script>`;
}

// 네이버부동산 검색어: '읍면동(리) + 단지명'이 있으면 그것, 없으면 지번까지의 주소
function naverQuery(address) {
  const addr = String(address || '').replace(/\s+/g, ' ').trim();
  const m = addr.match(/^(.*?)\s(\d+(?:-\d+)?)\s+([^\s\[(]+?)(?:아파트|APT)?(?=[\s\[(]|$)/);
  if (!m) return addr.split(' ').slice(0, 4).join(' ');
  const area = m[1].split(' ').pop();
  const name = m[3];
  if (/^\d|동$|호$|층$|^제/.test(name)) return `${m[1]} ${m[2]}`;
  return `${area} ${name}`;
}
const naverUrl = address => 'https://m.land.naver.com/search/result/' + encodeURIComponent(naverQuery(address));

// 실거래가 (최근 N년) + 타입(전용면적) 선택
function tradeSection(a) {
  const th = a.tradeHistory;
  if (!th || !th.rows || !th.rows.length) return '';
  const types = [...new Set(th.rows.map(r => r.area))].sort((x, y) => x - y);
  const mine = types.find(t => a.areaM2 && Math.abs(t - a.areaM2) < 1);
  const opt = t => `<option value="${t}"${t === mine ? ' selected' : ''}>전용 ${t}㎡ (${(t / 3.3058).toFixed(1)}평)${t === mine ? ' · 이 물건' : ''} · ${th.rows.filter(r => r.area === t).length}건</option>`;
  const data = JSON.stringify(th.rows.map(r => [r.date, r.area, r.floor, r.price])).replace(/</g, '\\u003c');
  return `<section id="trades"><div class="h2row"><h2>실거래가 (최근 ${th.years || 2}년)</h2>${a.address ? `<span class="lnks"><a class="nvlink molit" href="https://rt.molit.go.kr/pt/gis/gis.do" target="_blank" rel="noopener noreferrer" data-q="${esc(naverQuery(a.address))}" onclick="try{navigator.clipboard.writeText(this.dataset.q);var t=document.getElementById('molitTip');t.hidden=false;setTimeout(function(){t.hidden=true},6000)}catch(e){}" title="국토부 실거래가 공개시스템 (새 탭). 검색어 '${esc(naverQuery(a.address))}'를 복사해 둡니다">국토부실거래가 바로가기 →</a><a class="nvlink" href="${esc(naverUrl(a.address))}" target="_blank" rel="noopener noreferrer" title="${esc(naverQuery(a.address))} 네이버부동산 검색 (새 탭)">네이버부동산 바로가기 →</a></span>` : ''}</div>${a.address ? `<p id="molitTip" class="sub molittip" hidden>국토부 실거래가 화면이 열렸습니다. 주소 입력란에 붙여넣기(Ctrl+V) 하면 '${esc(naverQuery(a.address))}'가 들어갑니다.</p>` : ''}
<form class="calc" onsubmit="return false"><label for="tradeType">타입</label><select id="tradeType"><option value="">전체 · ${th.rows.length}건</option>${types.map(opt).join('')}</select></form>
<div class="key" id="tradeSum"></div>
<div class="scroll" style="max-height:420px;overflow-y:auto"><table><thead><tr><th>계약일</th><th>전용면적</th><th>층</th><th>거래금액</th></tr></thead><tbody id="tradeBody"></tbody></table></div>
<p class="sub">출처: ${esc(th.source)}.${/API|공개시스템/.test(th.source) ? ' 해제된 거래는 뺐습니다.' : ''} 신고 후 2달쯤 지나야 반영됩니다.</p>
<script>(function(){var D=${data};
function eok(n){var e=Math.floor(n/1e8),m=Math.round(n%1e8/1e4);return (e?e+'억'+(m?' ':''):'')+(m?m.toLocaleString('ko-KR')+'만':'')+'원'}
function draw(){var v=document.getElementById('tradeType').value,R=D.filter(function(r){return !v||String(r[1])===v});
var p=R.map(function(r){return r[3]}),avg=p.length?p.reduce(function(s,x){return s+x},0)/p.length:0;
document.getElementById('tradeSum').innerHTML=p.length?'<div><span>거래 건수</span><b>'+p.length+'건</b></div><div><span>평균</span><b>'+eok(Math.round(avg/1e4)*1e4)+'</b></div><div><span>최저</span><b>'+eok(Math.min.apply(null,p))+'</b></div><div><span>최고</span><b>'+eok(Math.max.apply(null,p))+'</b></div>':'';
document.getElementById('tradeBody').innerHTML=R.map(function(r){return '<tr><td>'+r[0]+'</td><td class="n">'+r[1]+'㎡</td><td class="n">'+r[2]+'층</td><td class="n">'+eok(r[3])+'</td></tr>'}).join('')||'<tr><td colspan="4">거래가 없습니다.</td></tr>'}
document.getElementById('tradeType').addEventListener('change',draw);draw()})();</script>
</section>`;
}

function render(a, opts = {}) {
  const { eok, won } = a;
  const today = new Date(a.generatedAt.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
  const pNotes = a.notes.filter(n => n.level === 'private');
  const oNotes = a.notes.filter(n => n.level === 'normal');
  const title = `${a.caseNo} 권리분석`;

  const pm = a.privateMortgages.map(m => `
    <article class="pm">
      <header><b>을구 ${esc(m.no)}번 근저당${a.npl && a.npl.items.some(x => x.no === m.no && x.full) ? ' <em class="fullb">채권 전액 회수 가능</em>' : ''}</b><span>${esc(m.date)} 설정${m.regLabel ? ' · ' + esc(m.regLabel) : ''}</span></header>
      <p class="amt"><span>채권최고액</span><strong>${esc(eok(m.maxAmount))}</strong></p>
      ${m.people.map(p => `
      <dl>
        <dt>채권자</dt><dd class="hot">${esc(p.name)}${p.share ? ' (지분 ' + esc(p.share) + ')' : ''}</dd>
        <dt>생년월일</dt><dd class="hot">${esc(p.birth || '확인 불가')}</dd>
        <dt>주소</dt><dd class="hot">${esc(p.address || '확인 불가')}</dd>
      </dl>`).join('')}
      <p class="sub">채무자 ${esc(m.debtor || '-')} · 앞 순위 채권최고액 합계 ${esc(eok(m.seniorBefore))}${m.rowFromSA ? ' · 스피드옥션 표시: ' + esc(m.rowFromSA.status) : ''}</p>
      ${m.history.length ? `<p class="sub">이전 내역: ${m.history.map(h => esc(`${h.date} ${h.from ? h.from + ' → ' : ''}${h.to || h.cause}`)).join(' / ')}</p>` : ''}
    </article>`).join('');

  const regRows = a.regRows.map(r => {
    const isPrivate = a.privateMortgages.some(p => r.gubun === '을' + p.no);
    return `<tr class="${isPrivate ? 'prow' : ''}"><td>${esc(r.gubun)}</td><td>${esc(r.date)}</td><td>${esc(r.kind)}</td><td>${esc(r.holder)}</td><td class="n">${esc(r.amount)}</td><td class="${/인수/.test(r.status) ? 'red' : /기준/.test(r.status) ? 'base' : ''}">${esc(r.status)}</td></tr>`;
  }).join('');

  const sched = a.schedule.map(s => `<tr><td>${esc(s.round)}</td><td>${esc(s.date)}</td><td class="n">${esc(won(s.min))}</td><td>${esc(s.result || '진행 예정')}</td></tr>`).join('');
  const tenants = a.tenantRows.length ? a.tenantRows.map(t => `<tr${t.family ? ' class="fam"' : ''}><td>${esc(t.name)}${t.family ? ' <b class="tag">가족</b>' : ''}</td><td>${esc([t.move && '전입 ' + t.move, t.fixed && '확정 ' + t.fixed, t.claim && '배당요구 ' + t.claim].filter(Boolean).join(' · '))}</td><td class="n">${esc(eok(t.deposit))}${t.rent ? ' / 월 ' + esc(eok(t.rent)) : ''}</td><td>${t.opposable ? '<b class="red">있음</b>' : '없음'}</td><td>${(() => { const tot = a.sim && a.sim.smallPaid ? a.sim.smallPaid.get(t) || 0 : 0; return t.small ? '해당 · ' + esc(eok(t.priority)) + (tot > t.priority ? ' (후순위 담보 대비 총 ' + esc(eok(tot)) + ')' : '') : '아님'; })()}</td></tr>`).join('') : '';
  const simRows = (a.sim && a.sim.rows.length) ? a.sim.rows.map(r => {
    const alt = a.simNoFamily && a.simNoFamily.rows.find(x => x.key === r.key);
    const isP = r.key.startsWith('m') && a.privateMortgages.some(p => 'm' + p.no === r.key);
    return `<tr class="${isP ? 'prow' : ''}"><td>${esc(r.order)}</td><td>${esc(r.name)}</td><td class="n">${esc(eok(r.claim))}</td><td class="n">${esc(eok(r.paid))}</td>${a.simNoFamily ? `<td class="n">${alt ? esc(eok(alt.paid)) : '배척'}</td>` : ''}</tr>`;
  }).join('') : '';


  const calcData = {
    address: a.address, cost: a.sim ? a.sim.cost : 0, salePrice: a.sim ? a.sim.salePrice : 0, hasFamily: !!a.simNoFamily,
    privateNos: a.privateMortgages.map(p => 'm' + p.no),
    mortgages: a.mortgages.filter(m => m.alive).map(m => ({ no: m.no, date: m.date, alive: true, maxAmount: m.maxAmount, holders: m.holders.map(h => ({ name: h.name })) })),
    tenants: a.tenantRows.map(t => ({ name: t.name, deposit: t.deposit, rent: t.rent, kind: t.kind, family: !!t.family, small: t.small, moveBeforeStart: t.moveBeforeStart, claim: t.claim, fixed: t.fixed, move: t.move })),
  };
  const calcScript = a.sim ? `<script>
{
const HOUSE = ${JSON.stringify(st.HOUSE)}, SHOP = ${JSON.stringify(st.SHOP)}, DENSE = ${st.DENSE}, METRO = ${st.METRO};
${st.region.toString()}
${st.rule.toString()}
const smallRule = rule;
const eok = ${an.eok.toString()};
${an.nextDay.toString()}
${an.simulate.toString()}
const D = ${JSON.stringify(calcData).replace(/</g, '\\u003c')};
const body = document.getElementById('distBody'), title = document.getElementById('distTitle'), input = document.getElementById('calcPrice');
const orig = { body: body.innerHTML, title: title.textContent };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
input.addEventListener('input', () => { const v = input.value.replace(/[^0-9]/g, ''); input.value = v ? Number(v).toLocaleString('ko-KR') : ''; });
function draw(price) {
  const pool = Math.max(0, price - D.cost);
  const sim = simulate({ price: pool, mortgages: D.mortgages, tenants: D.tenants, address: D.address });
  const alt = D.hasFamily ? simulate({ price: pool, mortgages: D.mortgages, tenants: D.tenants, address: D.address, excludeFamily: true }) : null;
  const cell = v => '<td class="n">' + esc(eok(v)) + '</td>';
  let h = '<tr><td>경매 집행비용 (추정)</td><td>법원</td>' + cell(D.cost) + cell(Math.min(D.cost, price)) + (alt ? cell(Math.min(D.cost, price)) : '') + '</tr>';
  for (const r of sim.rows) {
    const x = alt && alt.rows.find(y => y.key === r.key);
    h += '<tr class="' + (D.privateNos.includes(r.key) ? 'prow' : '') + '"><td>' + esc(r.order) + '</td><td>' + esc(r.name) + '</td>' + cell(r.claim) + cell(r.paid) + (alt ? (x ? cell(x.paid) : '<td class="n">배척</td>') : '') + '</tr>';
  }
  h += '<tr><td>남는 돈 (가압류·소유자 등)</td><td></td><td></td>' + cell(sim.left) + (alt ? cell(alt.left) : '') + '</tr>';
  body.innerHTML = h;
  title.textContent = '배당표 (입력한 매각가 ' + eok(price) + ' 기준)';
}
document.getElementById('calc').addEventListener('submit', e => { e.preventDefault(); const v = Number(input.value.replace(/[^0-9]/g, '')); if (v > 0) draw(v); else input.focus(); });
document.getElementById('calcReset').addEventListener('click', () => { input.value = ''; body.innerHTML = orig.body; title.textContent = orig.title; });
}
</script>` : '';

  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${theme.HEAD}
<meta name="claude:search" content="경매 사건 한 건의 권리분석 리포트입니다. 등기부상 개인 근저당권과 매수 전 확인할 주요사항을 빨간 글씨로 정리하고, 등기 권리 현황과 기일 내역을 표로 보여줍니다.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;700;800&display=swap">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#101418);--ink:light-dark(#101418,#e8ecef);--mute:light-dark(#5a6470,#9aa5b1);--line:light-dark(#e3e7eb,#262d35);--slab:#ffd84a;--red:light-dark(#d0021b,#ff5a5f);--soft:light-dark(#f5f7f9,#171c22);--blue:light-dark(#1f4e9c,#8fb4ff)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}${theme.CSS}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Manrope,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;overflow-x:clip}
main{max-width:1040px;margin:0 auto;padding:28px 16px 64px;display:grid;gap:36px}
h1{font-size:clamp(30px,5vw,46px);line-height:1.05;margin:6px 0 10px;font-weight:800}
h2{font-size:20px;margin:0 0 12px}
.meta{color:var(--mute);margin:0}
.key{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:18px}
.key div{border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.key div.slab{background:var(--slab);color:#101418;border-color:var(--slab)}
.key span{display:block;font-size:13px;color:inherit;opacity:.75}
.key b{font-size:22px}
.memo{border:2px solid var(--red);border-radius:12px;padding:18px 20px}
.memo h2{color:var(--red)}
.memo ul{margin:0;padding-left:1.2em;display:grid;gap:6px}
.memo li{color:var(--red)}
.memo li.p{font-weight:800}
.memo .empty{color:var(--mute)}
.buyband{margin-top:10px;border:1px solid var(--blue);border-radius:10px;padding:12px 14px}.bbhead{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin-bottom:6px}.bbhead b{color:var(--blue)}.bbhead label{font-size:14px}.bbhead small{color:var(--mute);font-size:12px}.buyband input{width:4.2em;font:inherit;font-weight:700;color:var(--blue);border:1px solid var(--blue);border-radius:6px;padding:1px 4px;margin:0 2px;background:var(--bg);text-align:right}#nplBuyList{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px}#nplBuyList li{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;padding:8px 10px;background:var(--soft);border-radius:8px}#nplBuyList .who{font-size:14px;width:100%}#nplBuyList .fx{font-size:15px}#nplBuyList b{font-size:22px;margin-left:2px}#nplBuyList small{color:var(--mute);font-size:13px}
.memo h3.mh{font-size:16px;margin:16px 0 8px;color:var(--ink)}.memo h3.mh:first-of-type{margin-top:4px}
.nplbox{margin:0 0 10px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--soft)}.nplbox p{margin:0 0 6px}.nplbox ul{margin:0 0 6px}.nplbox li{color:var(--ink)}
.vbad{color:var(--red)}.h2row{display:flex;align-items:baseline;justify-content:space-between;gap:8px 16px;flex-wrap:wrap;margin-bottom:12px}.h2row h2{margin:0}.lnks{display:flex;gap:8px;flex-wrap:wrap}.nvlink{display:inline-flex;align-items:center;min-height:38px;padding:0 16px;border-radius:10px;background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;box-shadow:0 6px 14px -8px rgba(79,70,229,.7),inset 0 1px 0 rgba(255,255,255,.18);transition:transform .15s,box-shadow .15s;font-size:14px;font-weight:700;text-decoration:none;white-space:nowrap}.nvlink:hover{transform:translateY(-1px);box-shadow:0 10px 18px -8px rgba(79,70,229,.8)}.nvlink:focus-visible{outline:2px solid var(--blue);outline-offset:2px}.vgood{color:var(--blue)}
.npltab{width:100%;border-collapse:collapse;font-size:14px;margin:6px 0}.npltab th,.npltab td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}.npltab th{font-size:12px;color:var(--mute);white-space:nowrap}.npltab td.n{text-align:right;white-space:nowrap}.npltab tr.inst td{color:var(--mute)}.npltab small{font-size:11px;color:var(--mute)}
.pmnpl{margin:10px 0 4px;padding:8px 10px;border-left:3px solid var(--blue);background:var(--bg);border-radius:6px;font-size:14px}.pmnpl small{color:var(--mute)}
section.head{position:relative}section.head>p,section.head>h1{padding-right:150px}.key b{word-break:keep-all}
.stamps{position:absolute;top:0;right:0;display:flex;flex-direction:column;align-items:flex-end;gap:8px}.stamp{position:relative;transform:rotate(-8deg);border:4px double currentColor;border-radius:10px;padding:8px 14px;text-align:center;line-height:1.2;background:color-mix(in srgb,currentColor 6%,transparent)}
.stamp b{display:block;font-size:28px;letter-spacing:.08em}.stamp span{display:block;font-size:12px;font-weight:700;margin-top:2px}
.stamp.bad{color:var(--red)}.stamp.good{color:var(--blue)}.stamp.sm{padding:6px 10px}.stamp.sm b{font-size:20px}.stamp.sm span{font-size:11px}
.ratio{display:block;width:100%;font-size:13px;color:var(--mute);margin-top:2px}#nplBuyList .ratio b{color:var(--ink);font-size:inherit;margin:0}.ratio small{font-size:12px}.ratio em{font-style:normal;font-weight:700;margin-left:4px}.ratio em.ok{color:light-dark(#059669,#34d399)}.ratio em.mid{color:light-dark(#b45309,#fbbf24)}.ratio em.no{color:var(--red)}.fullhead{position:absolute;top:-6px;right:190px;padding:30px 52px;color:var(--red);font-size:24px;font-weight:800;letter-spacing:.04em;white-space:nowrap;transform:rotate(-3deg)}.fullhead svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.fullhead polygon{fill:light-dark(#fff5f5,#1d0f12);stroke:var(--red);stroke-width:1.2;stroke-linejoin:miter;vector-effect:non-scaling-stroke}.fullhead span{position:relative}.fullhead small{font-size:14px;font-weight:700}@media(max-width:900px){.fullhead{position:relative;top:0;right:auto;display:inline-block;margin:0 0 6px;font-size:20px;padding:24px 40px}}.fullb{font-style:normal;font-weight:800;font-size:12px;color:#fff;background:light-dark(#059669,#10b981);border-radius:6px;padding:1px 8px;margin-left:6px;white-space:nowrap;vertical-align:1px}.mini{font-style:normal;font-weight:800;font-size:12px;border:2px solid currentColor;border-radius:6px;padding:0 6px;margin-left:6px;white-space:nowrap}.mini.bad{color:var(--red)}.mini.good{color:var(--blue)}
@media (max-width:560px){section.head{padding-top:76px}.stamps{flex-direction:row}section.head>p,section.head>h1{padding-right:0}.stamp b{font-size:22px}.key b{font-size:19px;word-break:keep-all}}
.pms{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.pm{border:1px solid var(--line);border-radius:12px;padding:16px;background:var(--soft)}
.pm header{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.pm header span,.sub{color:var(--mute);font-size:14px}
.amt{display:flex;align-items:baseline;gap:10px;margin:8px 0}
.amt span{color:var(--mute);font-size:14px}
.amt strong{font-size:28px;color:var(--red);font-weight:800}
dl{display:grid;grid-template-columns:5.5em 1fr;gap:4px 10px;margin:10px 0;padding-top:10px;border-top:1px solid var(--line)}
dt{color:var(--mute);font-size:14px}
dd{margin:0}
.hot{color:var(--red);font-weight:800}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{font-size:13px;color:var(--mute);font-weight:700}
td.n{text-align:right;font-variant-numeric:tabular-nums}
tr.prow td{color:var(--red);font-weight:800}
td.red,b.red{color:var(--red)}.tag{font-size:12px;color:var(--red);border:1px solid var(--red);border-radius:4px;padding:0 4px}td.base{font-weight:800}
.basis{margin:12px 0;padding-left:1.2em;color:var(--mute);display:grid;gap:4px}.calc{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--soft)}.calc label{font-weight:700;font-size:15px}.calc .inp{display:flex;align-items:center;gap:6px}.calc input{font:inherit;font-size:16px;width:12em;min-height:40px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);text-align:right}.calc button{font:inherit;font-weight:700;min-height:40px;padding:0 16px;border:0;border-radius:10px;background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;box-shadow:0 6px 14px -8px rgba(79,70,229,.7),inset 0 1px 0 rgba(255,255,255,.18);cursor:pointer;transition:transform .15s,box-shadow .15s}.calc button:hover{transform:translateY(-1px);box-shadow:0 10px 18px -8px rgba(79,70,229,.8)}.calc button.ghost{box-shadow:none}.calc button.ghost{background:#3a3f45}.calc select{font:inherit;font-size:16px;min-height:40px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);max-width:100%}.calc :focus-visible{outline:2px solid var(--red);outline-offset:2px}.foot{color:var(--mute);font-size:13px}
@media(max-width:600px){table{font-size:13px}}
</style></head><body><main>
${opts.back ? `<p class="meta"><a href="${esc(opts.back)}" style="color:inherit">← 다른 사건 검색</a></p>` : ''}
<section class="head">
  ${stamp(a)}
  ${fullHead(a)}
  <p class="meta">${esc(a.court)} ${esc(a.dept)}${a.caseKind ? ' · ' + esc(a.caseKind) + '경매' : ''}</p>
  <h1>${esc(a.caseNo)}</h1>
  <p class="meta">${esc(a.address)} · ${esc(a.info['용도'] || '')} · 다음 매각기일 ${esc(a.next ? a.next.date : '-')}</p>
  <div class="key">
    <div class="slab"><span>개인 근저당</span><b>${a.privateMortgages.length}건 · ${esc(eok(a.privateMortgages.reduce((s, m) => s + (m.maxAmount || 0), 0)))}</b></div>
    <div><span>감정가</span><b>${esc(eok(a.appraisal))}</b></div>
    <div><span>최저가${a.minPct ? ' (' + esc(a.minPct) + '%)' : ''}</span><b>${esc(eok(a.minPrice))}</b></div>
    <div><span>예상 낙찰가</span><b>${a.pred ? esc(eok(a.pred.point)) + ' · ' + esc(a.pred.expectRound) : '-'}</b></div>
  </div>
  ${a.npl ? `<div class="buyband"><div class="bbhead"><b>NPL 예상 매입가</b><small>매입 비율은 근저당마다 바꿀 수 있습니다 (기본 80%)</small></div>${buyListHtml(a.npl, eok, esc)}</div>` : ''}
</section>


<section>
  <h2>개인 근저당권자</h2>
  ${a.privateMortgages.length ? `<div class="pms">${pm}</div>` : '<p class="meta">말소되지 않은 개인 근저당권이 없습니다.</p>'}
</section>

${a.npl ? `<section id="npl"><h2>NPL 수익 판정</h2>${nplBasis(a)}</section>
` : ''}<section>
  <h2>등기 권리 현황</h2>
  <p class="meta">${esc(a.regViewed)}${a.totalClaims ? ' · 채권총액 ' + esc(a.totalClaims) : ''}${a.baseRight ? ' · 말소기준 ' + esc(a.baseRight.gubun + ' ' + a.baseRight.date + ' ' + a.baseRight.kind) : ''}</p>
  <div class="scroll"><table><thead><tr><th>구분</th><th>성립일자</th><th>권리</th><th>권리자</th><th>금액</th><th>상태</th></tr></thead><tbody>${regRows}</tbody></table></div>
</section>

${tenants ? `<section><h2>임차인 분석</h2><div class="scroll"><table><thead><tr><th>임차인</th><th>전입·확정·배당요구</th><th>보증금</th><th>대항력</th><th>소액임차인</th></tr></thead><tbody>${tenants}</tbody></table></div>${a.tenantRows[0] && a.tenantRows[0].rule ? `<p class="sub">소액임차인 기준: 최선순위 담보 ${esc(a.tenantRows[0].base || '없음')} → ${esc(a.tenantRows[0].rule.from)} 시행 기준, ${esc(a.tenantRows[0].rule.region)}. 지역 구분은 주소로 추정한 값입니다.</p>` : ''}</section>` : ''}

<section class="memo">
  <h2>주요사항</h2>
  <h3 class="mh">경매 권리상 문제</h3>
  ${oNotes.length ? `<ul>${oNotes.map(n => `<li>${esc(n.text)}</li>`).join('')}</ul>` : '<p class="empty">매수인이 떠안거나 다툼이 될 권리상 문제는 보이지 않습니다.</p>'}
  <h3 class="mh">NPL 관점 이슈·다툼의 여지</h3>
  ${pNotes.length ? `<ul>${pNotes.map(n => `<li class="p">${esc(n.text)}</li>`).join('')}</ul>` : '<p class="empty">개인 근저당이 없어 NPL로 볼 부분이 없습니다.</p>'}
</section>
${a.pred ? `<section><h2>낙찰가 예측</h2>
  <div class="key"><div class="slab"><span>예상 낙찰가</span><b>${esc(eok(a.pred.point))}</b></div><div><span>예상 범위</span><b>${esc(eok(a.pred.low))} ~ ${esc(eok(a.pred.high))}</b></div><div><span>예상 매각 회차</span><b>${esc(a.pred.expectRound)} (최저 ${esc(eok(a.pred.expectRoundMin))})</b></div><div><span>감정가 대비</span><b>${a.pred.appraisal ? Math.round(a.pred.point / a.pred.appraisal * 100) : '-'}%</b></div></div>
  <ul class="basis">
    ${a.pred.byRate ? `<li>경매 사례: 최근 2년 매각된 비슷한 물건 ${a.pred.used.length}건의 가중 평균 매각가율 ${(a.pred.rate * 100).toFixed(1)}% × 감정가 = ${esc(eok(a.pred.byRate))} (같은 단지·비슷한 평형·최근 사례에 가중치)</li>` : ''}
    ${a.pred.byMarket ? `<li>실거래 시세: 같은 단지 비슷한 면적 최근 1년 매매 ${a.pred.similarTrades.length}건 평균 ${esc(eok(a.pred.market))} × 경매 할인 ${Math.round(a.pred.discount * 100)}% = ${esc(eok(a.pred.byMarket))}</li>` : ''}
    <li>두 값을 평균해 예상 낙찰가로 잡았습니다. 유찰 저감률은 사례로 보아 ${Math.round(a.pred.step * 100)}%로 보고, 최저가가 예상 낙찰가 아래로 내려오는 ${esc(a.pred.expectRound)}에 매각될 것으로 봅니다.</li>
  </ul>
  ${a.pred.used.length ? `<div class="scroll"><table><thead><tr><th>사건</th><th>구분</th><th>평형</th><th>매각일</th><th>감정가</th><th>매각가</th><th>매각가율</th><th>입찰</th></tr></thead><tbody>${a.pred.used.slice(0, 10).map(c => `<tr><td>${esc(c.caseNo)}</td><td>${c.scope === 'same' ? '같은 단지' : '인근'}</td><td>${esc(c.pyeong || '')}</td><td>${esc(c.date)}</td><td class="n">${esc(eok(c.appraisal))}</td><td class="n">${esc(eok(c.price))}</td><td class="n">${Math.round(c.rate * 100)}%</td><td class="n">${c.bidders || ''}명</td></tr>`).join('')}</tbody></table></div>` : ''}
</section>` : ''}

${tradeSection(a)}

${simRows ? `<section id="dist"><h2 id="distTitle">배당표 (${esc(a.sim.basis)} ${esc(eok(a.sim.salePrice))} 기준)</h2>
<form class="calc" id="calc"><label for="calcPrice">매각 예상가격(배당할 총 금액)</label><span class="inp"><input id="calcPrice" inputmode="numeric" autocomplete="off" placeholder="${esc(a.sim.salePrice.toLocaleString('ko-KR'))}"><span>원(매각가)</span></span><button type="submit">적용</button><button type="button" class="ghost" id="calcReset">초기화</button></form>
<div class="scroll"><table><thead><tr><th>순서</th><th>권리자</th><th>청구(최고액)</th><th>배당액</th>${a.simNoFamily ? '<th>가족 임차인 배척 시</th>' : ''}</tr></thead><tbody id="distBody"><tr><td>경매 집행비용 (추정)</td><td>법원</td><td class="n">${esc(eok(a.sim.cost))}</td><td class="n">${esc(eok(a.sim.cost))}</td>${a.simNoFamily ? `<td class="n">${esc(eok(a.sim.cost))}</td>` : ''}</tr>${simRows}<tr><td>남는 돈 (가압류·소유자 등)</td><td></td><td></td><td class="n">${esc(eok(a.sim.left))}</td>${a.simNoFamily ? `<td class="n">${esc(eok(a.simNoFamily.left))}</td>` : ''}</tr></tbody></table></div><p class="sub" id="distNote">근저당은 채권최고액을 청구액으로 넣었고, 당해세·임금채권 같은 다른 우선 채권은 등기부에 없어 빼고 계산했습니다. 실제 배당은 채권계산서 금액과 법원 배당표에 따릅니다.</p></section>` : ''}

<section>
  <h2>기일 내역</h2>
  <div class="scroll"><table><thead><tr><th>회차</th><th>매각기일</th><th>최저매각금액</th><th>결과</th></tr></thead><tbody>${sched}</tbody></table></div>
</section>

<p class="foot">스피드옥션 사건정보와 등기사항증명서(열람용, ${esc(a.regViewed.replace(/.*열람일\s*:\s*/, '') || '열람일 미상')})를 ${esc(today)}에 자동 정리했습니다. 배당 예상은 경매비용·당해세·임금채권 등을 빼지 않은 단순 비교라 입찰 전에 원본 등기부와 매각물건명세서로 다시 확인하세요. 생년월일은 주민등록번호 앞자리로 추정한 값입니다.</p>
</main>${theme.BUTTON}${calcScript}${nplScript(a)}</body></html>`;
}

module.exports = { naverQuery, render };
