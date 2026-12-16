// 등기사항전부증명서(PDF) 해석: 갑구·을구 항목, 말소되지 않은 권리, 근저당권자 인적사항
let pdfjsPromise = null;
const loadPdfjs = () => (pdfjsPromise ||= import('pdfjs-dist/legacy/build/pdf.mjs'));

async function pdfLines(buf) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, verbosity: 0, isEvalSupported: false }).promise;
  const lines = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const tc = await pg.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let r = rows.find(r => Math.abs(r.y - y) <= 2.5);
      if (!r) { r = { y, items: [] }; rows.push(r); }
      r.items.push({ x, s: it.str.trim() });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      lines.push({ page: i, items: r.items, text: r.items.map(t => t.s).join(' ') });
    }
  }
  return lines;
}

const NOISE = [/^열\s*람\s*용$/, /^열람일시/, /^\d+\/\d+$/, /^\*\s/, /^출력일시/, /^관할등기소/, /이\s*하\s*여\s*백/];
const isNoise = l => NOISE.some(re => re.test(l.text)) || (/^\[(집합건물|건물|토지)\]/.test(l.text) && l.items[0].x < 40) || /^순위번호/.test(l.text) || /^고유번호/.test(l.text);

const KEYS = ['채권최고액', '채무자', '근저당권자', '전세금', '전세권자', '채권자', '권리자', '소유자', '공유자', '수탁자', '가등기권자', '지상권자', '목적', '범위', '존속기간', '지료', '청구금액', '채권액', '이자', '변제기', '피보전권리', '금지사항', '질권자', '채권액', '거래가액', '공동담보', '공동전세', '신탁원부', '임차보증금', '차임', '임차권자'];
const keyOf = s => KEYS.find(k => s.startsWith(k + ' ') || s === k);

function cols(line) {
  const c = { no: [], purpose: [], receipt: [], cause: [], rights: [] };
  for (const it of line.items) {
    if (it.x < 72) c.no.push(it.s);
    else if (it.x < 176) c.purpose.push(it.s);
    else if (it.x < 258) c.receipt.push(it.s);
    else if (it.x < 340) c.cause.push(it.s);
    else c.rights.push(it.s);
  }
  return c;
}

function parseBody(lines) {
  const entries = { gap: [], eul: [] };
  let sec = null, cur = null;
  for (const l of lines) {
    if (/주요\s*등기사항\s*요약/.test(l.text)) break;
    if (/【/.test(l.text) && /갑/.test(l.text) && /구/.test(l.text)) { sec = 'gap'; cur = null; continue; }
    if (/【/.test(l.text) && /을/.test(l.text) && /구/.test(l.text)) { sec = 'eul'; cur = null; continue; }
    if (/【/.test(l.text)) { sec = null; continue; }
    if (!sec || isNoise(l)) continue;
    const c = cols(l);
    const no = c.no.join(' ');
    if (/^\d+(-\d+)?$/.test(no)) {
      cur = { no, purpose: [], receipt: [], cause: [], rights: [] };
      entries[sec].push(cur);
    }
    if (!cur) continue;
    for (const k of ['purpose', 'receipt', 'cause']) if (c[k].length) cur[k].push(c[k].join(' '));
    if (c.rights.length) cur.rights.push(c.rights.join(' '));
  }
  for (const list of Object.values(entries)) for (const e of list) {
    e.purposeText = e.purpose.join('');
    e.date = (e.receipt.join(' ').match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/) || []).slice(1).map(Number);
    e.dateStr = e.date.length ? `${e.date[0]}-${String(e.date[1]).padStart(2, '0')}-${String(e.date[2]).padStart(2, '0')}` : '';
    e.causeText = e.cause.join('');
    e.fields = parseFields(e.rights);
  }
  return entries;
}

// 권리자 및 기타사항 → { 채권최고액: [...], 근저당권자: [{name,id,address}], ... }
function parseFields(rights) {
  const f = {}; let key = null;
  for (const raw of rights) {
    const s = raw.trim();
    const k = keyOf(s);
    if (k) { key = k; (f[k] ||= []).push(s.slice(k.length).trim()); }
    else if (key) f[key].push(s);
    else (f._ ||= []).push(s);
  }
  return f;
}

