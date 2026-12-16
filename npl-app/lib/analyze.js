// 권리분석: 스피드옥션 상세 + 등기부 해석 → 개인근저당 목록과 주요사항(특이사항)
const { rule: smallRule } = require('./smalltenant');
const { predict } = require('./predict');
const won = n => (n == null ? '-' : n.toLocaleString('ko-KR') + '원');
const eok = n => {
  if (n == null) return '-';
  if (!n) return '0원';
  const e = Math.floor(n / 1e8), m = Math.round((n % 1e8) / 1e4);
  return (e ? e + '억' : '') + (m ? (e ? ' ' : '') + m.toLocaleString('ko-KR') + '만' : '') + '원' || '0원';
};
const num = s => { const m = (s || '').replace(/,/g, '').match(/(\d+)\s*원/); return m ? Number(m[1]) : null; };
const daysBetween = (a, b) => (new Date(b) - new Date(a)) / 864e5;
const none = s => !s || /해당\s*사항\s*없음|^없음$|^-$/.test(s.replace(/\s/g, '') ? s.trim() : '');

function table(sec, idx = 0) { return (sec && sec.tables[idx]) || []; }

function analyze({ detail, registries, listing, comps = [] }) {
  const info = detail.info || {};
  const S = detail.sections || {};
  const notes = []; // {level:'auction'(경매 권리 문제)|'npl'(NPL 관점 쟁점), text}
  const add = (level, text) => { if (!notes.find(n => n.text === text)) notes.push({ level, text }); };

  // 기본 정보
  const schedule = table(S['기일현황']).slice(1).filter(r => r.length >= 4).map(r => ({ round: r[0], date: r[1], min: num(r[2]), result: r[3] }));
  const appraisal = num(info['감정가']);
  const minPrice = num(info['최저가']);
  const minPct = ((info['최저가'] || '').match(/\((\d+)%\)/) || [])[1];
  const next = schedule.find(s => !s.result || /진행|예정/.test(s.result)) || schedule[schedule.length - 1];
  const fails = schedule.filter(s => s.result === '유찰').length;

  // 스피드옥션 등기 요약표 (말소기준/인수 여부)
  const regKey = Object.keys(S).find(k => /등기 사항/.test(k));
  const regRows = regKey ? table(S[regKey]).slice(1).filter(r => r.length >= 6).map(r => ({ gubun: r[0], date: r[1], kind: r[2].replace(/\s+/g, ' '), holder: r[3], amount: r[4], status: r[5], note: r[6] || '' })) : [];
  const baseRight = regRows.find(r => /소멸기준/.test(r.status));
  const baseDate = baseRight ? baseRight.date : ((S['임차인현황'] || {}).sub || '').match(/소멸기준\s*:\s*([\d-]+)/)?.[1];

  // 등기부에서 살아있는 근저당 (여러 등기부면 모두)
  const mortgages = [];
  for (const reg of registries) {
    for (const m of reg.parsed.mortgages.filter(m => m.alive)) mortgages.push({ ...m, regLabel: reg.parsed.kind || reg.label });
  }
  mortgages.sort((a, b) => a.date.localeCompare(b.date) || Number(a.no) - Number(b.no));
  const owners = registries.flatMap(r => r.parsed.owners);
  const ownerNames = new Set(owners.map(o => o.name.replace(/\s/g, '')));
  const startDate = info['개시결정'] || '';
  const creditor = (info['채권자'] || '').trim();

  // 개인근저당
  let cumulative = 0;
  const privateMortgages = [];
  for (const m of mortgages) {
    const before = cumulative;
    cumulative += m.maxAmount || 0;
    const people = m.holders.filter(h => h.individual);
    if (!people.length) continue;
    const pm = { ...m, people, seniorBefore: before, rowFromSA: regRows.find(r => r.gubun === '을' + m.no) };
    privateMortgages.push(pm);
    const who = people.map(p => p.name).join(', ');
    const tag = `을구 ${m.no}번 ${who}`;
    // 채권최고액·설정일은 개인 근저당권자 카드에 있으므로 주요사항에서는 뺍니다.
    if (pm.rowFromSA && /인수/.test(pm.rowFromSA.status)) add('auction', `${tag} 근저당(${eok(m.maxAmount)})은 말소기준보다 앞서 매수인 인수`);
    for (const h of m.history) {
      if (h.to && people.some(p => h.to.includes(p.name))) add('npl', `${tag}: ${h.date} ${h.from}→${h.to} 근저당 이전. 채권 매입자일 수 있어 양도 통지와 실제 채권액 확인 필요`);
      else if (h.to) add('npl', `${tag}: ${h.date} 근저당 이전 ${h.from}→${h.to}`);
    }
    for (const p of m.pledges) add('npl', `${tag}: 근질권 설정(${p.date}${p.holders.length ? ', 질권자 ' + p.holders.map(x => x.name).join(', ') : ''}). 배당금은 질권자가 먼저 가져감`);
    if (startDate && m.date && daysBetween(m.date, startDate) >= 0 && daysBetween(m.date, startDate) <= 365) add('npl', `${tag}: 경매개시(${startDate}) 1년 안에 설정. 가장채권·사해행위로 배당이의 당할 소지`);
    if (m.debtor && !m.debtor.split(/,\s*/).some(d => ownerNames.has(d.replace(/\s/g, '')))) add('npl', `${tag}: 채무자(${m.debtor})가 소유자와 다른 물상보증. 채무자 변제·구상 관계 확인 필요`);
    if (creditor && people.some(p => creditor.includes(p.name))) add('npl', `${tag}: 경매 신청 채권자 본인. 채권 매입 협상 상대`);
    if (m.jointCollateral) add('npl', `${tag}: 공동담보(${m.jointCollateral}). 동시·이시배당에 따라 배당액이 달라짐`);
  }

  // 일반 특이사항
  const spec = S['명세서 요약사항'];
  if (spec) for (const r of table(spec)) {
    if (r.length < 2) continue;
    if (/소멸되지 않는/.test(r[0]) && !none(r[1])) add('auction', `매각 후에도 남는 권리: ${r[1]}`);
    if (/지상권/.test(r[0]) && !none(r[1])) add('auction', `지상권 성립: ${r[1]}`);
    if (/주의사항/.test(r[0]) && !none(r[1])) for (const line of r[1].split(/\s*(?=\d+\.\s)|\s*(?=※)/).map(s => s.trim().replace(/^[*※\d.\s]+/, '')).filter(Boolean)) add('auction', `명세서: ${line.replace(/으\s+로/g, '으로')}`);
  }
  for (const r of regRows) if (/인수/.test(r.status) && !privateMortgages.some(p => r.gubun === '을' + p.no)) add('auction', `${r.gubun} ${r.kind} ${r.holder} ${r.amount}: 매수인 인수`);
  const { tenants: tenantList, tenantNotes } = analyzeTenants({ S, info, mortgages, baseDate, address: (listing && listing.address) || detail.address || '', startDate, minPrice, appraisal });
  // 임차인 쟁점(가족 임차인 등)은 일반 특이사항 맨 앞에
  { const tn = tenantNotes.filter(n => n.level === 'auction').sort((x, y) => /가족/.test(y.text) - /가족/.test(x.text));
      const at = notes.findIndex(x => x.level === 'auction'); notes.splice(at < 0 ? notes.length : at, 0, ...tn); }
  const tenantRows = tenantList;
  for (const reg of registries) for (const g of reg.parsed.gap.filter(g => g.alive)) {
    if (/가처분/.test(g.purpose)) add('auction', `갑구 ${g.no}번 가처분(${g.date}, ${g.who.map(w => w.name).join(', ')}): 선순위면 소유권 잃을 수 있음`);
    if (/가등기/.test(g.purpose)) add('auction', `갑구 ${g.no}번 소유권이전 가등기(${g.date}, ${g.who.map(w => w.name).join(', ')}): 선순위면 인수`);
    if (/예고등기|환매/.test(g.purpose)) add('auction', `갑구 ${g.no}번 ${g.purpose}(${g.date})`);
    if (/신탁/.test(g.purpose) && !/말소/.test(g.purpose)) add('auction', `갑구 ${g.no}번 신탁등기(${g.date})`);
  }
  const taxSeize = regRows.filter(r => /압류/.test(r.kind) && /(시|군|구|국|세무서|공단|도)(\s|$|-)/.test(r.holder + ' '));
  if (taxSeize.length && privateMortgages.length) add('npl', `세금 압류 ${taxSeize.length}건(${taxSeize.map(r => r.holder).join(', ')}): 당해세는 근저당보다 먼저 배당돼 몫이 줄 수 있음`);
  if (owners.length > 1 || /지분/.test(info['매각대상'] || '')) add('auction', `지분: ${info['매각대상'] || ''}, 공유자 ${owners.map(o => o.name + (o.share ? '(' + o.share + ')' : '')).join(', ')}`);
  const allText = Object.values(S).map(s => JSON.stringify(s.tables)).join(' ').replace(/제시외건물\((포함|제외)\)/g, '') + ' ' + (info['매각대상'] || '');
  for (const [re, label] of [[/대지권\s*미등기/, '대지권 미등기'], [/토지\s*별도\s*등기/, '토지별도등기'], [/법정\s*지상권/, '법정지상권 성립 여지'], [/유치권/, '유치권 신고/주장'], [/분묘/, '분묘(기지권) 여부'], [/위반\s*건축물/, '위반건축물'], [/제시외/, '제시외 건물'], [/농지취득자격/, '농지취득자격증명 필요'], [/맹지/, '맹지']]) {
    if (re.test(allText) && !notes.some(n => re.test(n.text))) add('auction', `${label} 관련 기재 있음`);
  }
  if (fails >= 3) add('auction', `${fails}회 유찰, 최저가 감정가의 ${minPct || '?'}%`);

  // 배당 시뮬레이션 (최저가 낙찰 가정, 경매비용·당해세 제외)
  const addr = (listing && listing.address) || detail.address || '';
  // 낙찰가 예측
  const areaM2 = Number(((info['건물면적'] || info['토지면적'] || '').match(/([\d.]+)㎡/) || [])[1] || 0);
  const tradeTable = ((S['실거래가 정보'] || {}).tables || [])[0] || [];
  const trades = tradeTable.slice(1).map(r => ({ area: Number((r[1] || '').replace(/[^\d.]/g, '')), date: new Date((r[2] || '').replace('.', '-') + '-' + String(r[3] || '01').padStart(2, '0')), floor: r[4], price: Number((r[5] || '').replace(/[^\d]/g, '')) })).filter(t => t.price);
  const pred = predict({ info, schedule, comps, trades, use: info['용도'], areaM2 });
  // 경매 집행비용 추정 (감정료·송달료·신문공고료·수수료 등, 대략치)
  const cost = Math.round((2000000 + (appraisal || 0) * 0.003) / 1e4) * 1e4;
  const simPrice = pred ? pred.point : (minPrice || appraisal);
  const pool = Math.max(0, simPrice - cost);
  const sim = simulate({ price: pool, mortgages, tenants: tenantList, address: addr });
  sim.salePrice = simPrice; sim.cost = cost; sim.basis = pred ? '예측 낙찰가' : '최저가';
  const simNoFamily = tenantList.some(t => t.family && t.small) ? simulate({ price: pool, mortgages, tenants: tenantList, address: addr, excludeFamily: true }) : null;
  for (const pm of privateMortgages) {
    const who = pm.people.map(p => p.name).join(', ');
    const tag = `을구 ${pm.no}번 ${who}`;
    const got = sim.rows.find(r => r.key === 'm' + pm.no);
    if (!got) continue;
    let text = `${tag}: ${sim.basis} ${eok(sim.salePrice)} 기준 예상 배당 ${eok(got.paid)} / 최고액 ${eok(pm.maxAmount)}`;
    // 손실이 시작되는 낙찰가: 앞 순위 배당 합계 + 자기 채권
    const before = sim.rows.slice(0, sim.rows.indexOf(got)).reduce((a, r) => a + r.claim, 0);
    text += `. 전액 받으려면 낙찰가 ${eok(before + (pm.maxAmount || 0) + sim.cost)} 이상 필요`;
    if (simNoFamily) {
      const alt = simNoFamily.rows.find(r => r.key === 'm' + pm.no);
      const altBefore = simNoFamily.rows.slice(0, simNoFamily.rows.indexOf(alt)).reduce((a, r) => a + r.claim, 0);
      const fam = tenantList.filter(t => t.family && t.small).map(t => t.name).join(', ');
      text += `. 가족 임차인 ${fam} 배척 시 배당 ${eok(alt.paid)}`;
    }
    add('npl', text);
  }
  for (const n of tenantNotes.filter(n => n.level === 'npl')) add('npl', n.text);
  for (const pm of privateMortgages) for (const t of tenantList.filter(t => t.small)) {
    const r = smallRule(pm.date, addr, t.kind);
    if (!r) continue;
    const vsThis = Math.min(t.deposit, r.pay);
    if (vsThis > t.priority) add('npl', `을구 ${pm.no}번: ${pm.date} 설정이라 임차인 ${t.name}이 이 근저당보다 ${eok(vsThis)} 먼저 받음 (선순위 기준보다 ${eok(vsThis - t.priority)} 더 빠짐)`);
  }
  if (privateMortgages.length && tenantList.some(t => t.small && !t.family)) {
    const total = tenantList.filter(t => t.small).reduce((s, t) => s + t.priority, 0);
    add('npl', `소액임차인 최우선변제 약 ${eok(total)}이 개인 근저당보다 먼저 배당`);
  }

  const npl = nplVerdict({ privateMortgages, sim, eok });

  return {
    sim, simNoFamily, pred, npl,
    caseNo: (detail.caseLine || '').match(/\d{4}\s*타경\s*\d+/)?.[0].replace(/\s/g, '') || '',
    caseKind: (detail.caseLine || '').match(/\((임의|강제)\)/)?.[1] || '',
    dept: (detail.caseLine || '').replace(/^.*?\)\s*/, ''),
    court: detail.courtName || '', address: (listing && listing.address) || detail.address || '',
    info, appraisal, minPrice, minPct, next, fails, schedule, regRows, baseRight, baseDate,
    mortgages, privateMortgages, owners, tenantRows, notes,
    registries: registries.map(r => ({ label: r.parsed.kind || r.label, title: r.parsed.title, viewed: r.viewed })),
    regViewed: regKey ? (S[regKey].sub || '') : '',
    totalClaims: regKey ? (S[regKey].extra || '').match(/채권총액\s*:\s*([\d,]+원)/)?.[1] : '',
    generatedAt: new Date(),
    won, eok,
  };
}

