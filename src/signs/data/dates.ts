import type { Dir, Hand, SignMotion } from '../../engine/clip';
import type { HandPoint } from '../../engine/rig';
import type { ShapeName } from '../../engine/handshape';
import { both, circle, rep, sign, type SignTable } from '../notation';

/** 지숫자. 1~5는 손바닥이 밖으로, 6~9는 손등이 밖으로. 십 단위는 같은 손가락을 반쯤 구부린다 */
interface Digit { s: ShapeName; f: Dir; n: Dir; tip: HandPoint }
const OPEN = { f: 'up', n: 'out' } as const, SIDE = { f: [-1, 0.12, 0.1], n: 'in' } as const satisfies { f: Dir; n: Dir };
export const DIGIT: Record<number, Digit> = {
  0: { s: 'ring', ...OPEN, tip: 'pinch' }, 1: { s: 'i1', ...OPEN, tip: '1tip' }, 2: { s: 'i12v', ...OPEN, tip: '12tip' }, 3: { s: 'i123', ...OPEN, tip: '2tip' }, 4: { s: 'fourOpen', ...OPEN, tip: '2tip' }, 5: { s: 'i5', ...OPEN, tip: '5tip' },
  6: { s: 'i15', ...SIDE, tip: '1tip' }, 7: { s: 'i125', ...SIDE, tip: '12tip' }, 8: { s: 'i1235', f: [-1, 0.6, 0.1], n: 'in', tip: '2tip' }, 9: { s: 'open', f: [-1, 0.6, 0.1], n: 'in', tip: '2tip' },
  10: { s: 'i1h', f: [-0.05, 0.85, 0.5], n: [0, -0.5, 0.85], tip: '1tip' }, 12: { s: 'noon', ...OPEN, tip: '2tip' }, 20: { s: 'i12h', ...OPEN, tip: '12tip' }, 30: { s: 'i123h', ...OPEN, tip: '2tip' }, 40: { s: 'fourH', ...OPEN, tip: '2tip' }, 50: { s: 'i5h', f: [-1, 0.1, 0.1], n: 'in', tip: '5tip' },
};
const WRIST: Hand = { s: 'fist', f: [0.75, 0.05, 0.66], n: 'down', at: 'space', off: [-4, -3, 2], p: 'wrist' };
const HELD: Hand = { s: 'fistSide', f: [0.9, 0, 0.42], n: [0.42, 0, -0.9], at: 'space', off: [-4, 0, 1], p: 'palm' };

