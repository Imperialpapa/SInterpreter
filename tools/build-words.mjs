// 국립국어원 「한국수어사전 한국어대응표현정보」 CSV를 앱에서 쓰는 작은 JSON으로 바꾼다.
// 자료: 공공데이터포털 15135637, 2024-09-09, 이용허락범위 제한 없음
// 실행: npm run words
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), src = path.join(here, 'src', 'ksl.csv'), out = path.join(here, '..', 'src', 'assets', 'words');
const PORTAL = 'https://www.data.go.kr', PK = '15135637', DETAIL = 'uddi:c3cf1016-16ae-4080-825f-f43ffdd2832b';

async function download() {
  const page = await fetch(`${PORTAL}/data/${PK}/fileData.do`);
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const headers = { cookie, referer: page.url, 'x-requested-with': 'XMLHttpRequest' };
  const info = await (await fetch(`${PORTAL}/tcs/dss/selectFileDataDownload.do?publicDataPk=${PK}&publicDataDetailPk=${DETAIL}&fileDetailSn=1`, { headers })).json();
  const id = info.atchFileId ?? info.fileDataRegistVO?.atchFileId;
  if (!id) throw new Error('내려받기 주소를 찾지 못했습니다. 포털에서 CSV를 직접 받아 tools/src/ksl.csv로 저장해 주세요.');
  const file = await fetch(`${PORTAL}/cmm/cmm/fileDownload.do?atchFileId=${id}&fileDetailSn=1&insertDataPrcus=N`, { headers: { cookie, referer: page.url } });
  fs.mkdirSync(path.dirname(src), { recursive: true });
  fs.writeFileSync(src, Buffer.from(await file.arrayBuffer()));
}
if (!fs.existsSync(src)) await download();

/** 따옴표와 줄바꿈이 들어간 CSV */
function parse(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const buffer = fs.readFileSync(src); let text = new TextDecoder('utf-8').decode(buffer); if (text.includes('�')) { const t = new TextDecoder('euc-kr').decode(buffer); if ((t.match(/�/g) ?? []).length < (text.match(/�/g) ?? []).length) text = t; }
const [head, ...rows] = parse(text.replace(/^﻿/, '')); if (!head[2]?.includes('수형')) throw new Error(`열 이름이 다릅니다: ${head}`);

const cats = []; const catId = (name) => { const i = cats.indexOf(name); return i >= 0 ? i : cats.push(name) - 1; };
const everyday = [], terms = [], descE = {}, descT = {};
/** '먹다+집'처럼 차례로 잇는 합성어만. '/'는 두 동작을 한꺼번에 하는 것이라 이어 붙일 수 없다 */
const partNames = (s) => { const t = s.replace(/&lt;.*?&gt;|<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); return t.includes('+') && !/[\/‘’'“”]/.test(t) ? t.split('+').map((x) => x.trim()) : null; };
const all = [];
for (const [, no, desc, words, mix, cat] of rows) {
  if (!no) continue;
  const [top, mid = '기타'] = cat.split('>').map((s) => s.trim()), daily = top.startsWith('일상');
  // 쉼표는 괄호 밖의 것만 구분자로 본다
  const list = [...new Set(words.replace(/\s+/g, ' ').split(/[,，、](?![^(]*\))/).map((w) => w.replace(/\[[^\]]*\]|[①-⑨¹²³⁴]/g, '').replace(/[?!.]$/, '').trim()).filter((w) => w && !w.startsWith('-') && !w.endsWith('-') && !/^\(?-/.test(w)))];
  if (list.length) all.push({ no: Number(no), list, daily, cat: catId(mid), desc: desc.replace(/\s+/g, ' ').replace(/[․‧ㆍ]/g, '·').trim(), names: partNames(mix ?? '') });
}

// ── 합성어의 조각 번호 찾기 ──
// 구성 정보에는 '일+사람'처럼 글자만 있어 뜻이 여럿인 조각이 많다.
// 합성어의 수형설명은 조각의 수형설명을 이어 쓴 글이므로, 설명이 실제로 들어 있는 후보만 고른다.
const squeeze = (s) => s.replace(/\([^)]*\)/g, '').replace(/약간|살짝|가볍게|자연스럽게|가슴 앞에서|다음/g, '').replace(/[\s,.·‘’'"]/g, '').replace(/(한다|했다가|하여|된다|준다|린다|인다|는다|ㄴ다|다)$/, '');
const grams = (s, n = 3) => { const out = new Set(); for (let i = 0; i + n <= s.length; i++) out.add(s.slice(i, i + n)); return out; };
const inside = (part, whole) => { let hit = 0; for (const g of part) if (whole.has(g)) hit++; return part.size ? hit / part.size : 0; };
for (const e of all) { e.key = squeeze(e.desc); e.grams = grams(e.key); }
const byWord = new Map();
for (const e of all) for (const w of e.list) { const k = w.replace(/\([^)]*\)/g, '').trim(); if (!byWord.has(k)) byWord.set(k, []); byWord.get(k).push(e); }
const clean = (n) => n.replace(/\([^)]*\)/g, '').replace(/[¹²³⁴⁵①-⑨0-9]+$/, '').trim();
const inner = (n) => /\(([가-힣]+)\)/.exec(n)?.[1];
let found = 0, tried = 0;
for (const e of all) {
  if (!e.names || e.names.length > 4) continue; tried++;
  const parts = e.names.map((raw) => {
    const n = clean(raw), names = [n, `${n}다`, `${n}하다`, n.replace(/하다$/, ''), inner(raw)].filter(Boolean);
    const seen = new Set(), cand = names.flatMap((w) => byWord.get(w) ?? []).filter((c) => c !== e && !seen.has(c.no) && seen.add(c.no));
    let best = null, top = 0; for (const c of cand) { const v = inside(c.grams, e.grams) + (c.daily ? 0.02 : 0); if (v > top) { top = v; best = c; } }
    return top >= 0.62 ? best.no : null;
  });
  if (parts.every(Boolean)) { e.parts = parts; found++; }
}
// 설명이 똑같은 표제어는 같은 동작이다
const twin = new Map(); for (const e of all) if (e.daily || !twin.has(e.key)) { if (!twin.has(e.key)) twin.set(e.key, e.no); }
let same = 0; for (const e of all) { const t = twin.get(e.key); if (t !== e.no && e.key.length > 12) { e.parts = [t]; same++; } }
console.log(`합성어 ${tried}개 가운데 ${found}개의 조각을 찾음, 설명이 같은 표제어 ${same}개`);

for (const e of all) {
  (e.daily ? everyday : terms).push([e.no, e.list.join(','), e.cat, ...(e.parts ? [e.parts] : [])]);
  (e.daily ? descE : descT)[e.no] = e.desc;
}
everyday.sort((a, b) => a[0] - b[0]); terms.sort((a, b) => a[0] - b[0]);
fs.mkdirSync(out, { recursive: true });
const save = (name, data) => { const s = JSON.stringify(data); fs.writeFileSync(path.join(out, name), s); console.log(name.padEnd(20), (s.length / 1024).toFixed(0).padStart(5) + 'KB'); };
save('words.json', { date: '2024-09-09', cats, everyday, terms });
save('desc-everyday.json', descE); save('desc-terms.json', descT);
console.log(`일상 ${everyday.length}개, 전문용어 ${terms.length}개`);