// ---- NPL 수익 판정 ----
// 개인 근저당권을 사들여 배당으로 회수한다고 보고, 근저당별 예상 수익을 더해 판정합니다.
// 매입가는 원금 추정치(채권최고액 ÷ 1.2)로, 이전 비용은 등록면허세·교육세(최고액의 0.24%)와 법무비 30만원으로 잡습니다.
const NPL = { principalRatio: 1.2, transferTaxRate: 0.0024, legalFee: 300000, okFrom: 5e6, strongFrom: 2e7 };
function nplVerdict({ privateMortgages, sim, eok }) {
  const items = privateMortgages.map(pm => {
    const got = sim && sim.rows.find(r => r.key === 'm' + pm.no);
    const max = pm.maxAmount || 0;
    const buy = Math.round(max / NPL.principalRatio / 1e4) * 1e4;
    const cost = Math.round((max * NPL.transferTaxRate + NPL.legalFee) / 1e4) * 1e4;
    const paid = got ? got.paid : 0;
    return { no: pm.no, who: pm.people.map(p => p.name).join(', '), max, buy, cost, paid, profit: paid - buy - cost };
  });
  // 손해 나는 근저당은 사지 않는다고 보고, 수익 나는 것만 더합니다.
  const profit = items.reduce((s, x) => s + Math.max(0, x.profit), 0);
  const grade = !items.length || profit < NPL.okFrom ? 'bad' : profit < NPL.strongFrom ? 'ok' : 'strong';
  const label = { bad: '부적합', ok: '적합', strong: '적극추천' }[grade];
  const reason = !items.length ? '개인 근저당 없음' : `예상 수익 ${profit > 0 ? eok(profit) : '없음'}`;
  return { grade, label, profit, reason, items, rule: NPL };
}