/** 몇 시: 왼 손목(시계)에 수를 댔다가 살짝 올린다 */
export function clockHour(h: number): SignMotion {
  const d = DIGIT[h === 11 ? 1 : h], touch: Hand = { s: d.s, f: h === 5 ? [-0.2, 0.1, 0.97] : [-0.5, -0.2, 0.84], n: 'down', at: 'L.wrist', off: [0, 1.6, 0], p: h > 5 && h < 10 ? '1tip' : d.tip };
  return sign({ L: WRIST, R: touch, hold: 0.1 }, { d: 0.26, R: { f: d.f, n: d.n, off: [5, 13, 2], p: 'palm' }, hold: h === 11 ? 0.08 : 0.3 }, h === 11 ? [{ d: 0.13, R: { s: 'i1h' } }, { d: 0.13, R: { s: 'i1' }, hold: 0.22 }] : []);
}
/** 몇 분: 수를 턱에 댔다가 약간 내린다 */
export function minute(m: number): SignMotion {
  const d = DIGIT[m]; return sign({ R: { s: d.s, f: d.f, n: d.n, at: 'chin', off: [0.5, -1, m > 5 && m < 10 ? 3 : 2.2], p: 'knuckles' }, hold: 0.1 }, { d: 0.24, R: { off: [1, -7, 7] }, hold: 0.28 });
}
/** 몇 시간: 왼 손목 위에서 수를 시계 바늘 쪽으로 한 바퀴 돌린다 */
export function hours(h: number): SignMotion {
  const d = DIGIT[h]; return sign(circle([0, 3, 0], [0, 0, 3.2], [3.2, 0, 0], 1, 0.7, (off) => ({ L: WRIST, R: { s: d.s, f: h === 5 ? [-0.2, 0, 1] : [-0.5, -0.1, 0.86], n: 'down', at: 'L.wrist', off, p: d.tip } })));
}
/** 몇 월: 왼손의 수 밑에 달 모양을 그린다 */
export function month(m: number): SignMotion {
  const d = DIGIT[m === 11 ? 1 : m], at = { at: 'space', off: [-7, 9, 3], p: 'palm' } as const satisfies Hand;
  const L: Hand = m === 5 ? { s: 'i5', f: [0.3, 0.1, 0.95], n: 'down', ...at } : m === 10 ? { s: 'ring', f: [0.2, 0.97, 0.1], n: 'out', ...at } : { s: d.s, f: [0.9, 0.38, 0.15], n: 'in', ...at };
  const R: Hand = { s: 'pinch', f: [-0.25, 0.9, 0.35], n: 'out', at: 'space', off: [4, 5, 4], p: 'pinch' };
  return sign({ L, R, hold: 0.06 }, m === 11 ? [{ d: 0.12, L: { s: 'i1h' } }, { d: 0.12, L: { s: 'i1' } }] : [], { d: 0.2, R: { s: 'c15', off: [4, 0, 5] }, pass: true }, { d: 0.2, R: { s: 'pinch', off: [4, -5, 4] }, hold: 0.2 });
}
/** 몇 년: 모로 세운 왼 주먹 둘레를 수로 한 바퀴 돌린다 */
export function years(y: number): SignMotion {
  const d = DIGIT[y], hand: Hand = y === 5 ? { s: 'i5', f: [-0.3, 0, 0.95], n: 'down', p: '5tip' } : { s: d.s, f: [-0.96, 0.05, 0.25], n: [-0.25, 0, -0.96], p: '1tip' };
  return sign(circle([1, 0, 0], [0, 7.5, 0], [0, 0, 7.5], 1, 0.75, (o) => ({ L: HELD, R: { ...hand, at: 'space', off: [-3 + o[0], o[1], 1 + o[2]] } })));
}
/** 몇 명: 왼손의 수 밑에서 4·5지를 세워 좌우로 돌린다 */
export function people(p: number): SignMotion {
  const d = DIGIT[p], L: Hand = p > 5 ? { s: d.s, f: [0.95, 0.2, 0.15], n: 'in', at: 'space', off: [-8, 8, 2], p: 'palm' } : { s: d.s, f: 'up', n: p === 5 ? 'out' : [0.6, 0, 0.8], at: 'space', off: [-7, 7, 2], p: 'palm' };
  const R: Hand = { s: 'i45', f: 'up', n: [-0.4, 0, 0.92], at: 'space', off: [5, -2, 3], p: 'palm' };
  return sign({ L, R }, rep(2, { d: 0.16, R: { n: [0.45, 0, 0.9] } }, { d: 0.16, R: { n: [-0.4, 0, 0.92] } }));
}
/** 몇 층: 두 손의 수를 맞댔다가 양옆으로 벌린다 */
export function floor(n: number): SignMotion {
  const d = DIGIT[n]; return sign({ ...both({ s: d.s, f: [-0.05, 0.1, 1], n: n === 5 ? 'down' : 'left', at: 'space', off: [n === 5 ? 8 : 1.8, 3, 4], p: 'palm' }), hold: 0.1 }, { d: 0.36, ...both({ off: [14, 3, 4] }), hold: 0.22 });
}
/** 이틀·사흘·나흘·닷새: 수를 관자놀이 옆에서 약간 밖으로 내민다 */
const daysLater = (n: number): SignMotion => sign({ R: { s: DIGIT[n].s, f: 'up', n: 'out', at: 'templeR', off: [4, -3, 2], p: 'palm' }, hold: 0.1 }, { d: 0.3, R: { off: [4, -4, 11] }, hold: 0.24 });
/** 첫째·둘째·셋째: 오른손 수의 마지막 손가락 끝을 왼 1·5지로 잡는다 */
const ordinal = (n: 1 | 2 | 3): SignMotion => sign({ R: { s: DIGIT[n].s, f: [-0.95, 0.15, 0.2], n: 'in', at: 'space', off: [6, 4, 4], p: 'palm' }, L: { s: 'c15', f: [0.7, 0.1, 0.7], n: [0.7, 0, -0.7], at: `R.${n}tip`, off: [-6, 0, 0], p: 'pinch' } }, { d: 0.24, L: { s: 'pinch', off: [0, 0, 0] }, hold: 0.28 });

