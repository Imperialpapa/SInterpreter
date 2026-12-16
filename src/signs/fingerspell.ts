import type { Hand, SignMotion } from '../engine/clip';
import type { ShapeName } from '../engine/handshape';
import type { SignVec } from '../engine/math';

/**
 * 한글 지문자.
 * 근거: 국립국어원 「한국수어사전 한국어대응표현정보」(공공데이터포털 15135637)의 수형설명.
 * 주석의 번호는 수어 표제어 번호다. 손끝·손바닥 방향은 설명 문장을 그대로 옮겼다.
 */
type J = { no: number; s: ShapeName; f: Hand['f']; n: Hand['n'] };
const UP = 'up', DOWN = 'down', LEFT = 'left', OUT = 'out', IN = 'in';

const BASE: Record<string, J> = {
  // 자음: 손등이 밖으로(=손바닥이 안으로) 향하는 글자가 많다
  ㄱ: { no: 19498, s: 'i15', f: DOWN, n: IN },
  ㄴ: { no: 19661, s: 'i15', f: LEFT, n: IN },
  ㄷ: { no: 19717, s: 'i12v', f: LEFT, n: IN },
  ㄹ: { no: 19799, s: 'i123', f: LEFT, n: IN },
  ㅁ: { no: 19845, s: 'i12h', f: UP, n: OUT },
  ㅂ: { no: 19941, s: 'four', f: UP, n: OUT },
  ㅅ: { no: 20053, s: 'i12v', f: DOWN, n: IN },
  ㅇ: { no: 20185, s: 'ring', f: UP, n: OUT },
  ㅈ: { no: 20528, s: 'i125', f: DOWN, n: IN },
  ㅊ: { no: 20678, s: 'i1235', f: DOWN, n: IN },
  ㅋ: { no: 20715, s: 'k', f: DOWN, n: IN },
  ㅌ: { no: 20726, s: 't', f: LEFT, n: IN },
  ㅍ: { no: 20740, s: 'p', f: UP, n: OUT },
  // '5지 바닥이 밖으로': 엄지를 세우면 손톱은 몸 쪽, 지문은 밖을 본다
  ㅎ: { no: 20794, s: 'thumbUp', f: [-0.4, 0, 0.92], n: [-0.92, 0, -0.4] },
  // 모음
  ㅏ: { no: 20186, s: 'i1', f: UP, n: OUT },
  ㅑ: { no: 20224, s: 'i12v', f: UP, n: OUT },
  ㅓ: { no: 20236, s: 'i1', f: OUT, n: LEFT },
  ㅕ: { no: 20316, s: 'i12v', f: OUT, n: LEFT },
  ㅗ: { no: 20336, s: 'i1', f: UP, n: IN },
  ㅛ: { no: 20352, s: 'i12v', f: UP, n: IN },
  ㅜ: { no: 20355, s: 'i1', f: DOWN, n: IN },
  ㅠ: { no: 20364, s: 'i12n', f: DOWN, n: IN },
  // ㅡ는 4지로 하는 사진 자료도 있지만, 국립국어원 설명은 1지다 (ㅢ = ㅡ의 1지 + ㅣ의 4지)
  ㅡ: { no: 20375, s: 'i1', f: LEFT, n: IN },
  ㅣ: { no: 20460, s: 'i4', f: UP, n: OUT },
  ㅐ: { no: 20223, s: 'i14', f: UP, n: OUT },
  ㅒ: { no: 20235, s: 'i124', f: UP, n: OUT },
  ㅔ: { no: 20291, s: 'i14', f: OUT, n: LEFT },
  ㅖ: { no: 20333, s: 'i124', f: OUT, n: LEFT },
  ㅚ: { no: 20348, s: 'i14', f: UP, n: IN },
  ㅟ: { no: 20363, s: 'i14', f: DOWN, n: IN },
  ㅢ: { no: 20438, s: 'i14', f: LEFT, n: IN },
};
/** 두 모양을 이어서 나타내는 모음 (20342 20347 20358 20362) */
const TWO: Record<string, [string, string]> = { ㅘ: ['ㅗ', 'ㅏ'], ㅙ: ['ㅗ', 'ㅐ'], ㅝ: ['ㅜ', 'ㅓ'], ㅞ: ['ㅜ', 'ㅔ'] };
/** 된소리: 같은 모양으로 '오른쪽으로 한 번 옮긴다' (19655 19795 20050 20183 20675) */
const TENSE: Record<string, string> = { ㄲ: 'ㄱ', ㄸ: 'ㄷ', ㅃ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ' };

/** 오른쪽 어깨 앞. 손목을 기준으로 잡아 글자가 바뀌어도 팔이 흔들리지 않게 한다 */
const place = (j: J, dx = 0): Hand => {
  const lift: Record<string, SignVec> = { up: [12 + dx, 6, -1], down: [13 + dx, 20, -3], left: [19 + dx, 12, -1], out: [15 + dx, 11, -8] };
  return { s: j.s, f: j.f, n: j.n, at: 'space', off: lift[typeof j.f === 'string' ? j.f : 'out'], p: 'wrist' };
};

export const JAMO = [...Object.keys(BASE), ...Object.keys(TWO), ...Object.keys(TENSE)];
export const isJamo = (c: string) => c in BASE || c in TWO || c in TENSE;

export function jamoMotion(c: string): SignMotion {
  if (BASE[c]) return { keys: [{ R: place(BASE[c]), hold: 0.26 }] };
  if (TWO[c]) { const [a, b] = TWO[c].map((x) => BASE[x]); return { keys: [{ R: place(a), hold: 0.1 }, { d: 0.22, R: place(b), hold: 0.22 }] }; }
  const t = BASE[TENSE[c]]; if (!t) throw new Error(`지문자가 없는 글자: ${c}`);
  return { keys: [{ R: place(t, -2), hold: 0.12 }, { d: 0.2, R: place(t, 5), hold: 0.18 }] };
}
export const jamoNumber = (c: string) => (BASE[c] ?? BASE[TENSE[c]] ?? BASE[TWO[c]?.[0]])?.no;
