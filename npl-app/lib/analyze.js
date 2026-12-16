// 권리분석: 스피드옥션 상세 + 등기부 해석 → 개인근저당 목록과 주요사항(특이사항)
const { rule: smallRule } = require('./smalltenant');
const { predict } = require('./predict');
const won = n => (n == null ? '-' : n.toLocaleString('ko-KR') + '원');
const BUY_RATE = 0.8;

// 개인 근저당 NPL 수익 계산 (리포트 화면에서도 그대로 씀: 다른 함수에 기대지 않음)
function nplCalc(base, rate) {
  // rate: 모든 근저당에 같은 비율(숫자) 또는 근저당 번호별 비율 { 을구번호: 비율 }
  const rateOf = no => typeof rate === 'number' ? rate : (rate[no] ?? 0.8);
  const buyOf = (paid, no) => Math.round(paid * rateOf(no) / 1e4) * 1e4;
  const verdictOf = p => p < 5e6 ? '부적합' : p < 2e7 ? '적합' : '적극추천';
  const items = base.map(x => {
    const buy = buyOf(x.paid, x.no);
    const profit = x.paid - buy - x.fee;
    return { ...x, rate: rateOf(x.no), full: x.maxAmount > 0 && x.paid >= x.maxAmount, buy, profit, verdict: verdictOf(profit), altProfit: x.altPaid != null ? x.altPaid - buyOf(x.altPaid, x.no) - x.fee : null };
  });
  const own = items.filter(x => x.private !== false);
  const best = own.reduce((b, x) => (!b || x.profit > b.profit ? x : b), null);
  const profit = own.reduce((s, x) => s + x.profit, 0);
  return {
    buyRate: typeof rate === 'number' ? rate : null, items, profit, best, count: own.length,
    altProfit: own.some(x => x.altProfit != null) ? own.reduce((s, x) => s + (x.altProfit != null ? x.altProfit : x.profit), 0) : null,
    verdict: own.length > 1 ? best.verdict : verdictOf(profit),
  };
}

const eok = function eok(n) {
  if (n == null) return '-';
  if (!n) return '0원';
  if (n < 0) return '-' + eok(-n);
  const e = Math.floor(n / 1e8), m = Math.round((n % 1e8) / 1e4);
  return (e ? e + '억' : '') + (m ? (e ? ' ' : '') + m.toLocaleString('ko-KR') + '만' : '') + '원' || '0원';
};
const num = s => { const m = (s || '').replace(/,/g, '').match(/(\d+)\s*원/); return m ? Number(m[1]) : null; };
const daysBetween = (a, b) => (new Date(b) - new Date(a)) / 864e5;
const none = s => !s || /해당\s*사항\s*없음|^없음$|^-$/.test(s.replace(/\s/g, '') ? s.trim() : '');

function table(sec, idx = 0) { return (sec && sec.tables[idx]) || []; }

