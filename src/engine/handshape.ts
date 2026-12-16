import { clamp, DEG, lerp } from './math';

/**
 * 손 모양 = 숫자 25개
 *  [0..15]  1지(검지)·2지(중지)·3지(약지)·4지(새끼) 마다 [밑마디, 가운데마디, 끝마디 굽힘(도), 벌림(도)]
 *  [16..24] 5지(엄지) 세 마디의 방향. 오른손 기준 [엄지 쪽, 손끝 쪽, 손바닥 쪽]
 * 손가락 번호는 한국수어사전의 표기를 따른다: 1지=검지 … 4지=새끼, 5지=엄지
 */
export type HandShape = Float32Array;
export const SHAPE_SIZE = 25;

type Finger = readonly [mcp: number, pip: number, dip: number];
const FINGER = {
  /** 펴기 */ o: [2, 3, 2],
  /** 주먹 */ f: [84, 102, 62],
  /** 반쯤 구부리기(갈고리) */ h: [14, 82, 48],
  /** 약간 구부리기 */ c: [26, 34, 20],
  /** 둥글게 말기 */ r: [42, 56, 34],
  /** 밑마디만 꺾기 */ b: [82, 6, 4],
  /** 비스듬히 꺾기 */ s: [48, 12, 8],
} satisfies Record<string, Finger>;
export type FingerState = keyof typeof FINGER;

const THUMB = {
  /** 옆으로 펴기 (ㄴ, ㄱ 모양) */ out: [[0.74, 0.58, 0.34], [0.94, 0.32, 0.1], [0.985, 0.17, -0.02]],
  /** 검지 옆에 붙이기 (편 손) */ side: [[0.5, 0.8, 0.34], [0.3, 0.95, 0.12], [0.08, 0.99, 0.08]],
  /** 주먹 앞을 덮기 */ cross: [[0.42, 0.62, 0.66], [-0.12, 0.55, 0.82], [-0.86, 0.3, 0.4]],
  /** 주먹 옆에 세우기 */ stand: [[0.52, 0.72, 0.46], [0.36, 0.92, 0.16], [0.22, 0.97, 0.06]],
  /** 손바닥 안으로 접기 */ tuck: [[0.28, 0.5, 0.82], [-0.66, 0.56, 0.5], [-0.93, 0.36, 0.06]],
  /** 손바닥 앞으로 뻗기 (집게) */ front: [[0.5, 0.56, 0.66], [0.4, 0.62, 0.68], [0.24, 0.72, 0.65]],
  /** 반쯤 굽혀 검지 옆에 (ㅍ) */ bent: [[0.6, 0.62, 0.5], [0.42, 0.84, 0.34], [-0.5, 0.8, 0.34]],
  /** 검지와 나란히 (이름표 모양) */ para: [[0.86, 0.42, 0.3], [0.42, 0.88, 0.2], [0.06, 0.99, 0.06]],
  /** 자연스럽게 */ rest: [[0.54, 0.7, 0.46], [0.42, 0.84, 0.34], [0.26, 0.92, 0.28]],
} as const;
export type ThumbState = keyof typeof THUMB;

export interface ShapeSpec {
  /** 1지부터 4지까지 네 글자. 예: 'offf' = 1지만 편 주먹 */
  fingers: string;
  thumb?: ThumbState;
  /** 손가락 사이 벌림(도). 하나면 고르게, 넷이면 손가락별 */
  spread?: number | readonly [number, number, number, number];
  /** 손가락별 굽힘을 직접 지정 */
  bend?: Partial<Record<0 | 1 | 2 | 3, Finger>>;
}

export function makeShape({ fingers, thumb = 'rest', spread = 0, bend }: ShapeSpec): HandShape {
  const s = new Float32Array(SHAPE_SIZE);
  const fan = typeof spread === 'number' ? [spread, 0, spread * 0.85, spread * 1.5] : spread;
  for (let i = 0; i < 4; i++) {
    const b = bend?.[i as 0] ?? FINGER[fingers[i] as FingerState];
    if (!b) throw new Error(`알 수 없는 손가락 상태: ${fingers}`);
    s.set(b, i * 4);
    s[i * 4 + 3] = fan[i];
  }
  THUMB[thumb].forEach((d, i) => { const n = Math.hypot(...d); for (let k = 0; k < 3; k++) s[16 + i * 3 + k] = d[k] / n; });
  return s;
}

export function mixShape(a: HandShape, b: HandShape, t: number, out: HandShape = new Float32Array(SHAPE_SIZE)): HandShape {
  for (let i = 0; i < 16; i++) out[i] = lerp(a[i], b[i], t);
  for (let j = 16; j < SHAPE_SIZE; j += 3) {
    const x = lerp(a[j], b[j], t), y = lerp(a[j + 1], b[j + 1], t), z = lerp(a[j + 2], b[j + 2], t);
    const n = Math.hypot(x, y, z) || 1;
    out[j] = x / n; out[j + 1] = y / n; out[j + 2] = z / n;
  }
  return out;
}