const WEEK: Hand = { s: 'i125', f: 'out', n: 'left', p: 'palm' };
export const DATES: SignTable = {
  11780: month(1), 11772: month(2), 10698: month(3), 12891: month(4), 10990: month(9), 10782: month(10), 10925: month(11), 12792: month(12),
  /** 한 시간 */ 24028: hours(1), /** 한 시 */ 8890: clockHour(1), /** (1)분 */ 8803: minute(1), /** (한) 명 */ 4227: people(1), /** 1층 */ 9591: floor(1),
  10899: daysLater(2), 11307: daysLater(3), 10038: daysLater(4), 1468: daysLater(5), 3625: daysLater(0),
  8431: ordinal(1), 7461: ordinal(2), 3956: ordinal(3),
  /** 열하나: 세운 1지를 굽혔다 편다 */
  11425: sign({ R: { s: 'i1', ...OPEN, at: 'space', off: [11, 9, -2], p: 'palm' }, hold: 0.1 }, { d: 0.13, R: { s: 'i1h' } }, { d: 0.13, R: { s: 'i1' }, hold: 0.22 }),
  /** 하루: 1·5지를 오른쪽 가슴 앞에서 왼쪽으로 내리다가 오른쪽으로 돌려 눕힌다 */
  9297: sign({ R: { s: 'i15', f: [-0.1, 0.99, 0.1], n: 'out', at: 'space', off: [9, 8, 3], p: 'palm' } }, { d: 0.24, R: { f: [-0.7, 0.5, 0.5], off: [1, 0, 5] }, pass: true }, { d: 0.28, R: { f: [0.35, 0.2, 0.91], n: 'up', off: [13, -2, 5] }, hold: 0.2 }),
  /** 며칠: 얼굴 오른쪽에 세운 손의 손가락을 5지부터 차례로 구부린다 */
  11606: sign({ R: { s: 'open', f: 'up', n: 'out', at: 'cheekR', off: [9, -2, 4], p: 'palm' }, face: 'askWhat', hold: 0.08 }, { d: 0.14, R: { s: 'fourOpen' } }, { d: 0.14, R: { s: 'n1' } }, { d: 0.14, R: { s: 'n2' } }, { d: 0.14, R: { s: 'i4' } }, { d: 0.14, R: { s: 'fist' }, hold: 0.22 }),
  /** 절반·반: 왼 1지와 '+'자로 맞댄 오른 1지를 전후로 움직인다 */
  12190: sign({ L: { s: 'i1', f: [0.95, 0.1, 0.3], n: 'in', at: 'space', off: [2, 3, 3], p: '1mid' }, R: { s: 'i1', f: [-0.1, 0.1, 1], n: 'left', at: 'space', off: [2, 4.8, 8], p: '1mid' } }, rep(2, { d: 0.17, R: { off: [2, 4.8, 2] } }, { d: 0.17, R: { off: [2, 4.8, 8] } })),
  /** 정오 */ 7866: [-34], /** 자정: 밤 + 열두 시 */ 7772: [11241, -34],
  /** 주간: 1·2·5지를 편 두 손을 아래로 내린다 */
  9083: sign({ ...both({ ...WEEK, at: 'space', off: [9, 8, 2] }) }, { d: 0.32, ...both({ off: [9, -2, 3] }), hold: 0.2 }),
  /** 이번 주: 이번 + 주간 */ 11943: [7703, 9083],
  /** 지난주: 1·2·5지를 오른쪽 어깨 뒤로 넘긴다 */
  245: sign({ R: { s: 'i125', f: [-0.9, 0.4, 0.1], n: 'in', at: 'shoulderR', off: [3, 12, 11], p: 'palm' }, hold: 0.08 }, { d: 0.36, R: { f: [-0.3, 0.6, -0.74], n: [0.1, -0.78, -0.62], off: [4, 12, 1] }, hold: 0.2 }),
  /** 다음 주: 1·2·5지를 손목을 밖으로 돌리며 내민다 */
  6443: sign({ R: { s: 'i125', f: [-0.85, 0.5, 0.1], n: [-0.2, 0, 0.98], at: 'space', off: [5, 8, 0], p: 'palm' }, hold: 0.06 }, { d: 0.36, R: { f: [0.35, 0.8, 0.5], n: [0.1, -0.5, 0.86], off: [11, 8, 13] }, hold: 0.2 }),
  /** 매주: 1·2·5지를 편 두 손을 가운데로 모아 교차시키기를 두 번 */
  5957: sign({ ...both({ ...WEEK, n: 'down', at: 'space', off: [12, 3, 3] }) }, rep(2, { d: 0.2, R: { off: [-2, 5, 4] }, L: { off: [2, 1, 4] } }, { d: 0.2, ...both({ off: [12, 3, 3] }) }), { d: 0.2, R: { off: [-2, 5, 4] }, L: { off: [2, 1, 4] }, hold: 0.1 }),
  /** 작년: 왼 주먹에 댄 1지로 오른쪽 어깨 너머를 가리킨다 */
  7956: sign({ L: { ...HELD, off: [-3, 0, 4] }, R: { s: 'i1', f: [-0.9, 0.1, 0.42], n: 'in', at: 'L.radial', off: [0, 1, 0], p: '1pad' }, hold: 0.12 }, { d: 0.4, R: { f: [0.1, 0.55, -0.83], n: [0.1, -0.83, -0.55], at: 'shoulderR', off: [4, 12, 2], p: 'palm' }, hold: 0.2 }),
  /** 내년: 왼 주먹에 댄 1지를 밖으로 내민다 */
  5514: sign({ L: { ...HELD, off: [-3, 0, 2] }, R: { s: 'i1', f: [-0.6, 0.1, 0.8], n: [-0.5, -0.8, -0.2], at: 'L.radial', off: [0, 1, 0], p: '1pad' }, hold: 0.12 }, { d: 0.36, R: { f: [-0.1, 0.4, 0.91], n: 'down', at: 'space', off: [5, 9, 15], p: 'palm' }, hold: 0.2 }),
  /** 퍼센트: 비스듬한 왼 1지의 위쪽과 아래쪽에 동그라미를 놓는다 */
  10650: sign({ L: { s: 'i1', f: [0.8, 0.55, 0.2], n: 'in', at: 'space', off: [0, 6, 4], p: '1mid' }, R: { s: 'ring', f: [-0.4, 0.5, 0.77], n: 'left', at: 'space', off: [-1, 12, 5], p: 'pinch' }, hold: 0.12 }, { d: 0.26, R: { off: [5, 1, 5] }, hold: 0.22 }),
};