const ID_RE = /(\d{6}-[\d*]{7})/;
function persons(values) {
  const out = []; let cur = null;
  for (const v of values || []) {
    const m = v.match(/^(.*?)\s*(\d{6}-[\d*]{7})\s*(.*)$/);
    if (m && m[1]) {
      cur = { name: m[1].replace(/^지분\s*[\d분의\s]+/, '').trim(), share: (m[1].match(/지분\s*([\d분의\s]+)/) || [])[1], id: m[2], address: m[3] ? [m[3]] : [] };
      out.push(cur);
    } else if (cur && !cur.id && /^\d{6}-[\d*]{7}/.test(v)) {
      const mm = v.match(/^(\d{6}-[\d*]{7})\s*(.*)$/);
      cur.id = mm[1]; if (mm[2]) cur.address.push(mm[2]);
    } else if (cur) cur.address.push(v);
    else if (v && !ID_RE.test(v)) { cur = { name: v.trim(), id: '', address: [] }; out.push(cur); }
  }
  for (const p of out) {
    p.name = p.name.replace(/\s+\d+$/, '');
    p.address = p.address.join(' ').replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
    p.individual = /\*{7}$/.test(p.id) || /^\d{6}-[1-4]/.test(p.id) && !/^\d{6}-0/.test(p.id) && !isCorp(p.name);
    if (isCorp(p.name)) p.individual = false;
    p.birth = p.individual && p.id ? birthOf(p.id) : '';
  }
  return out;
}

const CORP = /주식회사|\(주\)|은행|금고|조합|농협|수협|신협|공사|공단|캐피탈|대부|보험|신탁|저축|증권|유한|합자|재단|사단|법인|회사|투자|자산|펀드|유동화|에셋|파이낸셜|카드|국가|대한민국|시$|군$|구$|도$|세무서|공제|(?:^|\s)\S+부$/;
function isCorp(name) { return CORP.test(name || ''); }

function birthOf(id) {
  const m = id.match(/^(\d{2})(\d{2})(\d{2})-([\d*])/);
  if (!m) return '';
  let yy = +m[1];
  let century;
  if (m[4] === '1' || m[4] === '2' || m[4] === '5' || m[4] === '6') century = 1900;
  else if (m[4] === '3' || m[4] === '4' || m[4] === '7' || m[4] === '8') century = 2000;
  else century = yy > (new Date().getFullYear() % 100) ? 1900 : 2000;
  return `${century + yy}-${m[2]}-${m[3]}`;
}

const money = s => { const m = (s || '').replace(/\s/g, '').match(/금?([\d,]+)원/); return m ? Number(m[1].replace(/,/g, '')) : null; };

// 주요 등기사항 요약: 말소되지 않은 권리의 순위번호
function parseSummary(lines) {
  const i = lines.findIndex(l => /주요\s*등기사항\s*요약/.test(l.text));
  if (i < 0) return null;
  const s = { owners: [], gap: new Set(), eul: new Set() };
  let part = 0;
  for (const l of lines.slice(i + 1)) {
    if (/^1\.\s*소유지분현황/.test(l.text)) { part = 1; continue; }
    if (/^2\.\s*소유지분을 제외/.test(l.text)) { part = 2; continue; }
    if (/^3\.\s*\(근\)저당권/.test(l.text)) { part = 3; continue; }
    if (/참\s*고\s*사\s*항/.test(l.text)) { part = 0; continue; }
    if (!part || isNoise(l) || /^등기명의인/.test(l.text)) continue;
    const first = l.items[0];
    if (part === 1) {
      const m = l.text.match(/^(.+?)\s*\((소유자|공유자)\)\s*(\d{6}-[\d*]{7})?\s*(\S+)?/);
      if (m) s.owners.push({ name: m[1].trim(), role: m[2], id: m[3] || '', share: m[4] || '' });
    } else if (first.x < 72 && /^\d+(-\d+)?$/.test(first.s)) {
      (part === 2 ? s.gap : s.eul).add(first.s);
    }
  }
  return s;
}