/** 손가락이 꺾일 수 없는 각도로 가지 않게 */
export function limitShape(s: HandShape): HandShape {
  for (let i = 0; i < 4; i++) {
    s[i * 4] = clamp(s[i * 4], -20, 95);
    s[i * 4 + 1] = clamp(s[i * 4 + 1], 0, 112);
    s[i * 4 + 2] = clamp(s[i * 4 + 2], 0, 80);
    s[i * 4 + 3] = clamp(s[i * 4 + 3], -12, 24);
  }
  return s;
}

/**
 * 손가락 한 마디의 방향과 회전축 (손 좌표: x=손끝×손바닥, y=손끝, z=손바닥).
 * 오른손은 x가 엄지 쪽, 왼손은 x가 새끼 쪽이다.
 */
export function fingerAxes(s: HandShape, finger: number, right: boolean) {
  const o = finger * 4;
  // 벌림: 1지는 엄지 쪽, 3·4지는 새끼 쪽으로
  const toward = finger === 0 ? 1 : -1;
  const fan = s[o + 3] * DEG * toward * (right ? -1 : 1);
  const cf = Math.cos(fan), sf = Math.sin(fan);
  const seg = (deg: number): [number, number, number] => { const a = deg * DEG, c = Math.cos(a); return [-sf * c, cf * c, Math.sin(a)]; };
  return { hinge: [cf, sf, 0] as [number, number, number], dirs: [seg(s[o]), seg(s[o] + s[o + 1]), seg(s[o] + s[o + 1] + s[o + 2])] };
}