module.exports = { analyze, won, eok };

// ---- 임차인 분석 ----
function parseTenantRow(r) {
  const dates = {};
  for (const [k, re] of [['move', /전입\s*([\d-]+)/], ['biz', /사업\s*([\d-]+)/], ['fixed', /확정\s*([\d-]+)/], ['claim', /배당\s*([\d-]+)/]]) {
    const m = (r[1] || '').match(re); if (m) dates[k] = m[1];
  }
  const nums = (r[4] || '').replace(/,/g, '').match(/\d+(?=원)/g) || [];
  return {
    name: (r[2] || '').trim(), raw: r, kind: /상가|점포|사업/.test(r[3] || '') ? 'shop' : 'house', use: r[3] || '',
    move: dates.move || dates.biz || '', fixed: dates.fixed || '', claim: dates.claim || '',
    deposit: nums[0] ? Number(nums[0]) : 0, rent: nums[1] ? Number(nums[1]) : 0,
    reported: /○|O|있음/.test(r[5] || ''), opposable: /^(O|○|있음|유)$/.test((r[6] || '').trim()), saNote: r[7] || '',
  };
}

const FAMILY_RE = /(모자|모녀|부자|부녀|부부|형제|자매|남매|배우자|처|남편|아들|딸|자녀|부친|모친|어머니|아버지|며느리|사위|시모|시부|장모|장인|친척|인척|가족|동생|언니|오빠|누나|형)(관계|이|임|으로|$|\s|,|\))/;