async function parseRegistry(buf) {
  const lines = await pdfLines(buf);
  const kind = (lines.find(l => /^\[(집합건물|건물|토지)\]/.test(l.text)) || { text: '' }).text.match(/^\[(집합건물|건물|토지)\]/);
  const body = parseBody(lines);
  const summary = parseSummary(lines);

  // 말소 여부: 요약표가 있으면 요약표 기준, 없으면 "N번...말소" 기록 기준
  const cancelled = { gap: new Set(), eul: new Set() };
  for (const sec of ['gap', 'eul']) {
    for (const e of body[sec]) {
      const m = e.purposeText.match(/^(\d+(?:-\d+)?)번.*말소$/);
      if (m) { cancelled[sec].add(m[1]); cancelled[sec].add(e.no); }
    }
  }
  const alive = (sec, e) => {
    const base = e.no.split('-')[0];
    if (summary && summary[sec].size + (sec === 'eul' ? 0 : 0) >= 0 && (summary.gap.size || summary.eul.size || summary.owners.length)) {
      if (summary[sec].has(e.no) || summary[sec].has(base)) return !cancelled[sec].has(e.no);
      // 소유권 이전 항목은 요약표 2번에 안 나옴
      if (sec === 'gap' && /소유권/.test(e.purposeText) && !/말소/.test(e.purposeText)) return !cancelled[sec].has(e.no);
      return false;
    }
    return !cancelled[sec].has(e.no) && !cancelled[sec].has(base) && !/말소$/.test(e.purposeText);
  };

  // 을구 (근)저당권 정리 (부기등기 이전·변경 반영)
  const mortgages = [];
  for (const e of body.eul) {
    if (e.no.includes('-')) continue;
    if (!/근저당권설정|저당권설정/.test(e.purposeText) || /말소/.test(e.purposeText)) continue;
    const subs = body.eul.filter(x => x.no.startsWith(e.no + '-'));
    let holders = persons(e.fields['근저당권자'] || e.fields['저당권자']);
    let max = money((e.fields['채권최고액'] || [])[0]) ?? money((e.fields['채권액'] || [])[0]);
    const history = [];
    const pledges = [];
    for (const s of subs) {
      if (/이전/.test(s.purposeText) && s.fields['근저당권자']) {
        const to = persons(s.fields['근저당권자']);
        history.push({ no: s.no, date: s.dateStr, cause: s.causeText, from: holders.map(h => h.name).join(', '), to: to.map(h => h.name).join(', ') });
        holders = to;
      } else if (/변경/.test(s.purposeText) && s.fields['채권최고액']) {
        const nm = money(s.fields['채권최고액'][0]);
        history.push({ no: s.no, date: s.dateStr, cause: '채권최고액 변경 ' + (nm ? nm.toLocaleString() + '원' : '') });
        if (nm) max = nm;
      } else if (/질권/.test(s.purposeText)) {
        pledges.push({ no: s.no, date: s.dateStr, holders: persons(s.fields['채권자'] || s.fields['질권자']), amount: money((s.fields['채권액'] || [])[0]) });
      }
    }
    mortgages.push({
      no: e.no, date: e.dateStr, purpose: e.purposeText, cause: e.causeText,
      maxAmount: max, debtor: persons(e.fields['채무자']).map(p => p.name).join(', '),
      holders, history, pledges,
      jointCollateral: (e.fields['공동담보'] || []).join(' '),
      alive: alive('eul', e),
    });
  }

  const gapEntries = body.gap.map(e => ({
    no: e.no, date: e.dateStr, purpose: e.purposeText, cause: e.causeText,
    who: persons(e.fields['채권자'] || e.fields['권리자'] || e.fields['가등기권자'] || e.fields['소유자'] || e.fields['공유자'] || e.fields['수탁자']),
    claim: money((e.fields['청구금액'] || [])[0]),
    alive: alive('gap', e),
  }));
  const eulEntries = body.eul.map(e => ({
    no: e.no, date: e.dateStr, purpose: e.purposeText, cause: e.causeText,
    who: persons(e.fields['근저당권자'] || e.fields['전세권자'] || e.fields['지상권자'] || e.fields['임차권자'] || e.fields['채권자'] || e.fields['권리자']),
    alive: alive('eul', e),
  }));

  return { kind: kind ? kind[1] : '', title: (lines.find(l => /^\[(집합건물|건물|토지)\]/.test(l.text)) || {}).text || '', owners: summary ? summary.owners : [], hasSummary: !!summary, mortgages, gap: gapEntries, eul: eulEntries };
}

module.exports = { parseRegistry, pdfLines, persons, birthOf, isCorp };