/** 사전 설명에 자주 나오는 손 모양 */
export const SHAPES = {
  /** 주먹 */ fist: { fingers: 'ffff', thumb: 'cross' },
  /** 가볍게 쥔 손 */ loose: { fingers: 'rrrr', thumb: 'rest' },
  /** 쉬는 손 */ rest: { fingers: 'cccc', thumb: 'rest', spread: 2 },
  /** 편 손, 손가락 붙임 */ flat: { fingers: 'oooo', thumb: 'side' },
  /** 편 손, 손가락 벌림 */ open: { fingers: 'oooo', thumb: 'out', spread: 11 },
  /** 편 손, 약간 구부림 */ cup: { fingers: 'cccc', thumb: 'rest', spread: 3 },
  /** 손가락을 둥글게 구부린 손 */ claw: { fingers: 'hhhh', thumb: 'front', spread: 8 },
  /** 5지를 접고 나머지를 폄 */ four: { fingers: 'oooo', thumb: 'tuck' },
  /** 5지를 접고 나머지를 벌림 */ fourOpen: { fingers: 'oooo', thumb: 'tuck', spread: 10 },
  /** 1지 */ i1: { fingers: 'offf', thumb: 'cross' },
  /** 1지 구부림 */ i1h: { fingers: 'hfff', thumb: 'cross' },
  /** 2지 (형·동생·산) */ i2: { fingers: 'foff', thumb: 'cross' },
  /** 1지만 구부린 1·2지 (12시) */ noon: { fingers: 'hoff', thumb: 'cross', spread: [3, 2, 0, 0] },
  /** 1·2지 붙임 */ i12: { fingers: 'ooff', thumb: 'cross' },
  /** 1·2지 벌림 */ i12v: { fingers: 'ooff', thumb: 'cross', spread: [10, 8, 0, 0] },
  /** 1·2지 구부림 */ i12h: { fingers: 'hhff', thumb: 'cross', spread: [7, 5, 0, 0] },
  /** 1·2·3지 벌림 */ i123: { fingers: 'ooof', thumb: 'tuck', spread: [13, 0, 12, 0] },
  /** 1·5지 (ㄴ 모양) */ i15: { fingers: 'offf', thumb: 'out' },
  /** 1·2·5지 */ i125: { fingers: 'ooff', thumb: 'out', spread: [10, 8, 0, 0] },
  /** 1·2·3·5지 */ i1235: { fingers: 'ooof', thumb: 'out', spread: [12, 0, 12, 0] },
  /** 1·4지 */ i14: { fingers: 'offo', thumb: 'cross', spread: [3, 0, 0, 10] },
  /** 1·2·4지 */ i124: { fingers: 'oofo', thumb: 'tuck', spread: [10, 8, 0, 14] },
  /** 4지 */ i4: { fingers: 'fffo', thumb: 'cross', spread: [0, 0, 0, 5] },
  /** 4·5지 */ i45: { fingers: 'fffo', thumb: 'out', spread: [0, 0, 0, 8] },
  /** 5지 */ i5: { fingers: 'ffff', thumb: 'out' },
  /** 1·2지 조금 벌림 */ i12n: { fingers: 'ooff', thumb: 'cross', spread: [6, 4, 0, 0] },
  /** ㅋ: 1지는 반쯤 굽히고 2·5지를 폄 */ k: { fingers: 'hoff', thumb: 'out', spread: [4, 4, 0, 0] },
  /** ㅍ: 다섯 손가락을 반쯤 굽힘 */ p: { fingers: 'hhhh', thumb: 'bent', spread: 2 },
  /** ㅌ: 2·3지는 붙이고 1지는 뗌 */ t: { fingers: 'ooof', thumb: 'tuck', spread: [17, 2, -3, 0] },
  /** 엄지를 세운 주먹 */ thumbUp: { fingers: 'ffff', thumb: 'out' },
  /** 손가락은 붙이고 5지만 벌림 */ l5: { fingers: 'oooo', thumb: 'out' },
  /** 1·5지를 나란히 폄 (이름표) */ tag: { fingers: 'offf', thumb: 'para' },
  /** 1·5지로 잔을 쥔 모양 */ c15: { fingers: 'cfff', thumb: 'front', bend: { 0: [30, 46, 26] } },
  /** 1지를 밑마디에서 꺾어 안쪽을 가리킴 */ i1b: { fingers: 'offf', thumb: 'cross', bend: { 0: [52, 10, 5] } },
  /** 손가락을 차례로 접을 때: 5·1지 접음 */ n1: { fingers: 'fooo', thumb: 'tuck', spread: [0, 0, 5, 8] },
  /** 5·1·2지 접음 */ n2: { fingers: 'ffoo', thumb: 'cross', spread: [0, 0, 2, 6] },
  /** 2지만 안쪽으로 꺾음 (약을 바르는 손가락) */ mid: { fingers: 'oooo', thumb: 'out', spread: 4, bend: { 1: [54, 12, 8] } },
  /** 4지를 걸 때 */ i4h: { fingers: 'fffh', thumb: 'cross' },
  /** 1·2·3지를 조금 구부림 */ i123c: { fingers: 'cccf', thumb: 'tuck', spread: [6, 0, 6, 0] },
  /** 1·2·3지 반쯤 구부림 */ i123h: { fingers: 'hhhf', thumb: 'tuck', spread: [13, 0, 12, 0] },
  /** 1·2·3·4지 반쯤 구부림 */ fourH: { fingers: 'hhhh', thumb: 'tuck', spread: 9 },
  /** 5지만 구부려 폄 */ i5h: { fingers: 'ffff', thumb: 'bent' },
  /** 1·5지 반쯤 구부림 */ i15h: { fingers: 'hfff', thumb: 'bent' },
  /** 1·2·5지 반쯤 구부림 */ i125h: { fingers: 'hhff', thumb: 'bent', spread: [10, 8, 0, 0] },
  /** 1·2·3·5지 반쯤 구부림 */ i1235h: { fingers: 'hhhf', thumb: 'bent', spread: [12, 0, 12, 0] },
  /** 다섯 손가락을 벌려 반쯤 구부림 */ openH: { fingers: 'hhhh', thumb: 'bent', spread: 10 },
  /** 걷는 두 손가락 */ walkA: { fingers: 'ooff', thumb: 'cross', bend: { 0: [30, 8, 4], 1: [-16, 4, 2] } },
  /** 걷는 두 손가락(반대 발) */ walkB: { fingers: 'ooff', thumb: 'cross', bend: { 0: [-16, 4, 2], 1: [30, 8, 4] } },
  /** 둥글게 쥔 손 (컵) */ grip: { fingers: 'rrrr', thumb: 'front', bend: { 0: [34, 52, 30], 1: [38, 54, 30], 2: [42, 56, 32], 3: [46, 58, 34] } },
  /** 반쯤 구부린 손 */ half: { fingers: 'cccc', thumb: 'front', spread: 5, bend: { 0: [22, 48, 28], 1: [24, 50, 28], 2: [24, 50, 28], 3: [22, 48, 28] } },
  /** 'ㄱ'자로 꺾은 손 */ bend: { fingers: 'bbbb', thumb: 'side' },
  /** 5지를 1지 옆면에 붙인 주먹 */ fistSide: { fingers: 'ffff', thumb: 'stand' },
  /** 화장실: 2·3·4지를 벌려 펴고 1·5지는 C 모양 */ wc: { fingers: 'cooo', thumb: 'front', spread: [0, 4, 10, 18], bend: { 0: [30, 46, 26] } },
  /** 4지를 접고 나머지를 벌림 (여덟) */ i1235o: { fingers: 'ooof', thumb: 'out', spread: [13, 0, 12, 0] },
} satisfies Record<string, ShapeSpec>;
export type ShapeName = keyof typeof SHAPES | 'ring' | 'pinch' | 'pinch2' | 'pinch12' | 'pinch123' | 'bunch';
