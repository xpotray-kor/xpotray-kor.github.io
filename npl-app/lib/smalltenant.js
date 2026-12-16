// 소액임차인 최우선변제 기준표 (주택임대차보호법·상가건물임대차보호법 시행령 연혁)
// 기준일은 최선순위 담보물권(근저당 등) 설정일. 금액 단위: 만원. 참고용이며 입찰 전 원문 확인 필요.
const HOUSE = [
  { from: '1990-02-19', seoul: [2000, 700], dense: [2000, 700], metro: [2000, 700], etc: [1500, 500] },
  { from: '1995-10-19', seoul: [3000, 1200], dense: [3000, 1200], metro: [3000, 1200], etc: [2000, 800] },
  { from: '2001-09-15', seoul: [4000, 1600], dense: [4000, 1600], metro: [3500, 1400], etc: [3000, 1200] },
  { from: '2008-08-21', seoul: [6000, 2000], dense: [6000, 2000], metro: [5000, 1700], etc: [4000, 1400] },
  { from: '2010-07-26', seoul: [7500, 2500], dense: [6500, 2200], metro: [5500, 1900], etc: [4000, 1400] },
  { from: '2014-01-01', seoul: [9500, 3200], dense: [8000, 2700], metro: [6000, 2000], etc: [4500, 1500] },
  { from: '2016-03-31', seoul: [10000, 3400], dense: [8000, 2700], metro: [6000, 2000], etc: [5000, 1700] },
  { from: '2018-09-18', seoul: [11000, 3700], dense: [10000, 3400], metro: [6000, 2000], etc: [5000, 1700] },
  { from: '2021-05-11', seoul: [15000, 5000], dense: [13000, 4300], metro: [7000, 2300], etc: [6000, 2000] },
  { from: '2023-02-21', seoul: [16500, 5500], dense: [14500, 4800], metro: [8500, 2800], etc: [7500, 2500] },
];
// 상가: 환산보증금(보증금 + 월세×100) 기준
const SHOP = [
  { from: '2002-11-01', seoul: [4500, 1350], dense: [3900, 1170], metro: [3000, 900], etc: [2500, 750] },
  { from: '2010-07-26', seoul: [5000, 1500], dense: [4500, 1350], metro: [3000, 900], etc: [2500, 750] },
  { from: '2014-01-01', seoul: [6500, 2200], dense: [5500, 1900], metro: [3800, 1300], etc: [3000, 1000] },
];

// 수도권 과밀억제권역 (시 단위로 단순화)
const DENSE = /인천|의정부|구리|남양주|하남|고양|수원|성남|안양|부천|광명|과천|의왕|군포|시흥/;
const METRO = /부산|대구|광주광역시|대전|울산/;

function region(address, date, kind) {
  const a = address || '';
  const notes = [];
  if (/서울/.test(a)) return { key: 'seoul', label: '서울', notes };
  if (/인천/.test(a) && /강화군|옹진군/.test(a)) return { key: kind === 'shop' ? 'etc' : 'etc', label: '인천 강화·옹진(그 밖의 지역)', notes };
  if (DENSE.test(a)) {
    if (/남양주|시흥/.test(a)) notes.push('남양주·시흥은 일부 지역만 과밀억제권역이라 확인이 필요합니다');
    return { key: 'dense', label: '수도권 과밀억제권역', notes };
  }
  if (kind === 'house') {
    if (/세종/.test(a) || /용인|화성/.test(a)) return date >= '2018-09-18' ? { key: 'dense', label: '과밀억제권역 준용(세종·용인·화성)', notes } : (/세종/.test(a) && date >= '2016-03-31' ? { key: 'metro', label: '광역시 준용(세종)', notes } : /용인/.test(a) && date >= '2010-07-26' ? { key: 'metro', label: '광역시 준용(용인)', notes } : { key: 'etc', label: '그 밖의 지역', notes });
    if (/김포/.test(a)) return date >= '2021-05-11' ? { key: 'dense', label: '과밀억제권역 준용(김포)', notes } : date >= '2010-07-26' ? { key: 'metro', label: '광역시 준용(김포)', notes } : { key: 'etc', label: '그 밖의 지역', notes };
    if (/안산/.test(a) && date >= '2010-07-26') return { key: 'metro', label: '광역시 준용(안산)', notes };
    if (/경기도?\s*광주/.test(a) && date >= '2010-07-26') return { key: 'metro', label: '광역시 준용(경기 광주)', notes };
    if (/파주/.test(a) && date >= '2018-09-18') return { key: 'metro', label: '광역시 준용(파주)', notes };
    if (/이천|평택/.test(a) && date >= '2021-05-11') return { key: 'metro', label: '광역시 준용(이천·평택)', notes };
  }
  if (METRO.test(a) || /광주광역시/.test(a)) {
    if (/군\s/.test(a.replace(/^.*?광역시\s*/, '') + ' ') && /^\S+광역시\s+\S+군/.test(a)) return { key: 'etc', label: '광역시 군 지역(그 밖의 지역)', notes };
    return { key: 'metro', label: '광역시', notes };
  }
  return { key: 'etc', label: '그 밖의 지역', notes };
}

function rule(baseDate, address, kind = 'house') {
  const table = kind === 'shop' ? SHOP : HOUSE;
  const d = baseDate || new Date().toISOString().slice(0, 10);
  const row = [...table].reverse().find(r => d >= r.from);
  if (!row) return null;
  const reg = region(address, d, kind);
  const [limit, pay] = row[reg.key];
  return { from: row.from, region: reg.label, regionNotes: reg.notes, limit: limit * 1e4, pay: pay * 1e4, kind };
}

module.exports = { rule, region, HOUSE, SHOP, DENSE, METRO };
