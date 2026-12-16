import type { Dir, Hand, Key, SignMotion } from '../engine/clip';
import type { SignVec } from '../engine/math';

/** 표제어 번호 → 동작. 숫자 배열은 다른 수어를 이어 만든 합성어 */
export type SignTable = Record<number, SignMotion | readonly number[]>;

/** 동작 하나 = 자세(Key)를 차례로 늘어놓은 것 */
export const sign = (...keys: (Key | Key[])[]): SignMotion => ({ keys: keys.flat() });

const flip = (v: SignVec): SignVec => [-v[0], v[1], v[2]];
const flipDir = (d: Dir): Dir => (d === 'left' ? 'right' : d === 'right' ? 'left' : typeof d === 'string' ? d : flip(d));

/** 오른손 자세를 왼손 자세로 (거울) */
export function mirror(h: Hand): Hand {
  const o: Hand = { ...h };
  if (h.f) o.f = flipDir(h.f);
  if (h.n) o.n = flipDir(h.n);
  if (h.off) o.off = flip(h.off);
  if (h.at) o.at = h.at[1] === '.' ? h.at : (h.at.replace(/([RL])$/, (c) => (c === 'R' ? 'L' : 'R')) as Hand['at']);
  return o;
}
/** 두 손이 거울처럼 움직이는 자세 */
export const both = (h: Hand): Pick<Key, 'R' | 'L'> => ({ R: h, L: mirror(h) });

export const rep = (n: number, ...keys: Key[]): Key[] => Array.from({ length: n }, () => keys).flat();

/**
 * 원을 그리는 움직임. center에서 a(0°)와 b(90°) 방향으로 돈다.
 * make가 그 순간의 위치를 받아 자세를 만든다. lead는 첫 자세까지 가는 시간.
 */
export function circle(center: SignVec, a: SignVec, b: SignVec, turns: number, secPerTurn: number, make: (off: SignVec, u: number) => Key, lead = 0.3): Key[] {
  const n = Math.round(12 * Math.abs(turns)), out: Key[] = [];
  for (let i = 0; i <= n; i++) {
    const w = (i / n) * turns * Math.PI * 2, c = Math.cos(w), s = Math.sin(w);
    const off: SignVec = [center[0] + a[0] * c + b[0] * s, center[1] + a[1] * c + b[1] * s, center[2] + a[2] * c + b[2] * s];
    out.push({ ...make(off, i / n), d: i ? secPerTurn / 12 : lead, pass: i > 0 && i < n });
  }
  return out;
}