function analyzeTenants({ S, info, mortgages, baseDate, address, startDate, minPrice, appraisal }) {
  const sec = S['임차인현황'];
  const rows = sec ? sec.tables.flat() : [];
  const remarks = rows.filter(r => r[0] === '비고').map(r => r.slice(1).join(' ')).join(' ');
  const allText = Object.values(S).map(x => JSON.stringify(x.tables)).join(' ');
  const firstSecured = mortgages.filter(m => m.alive).map(m => m.date).sort()[0] || baseDate || '';
  const claimEnd = info['배당종기일'] || '';
  const notes = [];
  const tenants = rows.filter(r => r.length >= 7 && /^\d+$/.test(r[0])).map(parseTenantRow).map(t => {
    const deposit = t.kind === 'shop' ? t.deposit + t.rent * 100 : t.deposit;
    const r = smallRule(firstSecured, address, t.kind);
    t.rule = r; t.base = firstSecured;
    t.converted = t.kind === 'shop' ? deposit : null;
    t.small = !!(r && deposit > 0 && deposit <= r.limit);
    t.priority = t.small ? Math.min(t.deposit, r.pay) : 0;
    // 가족관계: 비고/현황조사 글에서 임차인 이름 근처의 관계어
    const near = [remarks, allText].join('\n').split(/[\n.\[\]"{}]/).filter(x => t.name && x.includes(t.name));
    const fam = near.map(x => x.match(FAMILY_RE)).find(Boolean);
    t.family = fam ? near.find(x => FAMILY_RE.test(x)).trim().slice(0, 80) : '';
    t.lateFixed = t.fixed && startDate && (new Date(startDate) - new Date(t.fixed)) / 864e5 <= 180 && t.fixed <= startDate;
    t.moveBeforeStart = t.move && startDate ? t.move < startDate : null;
    t.claimOk = t.claim && claimEnd ? t.claim <= claimEnd : !!t.claim;
    return t;
  });

  for (const t of tenants) {
    const dep = eok(t.deposit) + (t.rent ? `(월 ${eok(t.rent)})` : '');
    if (t.opposable) notes.push({ level: 'auction', text: `대항력 임차인 ${t.name}(보증금 ${dep}): 못 받은 보증금은 매수인 인수` });
    if (t.rule) {
      if (t.small) {
        const cond = [];
        if (t.moveBeforeStart === false) cond.push('전입이 경매개시결정 이후라 대상이 아님');
        if (!t.claim) cond.push('배당요구 기록이 없음');
        else if (!t.claimOk) cond.push('배당요구가 종기 이후임');
        if (cond.length) notes.push({ level: 'npl', text: `소액임차인 ${t.name} 최우선변제 다툼 소지: ${cond.join(', ')}` });
      } else if (t.deposit) {
        // 소액임차인 범위를 넘는 임차인은 권리상 문제가 아니라 표에만 둡니다.
      }
      // 지역 구분 메모는 임차인 표 아래 기준 문구로 대신합니다.
    }
    if (t.family) {
      notes.push({ level: 'auction', text: `가족 임차인 ${t.name}("${t.family}"): 가장임차인 여부 확인 필요 (보증금 이체·계약 시기·실거주)` });
    }
    if (t.lateFixed) notes.push({ level: 'npl', text: `임차인 ${t.name}: 확정일자(${t.fixed})가 경매개시(${startDate}) 직전. 배당 노린 임대차로 배당이의 다툼 소지` });
    if (t.family && t.small) notes.push({ level: 'npl', text: `가족 임차인 ${t.name}의 최우선변제(${eok(t.priority)})는 배당이의로 배척을 다퉈 볼 수 있음. 배척되면 근저당 몫이 늘어남` });
  }
  return { tenants, tenantNotes: notes };
}

// 최저가 기준 단순 배당: 담보권자마다 그 설정일 기준 최우선변제액을 먼저 떼고(매각가 1/2 한도),
// 담보물권·확정일자 임차인을 날짜순으로 배당. 선순위 담보가 다 받은 뒤 후순위 담보와는 그 설정일 기준으로 다시 비교.
function simulate({ price, mortgages, tenants, address, excludeFamily = false }) {
  const rows = [];
  let left = price || 0;
  const half = Math.floor((price || 0) / 2);
  const small = tenants.filter(t => t.deposit > 0 && !(excludeFamily && t.family) && t.moveBeforeStart !== false && t.claim);
  const paidSmall = new Map(small.map(t => [t, 0]));
  let smallTotal = 0;
  const topUp = (date, label) => {
    for (const t of small) {
      const r = smallRule(date, address, t.kind);
      const dep = t.kind === 'shop' ? t.deposit + t.rent * 100 : t.deposit;
      if (!r || dep > r.limit) continue;
      const target = Math.min(t.deposit, r.pay);
      let add = Math.max(0, target - paidSmall.get(t));
      add = Math.min(add, half - smallTotal, left);
      if (add <= 0) continue;
      paidSmall.set(t, paidSmall.get(t) + add); smallTotal += add; left -= add;
      rows.push({ key: 't' + t.name + date, order: label, name: t.name, claim: add, paid: add, tenant: t.name });
    }
  };
  const queue = [];
  for (const m of mortgages.filter(m => m.alive)) queue.push({ key: 'm' + m.no, date: m.date, mortgage: true, order: `을${m.no} 근저당`, name: m.holders.map(h => h.name).join(', '), claim: m.maxAmount || 0 });
  for (const t of tenants) {
    if (excludeFamily && t.family) continue;
    if (!t.fixed || !t.move || !t.claim) continue;
    queue.push({ key: 'u' + t.name, date: [t.fixed, nextDay(t.move)].sort()[1], order: '확정일자 임차인', name: t.name, tenantRef: t });
  }
  queue.sort((a, b) => a.date.localeCompare(b.date));
  let first = true;
  for (const q of queue) {
    if (q.mortgage) { topUp(q.date, first ? `최우선변제 (${q.date} 담보 기준)` : `최우선변제 추가 (${q.order} ${q.date} 기준)`); first = false; }
    const claim = q.tenantRef ? Math.max(0, q.tenantRef.deposit - (paidSmall.get(q.tenantRef) || 0)) : q.claim;
    const v = Math.max(0, Math.min(left, claim)); left -= v; rows.push({ ...q, claim, paid: v });
  }
  if (first) topUp(new Date().toISOString().slice(0, 10), '최우선변제 (담보 없음, 현재 기준)');
  return { price, rows, left, smallPaid: paidSmall };
}
function nextDay(d) { const x = new Date(d); x.setDate(x.getDate() + 1); return x.toISOString().slice(0, 10); }
