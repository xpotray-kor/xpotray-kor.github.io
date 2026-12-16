// 권리분석: 스피드옥션 상세 + 등기부 해석 → 개인근저당 목록과 주요사항(특이사항)
const won = n => (n == null ? '-' : n.toLocaleString('ko-KR') + '원');
const eok = n => {
  if (n == null) return '-';
  const e = Math.floor(n / 1e8), m = Math.round((n % 1e8) / 1e4);
  return (e ? e + '억' : '') + (m ? (e ? ' ' : '') + m.toLocaleString('ko-KR') + '만' : '') + '원' || '0원';
};
const num = s => { const m = (s || '').replace(/,/g, '').match(/(\d+)\s*원/); return m ? Number(m[1]) : null; };
const daysBetween = (a, b) => (new Date(b) - new Date(a)) / 864e5;
const none = s => !s || /해당\s*사항\s*없음|^없음$|^-$/.test(s.replace(/\s/g, '') ? s.trim() : '');

function table(sec, idx = 0) { return (sec && sec.tables[idx]) || []; }

function analyze({ detail, registries, listing }) {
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
  const tenants = table(S['임차인현황'], 1).length ? table(S['임차인현황'], 1) : table(S['임차인현황']);
  const tenantRows = tenants.filter(r => r.length >= 7 && /^\d+$/.test(r[0]));
  for (const t of tenantRows) if (/^(O|○|있음|유)$/.test((t[6] || '').trim())) add('normal', `대항력 있는 임차인 ${t[2]} (보증금 ${t[4] || '미상'}): 배당받지 못한 보증금을 매수인이 떠안을 수 있습니다.`);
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

  return {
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

module.exports = { analyze, won, eok };
