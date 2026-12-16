const L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', V = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const T = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

/** 영어 낱자는 한글 이름으로 읽어 지문자로 쓴다 */
const LETTER: Record<string, string> = {
  A: '에이', B: '비', C: '시', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠', N: '엔', O: '오', P: '피', Q: '큐', R: '아르', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '제트',
};

/** '고마워' → [ㄱㅗ][ㅁㅏ][ㅇㅝ]. 글자마다 자모 묶음 하나 */
export function toJamo(text: string): string[][] {
  const out: string[][] = [];
  for (const c of text.replace(/[A-Za-z]/g, (x) => LETTER[x.toUpperCase()])) {
    const n = c.charCodeAt(0) - 0xac00;
    if (n >= 0 && n < 11172) out.push([L[Math.floor(n / 588)], V[Math.floor((n % 588) / 28)], ...T[n % 28]]);
    else if (/[ㄱ-ㅎㅏ-ㅣ]/.test(c)) out.push([c]);
    else if (/\d/.test(c)) out.push([c]);
  }
  return out;
}

const ONES: Record<string, number> = { 하나: 1, 한: 1, 둘: 2, 두: 2, 셋: 3, 세: 3, 석: 3, 서: 3, 넷: 4, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9 };
const TENS: Record<string, number> = { 열: 10, 스물: 20, 스무: 20, 서른: 30, 마흔: 40, 쉰: 50, 예순: 60, 일흔: 70, 여든: 80, 아흔: 90 };
const SINO: Record<string, number> = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 };
const SMALL: Record<string, number> = { 십: 10, 백: 100, 천: 1000 }, BIG: Record<string, number> = { 만: 1e4, 억: 1e8 };

/** '스물다섯' → 25, '이천이십육' → 2026, '3만' → 30000. 수가 아니면 null */
export function readNumber(s: string): number | null {
  const w = s.replace(/[\s,]/g, ''); if (!w) return null;
  if (/^\d+(\.\d+)?$/.test(w)) return Number(w);
  if (w in ONES) return ONES[w];
  for (const t in TENS) if (w.startsWith(t)) { const r = w.slice(t.length); if (!r) return TENS[t]; if (r in ONES) return TENS[t] + ONES[r]; }
  let total = 0, part = 0, digit = -1, i = 0;
  while (i < w.length) {
    const m = /^\d+/.exec(w.slice(i)); if (m) { if (digit >= 0) return null; digit = Number(m[0]); i += m[0].length; continue; }
    const c = w[i++];
    if (c in SINO) { if (digit >= 0) return null; digit = SINO[c]; }
    else if (c in SMALL) { part += Math.max(digit, 0) ? digit * SMALL[c] : SMALL[c]; digit = -1; }
    else if (c in BIG) { total += (part + Math.max(digit, 0) || 1) * BIG[c]; part = 0; digit = -1; }
    else return null;
  }
  return total + part + Math.max(digit, 0);
}