function analyze({ detail, registries, listing, comps = [], tradeHistory = null }) {
  const info = detail.info || {};
  const S = detail.sections || {};
  const notes = []; // {level:'private'|'normal', text}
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
    add('private', `${tag}: 개인 근저당권 채권최고액 ${eok(m.maxAmount)} (${m.date} 설정${m.regLabel ? ', ' + m.regLabel + ' 등기' : ''})`);
    if (pm.rowFromSA && /인수/.test(pm.rowFromSA.status)) add('private', `${tag}: 말소기준보다 앞서 매수인이 인수하는 근저당입니다.`);
    if (baseRight && baseRight.gubun === '을' + m.no) add('private', `${tag}: 이 개인 근저당이 말소기준권리입니다.`);
    // 배당 가능성 (최저가·감정가 대비 선순위 합계, 경매비용·당해세 제외한 단순 비교)
    const ref = minPrice || appraisal;
    if (ref) {
      if (before >= ref) add('private', `${tag}: 앞 순위 채권최고액 합계(${eok(before)})가 현재 최저가(${eok(ref)})보다 많아, 최저가 근처에서 낙찰되면 배당을 거의 못 받을 수 있습니다.`);
      else if (before + (m.maxAmount || 0) > ref) add('private', `${tag}: 현재 최저가(${eok(ref)}) 기준으로는 최대 약 ${eok(ref - before)}만 배당될 수 있습니다.`);
    }
    for (const h of m.history) {
      if (h.to && people.some(p => h.to.includes(p.name))) add('private', `${tag}: ${h.date} ${h.from}에서 ${h.to}(으)로 근저당권 이전 (${h.cause.replace(/^\d{4}년\d{1,2}월\d{1,2}일/, '')}). 채권을 사들인 개인일 수 있습니다.`);
      else if (h.to) add('private', `${tag}: ${h.date} 근저당권 이전 ${h.from} → ${h.to}`);
    }
    for (const p of m.pledges) add('private', `${tag}: 근질권 설정 (${p.date}${p.holders.length ? ', 질권자 ' + p.holders.map(x => x.name).join(', ') : ''})`);
    if (startDate && m.date && daysBetween(m.date, startDate) >= 0 && daysBetween(m.date, startDate) <= 365) add('private', `${tag}: 경매개시결정(${startDate}) 1년 이내에 설정되어 진정한 채권인지 확인이 필요합니다.`);
    if (m.debtor && !m.debtor.split(/,\s*/).some(d => ownerNames.has(d.replace(/\s/g, '')))) add('private', `${tag}: 채무자(${m.debtor})가 소유자와 달라 물상보증 근저당입니다.`);
    if (creditor && people.some(p => creditor.includes(p.name))) add('private', `${tag}: 이 개인 근저당권자가 경매를 신청한 채권자입니다.`);
    if (m.jointCollateral) add('private', `${tag}: 공동담보 ${m.jointCollateral}`);
  }

  // 일반 특이사항
  const spec = S['명세서 요약사항'];
  if (spec) for (const r of table(spec)) {
    if (r.length < 2) continue;
    if (/소멸되지 않는/.test(r[0]) && !none(r[1])) add('normal', `매각으로 소멸되지 않는 권리: ${r[1]}`);
    if (/지상권/.test(r[0]) && !none(r[1])) add('normal', `설정된 것으로 보는 지상권: ${r[1]}`);
    if (/주의사항/.test(r[0]) && !none(r[1])) for (const line of r[1].split(/\s*(?=\d+\.\s)|\s*(?=※)/).map(s => s.trim()).filter(Boolean)) add('normal', `명세서 주의사항: ${line.replace(/으\s+로/g, '으로')}`);
  }
  for (const r of regRows) if (/인수/.test(r.status) && !privateMortgages.some(p => r.gubun === '을' + p.no)) add('normal', `${r.gubun} ${r.kind} ${r.holder} ${r.amount}: 매수인 인수 권리`);
  const { tenants: tenantList, tenantNotes } = analyzeTenants({ S, info, mortgages, baseDate, address: (listing && listing.address) || detail.address || '', startDate, minPrice, appraisal });
  // 임차인 쟁점(가족 임차인 등)은 일반 특이사항 맨 앞에
  { const tn = tenantNotes.filter(n => n.level === 'normal').sort((x, y) => /가족/.test(y.text) - /가족/.test(x.text));
    const at = notes.findIndex(x => x.level === 'normal'); notes.splice(at < 0 ? notes.length : at, 0, ...tn); }
  const tenantRows = tenantList;
  for (const reg of registries) for (const g of reg.parsed.gap.filter(g => g.alive)) {
    if (/가처분/.test(g.purpose)) add('normal', `갑구 ${g.no}번 가처분 (${g.date}, ${g.who.map(w => w.name).join(', ')})`);
    if (/가등기/.test(g.purpose)) add('normal', `갑구 ${g.no}번 소유권이전청구권 가등기 (${g.date}, ${g.who.map(w => w.name).join(', ')})`);
    if (/예고등기|환매/.test(g.purpose)) add('normal', `갑구 ${g.no}번 ${g.purpose} (${g.date})`);
    if (/신탁/.test(g.purpose) && !/말소/.test(g.purpose)) add('normal', `갑구 ${g.no}번 신탁등기 (${g.date})`);
  }
  const taxSeize = regRows.filter(r => /압류/.test(r.kind) && /(시|군|구|국|세무서|공단|도)(\s|$|-)/.test(r.holder + ' '));
  if (taxSeize.length && privateMortgages.length) add('normal', `세금 압류 ${taxSeize.length}건 (${taxSeize.map(r => r.holder).join(', ')}): 당해세는 근저당보다 먼저 배당될 수 있습니다.`);
  if (owners.length > 1 || /지분/.test(info['매각대상'] || '')) add('normal', `지분 관련: 매각대상 ${info['매각대상'] || ''}, 공유자 ${owners.map(o => o.name + (o.share ? '(' + o.share + ')' : '')).join(', ')}`);
  const allText = Object.values(S).map(s => JSON.stringify(s.tables)).join(' ').replace(/제시외건물\((포함|제외)\)/g, '') + ' ' + (info['매각대상'] || '');
  for (const [re, label] of [[/대지권\s*미등기/, '대지권 미등기'], [/토지\s*별도\s*등기/, '토지별도등기'], [/법정\s*지상권/, '법정지상권 성립 여지'], [/유치권/, '유치권 신고/주장'], [/분묘/, '분묘(기지권) 여부'], [/위반\s*건축물/, '위반건축물'], [/제시외/, '제시외 건물'], [/농지취득자격/, '농지취득자격증명 필요'], [/맹지/, '맹지']]) {
    if (re.test(allText) && !notes.some(n => re.test(n.text))) add('normal', `${label} 관련 기재가 있습니다.`);
  }
  if (fails >= 3) add('normal', `${fails}회 유찰되어 최저가가 감정가의 ${minPct || '?'}%까지 내려왔습니다.`);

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
    let text = `${tag}: ${sim.basis} ${eok(sim.salePrice)}에 낙찰되면 예상 배당 ${eok(got.paid)}, 손실 ${eok((pm.maxAmount || 0) - got.paid)} (채권최고액 ${eok(pm.maxAmount)} 기준, 경매비용 약 ${eok(sim.cost)} 차감, 당해세 제외)`;
    // 손실이 시작되는 낙찰가: 앞 순위 배당 합계 + 자기 채권
    const before = sim.rows.slice(0, sim.rows.indexOf(got)).reduce((a, r) => a + r.claim, 0);
    text += `. 낙찰가가 ${eok(before + (pm.maxAmount || 0) + sim.cost)} 아래로 내려가면 배당이 줄기 시작합니다`;
    if (simNoFamily) {
      const alt = simNoFamily.rows.find(r => r.key === 'm' + pm.no);
      const altBefore = simNoFamily.rows.slice(0, simNoFamily.rows.indexOf(alt)).reduce((a, r) => a + r.claim, 0);
      const fam = tenantList.filter(t => t.family && t.small).map(t => t.name).join(', ');
      text += `. 가족 임차인 ${fam}의 최우선변제가 배척되면 배당은 ${eok(alt.paid)}까지 늘어나고, 손실이 시작되는 낙찰가는 ${eok(altBefore + (pm.maxAmount || 0) + sim.cost)}입니다`;
    }
    add('private', text + '.');
  }
  // NPL 수익 판정: 개인 근저당 채권을 사서 배당으로 회수한다고 보고
  // 수익 = 예상 배당 − 채권 매입가(예상 배당의 BUY_RATE, 기본 80%) − 근저당 이전비용(채권최고액 0.24% + 법무사 등 30만원)
  // 리포트 화면에서 비율을 바꾸면 같은 nplCalc로 다시 계산한다.
  // 개인 근저당마다 따로 분석
  const nplBase = privateMortgages.map(m => {
    const got = sim.rows.find(r => r.key === 'm' + m.no);
    if (!got) return null;
    const alt = simNoFamily && simNoFamily.rows.find(r => r.key === 'm' + m.no);
    const fee = Math.round(((m.maxAmount || 0) * 0.0024 + 300000) / 1e4) * 1e4;
    const before = sim.rows.slice(0, sim.rows.indexOf(got)).reduce((t, r) => t + r.claim, 0);
    const people = m.holders.filter(h => h.individual);
    return {
      no: m.no, who: m.holders.map(h => h.name).join(', '), private: people.length > 0,
      rank: sim.rows.indexOf(got) + 1, date: m.date, maxAmount: m.maxAmount || 0, before,
      breakEven: before + (m.maxAmount || 0) + sim.cost,
      paid: got.paid, fee, altPaid: alt ? alt.paid : null,
    };
  }).filter(Boolean);
  const npl = privateMortgages.length ? nplCalc(nplBase, BUY_RATE) : null;
  if (npl) {
    add('private', `개인 근저당의 실제 채권액은 채권최고액보다 적은 경우가 많습니다(보통 원금의 120~130%로 설정). 매입 전 채권계산서·차용증·이자 약정으로 실제 청구 가능액을 확인해야 하고, 그보다 많이 배당받을 수는 없습니다.`);
    add('private', `채권을 사면 근저당권 이전등기와 함께 채무자에게 양도 통지(또는 승낙)를 해야 배당기일에 매입자 이름으로 배당받을 수 있습니다. 배당요구 종기 전후 이전 시점도 확인하세요.`);
  }
  for (const n of tenantNotes.filter(n => n.level === 'private')) add('private', n.text);
  for (const pm of privateMortgages) for (const t of tenantList.filter(t => t.small)) {
    const r = smallRule(pm.date, addr, t.kind);
    if (!r) continue;
    const vsThis = Math.min(t.deposit, r.pay);
    if (vsThis > t.priority) add('private', `을구 ${pm.no}번 ${pm.people.map(p => p.name).join(', ')}: 이 근저당은 ${pm.date}(${r.from} 개정 이후)에 설정돼, 임차인 ${t.name}은 이 근저당보다 ${eok(vsThis)}까지 먼저 받습니다. 선순위 담보(${t.base}) 기준 ${eok(t.priority)}과의 차액 ${eok(vsThis - t.priority)}은 이 개인 근저당 몫에서 빠집니다.`);
  }
  if (privateMortgages.length && tenantList.some(t => t.small && !t.family)) {
    const total = tenantList.filter(t => t.small).reduce((s, t) => s + t.priority, 0);
    add('private', `소액임차인 최우선변제 약 ${eok(total)}이 개인 근저당보다 먼저 배당됩니다.`);
  }

  return {
    sim, simNoFamily, pred, tradeHistory, areaM2, npl,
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

module.exports = { analyze, won, eok, simulate, nextDay, nplCalc, BUY_RATE };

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
    if (t.opposable) notes.push({ level: 'normal', text: `대항력 있는 임차인 ${t.name} (보증금 ${dep}): 배당받지 못한 보증금을 매수인이 떠안을 수 있습니다.` });
    if (t.rule) {
      const basis = `최선순위 담보 ${t.base || '없음'} 기준 ${t.rule.region} ${t.kind === 'shop' ? '상가' : '주택'} 소액임차인 범위 ${eok(t.rule.limit)} 이하, 최우선변제 ${eok(t.rule.pay)}`;
      if (t.small) {
        const cond = [];
        if (t.moveBeforeStart === false) cond.push('전입이 경매개시결정 이후라 대상이 아님');
        if (!t.claim) cond.push('배당요구 기록이 없음');
        else if (!t.claimOk) cond.push('배당요구가 종기 이후임');
        notes.push({ level: 'normal', text: `임차인 ${t.name}: 보증금 ${dep}${t.converted ? ' (환산보증금 ' + eok(t.converted) + ')' : ''}이라 소액임차인에 해당하고, 최선순위 담보보다 ${eok(t.priority)}까지 먼저 받습니다 (${basis}). 그 뒤 개정 기준 이후 설정된 후순위 담보와는 그 설정일 기준으로 다시 비교합니다${cond.length ? '. 다만 ' + cond.join(', ') : ''}.` });
      } else if (t.deposit) {
        notes.push({ level: 'normal', text: `임차인 ${t.name}: 보증금 ${dep}${t.converted ? ' (환산 ' + eok(t.converted) + ')' : ''}은 소액임차인 범위(${eok(t.rule.limit)})를 넘어 최우선변제 대상이 아닙니다 (${t.rule.region}, ${t.base || '현재'} 기준).` });
      }
      for (const n of t.rule.regionNotes) notes.push({ level: 'normal', text: `임차인 ${t.name}: ${n}.` });
    }
    if (t.family) {
      notes.push({ level: 'normal', text: `임차인 ${t.name}은(는) 소유자·채무자의 가족입니다 ("${t.family}"). 가족 간 임대차는 실제 보증금 지급과 차임 지급이 없으면 가장임차인으로 보아 ${t.small ? '최우선변제가 부정될 수 있어, 소액임차인으로 인정되는지가 이 사건의 핵심 쟁점입니다' : '배당에서 배척될 수 있습니다'}. 보증금 이체 내역, 계약서 작성 시기, 실제 거주 여부를 확인해야 합니다.` });
    }
    if (t.lateFixed) notes.push({ level: 'normal', text: `임차인 ${t.name}: 확정일자(${t.fixed})가 경매개시결정(${startDate}) 직전에 받아져 배당을 노린 임대차인지 의심받을 수 있습니다.` });
    if (t.family && t.small) notes.push({ level: 'private', text: `가족 임차인 ${t.name}의 최우선변제금은 근저당보다 먼저 배당되므로, 근저당권자(채권 매입자 포함)는 배당이의로 배척을 다퉈 볼 수 있습니다.` });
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
