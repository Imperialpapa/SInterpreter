import type { SignMotion } from '../engine/clip';
import type { Unit } from '../text/types';
import { clockHour, DIGIT, floor, hours, minute, month, people, years } from './data/dates';
import { motionsOf } from './library';

const ONES = [1214, 12573, 11057, 11311, 12528, 11055, 12841, 12674, 11419, 11315], TENS = [0, 10919, 7249, 8950, 8939, 8000, 10879, 3475, 10056, 5228];
const HUNDRED = 2939, THOUSAND = 11983, MAN = 5426, EOK = 9837;

/** 수를 읽는 차례대로: 2,026 → 이·천·이십·육 */
export function numberSigns(value: number): number[] {
  const n = Math.floor(Math.abs(value)); if (n === 0) return [ONES[0]];
  const small = (v: number): number[] => {
    if (v === 11) return [11425]; const out: number[] = [], put = (d: number, unit: number) => { if (d) out.push(...(d > 1 ? [ONES[d]] : []), unit); };
    put(Math.floor(v / 1000), THOUSAND); put(Math.floor(v / 100) % 10, HUNDRED); const t = Math.floor(v / 10) % 10; if (t) out.push(TENS[t]); if (v % 10) out.push(ONES[v % 10]); return out;
  };
  const big = (v: number, unit: number) => (v ? [...(v > 1 ? small(v) : []), unit] : []);
  return [...big(Math.floor(n / 1e8), EOK), ...big(Math.floor(n / 1e4) % 1e4, MAN), ...small(n % 1e4)];
}

const draw = (nos: number[]) => nos.flatMap((no) => motionsOf(no) ?? []);
/** 같은 숫자가 거듭되어도 구별되게 조금씩 옆으로 옮겨 가며 */
function digits(text: string): SignMotion[] {
  return [...text].flatMap((c, i) => draw([ONES[Number(c)]]).map((m) => ({ keys: m.keys.map((k) => ({ ...k, hold: 0.2, R: k.R && { ...k.R, off: [6 + (i % 4) * 3.2, 9, -1] as const } })) })));
}

/** 단위 앞의 수가 손 하나에 담기는 경우 (한국수어는 수와 단위를 한 동작으로 합친다) */
const JOINED: Partial<Record<Unit, { make: (n: number) => SignMotion; max: number }>> = {
  시: { make: clockHour, max: 12 }, 월: { make: month, max: 12 }, 개월: { make: month, max: 12 }, 년: { make: years, max: 9 }, 시간: { make: hours, max: 9 }, 명: { make: people, max: 9 }, 층: { make: floor, max: 9 },
};
const AFTER: Partial<Record<Unit, number>> = { 시: 11301, 월: 2652, 개월: 2652, 일: 4374, 년: 11559, 명: 8239, 번: 5670, 원: 2374, 시간: 11301, 주: 8303 };

export function numberMotions(num: string, unit?: Unit): SignMotion[] {
  const plain = num.replace(/,/g, '');
  if (/[-)\s]/.test(plain) || /^0\d/.test(plain) || plain.replace(/\D/g, '').length > 12) return digits(plain.replace(/\D/g, ''));
  const [whole, fraction] = plain.split('.'), n = Number(whole || 0); if (!Number.isFinite(n)) return [];
  if (fraction) return [...draw([...numberSigns(n), 2211]), ...digits(fraction), ...(unit && AFTER[unit] ? draw([AFTER[unit]]) : [])];
  const join = unit && JOINED[unit]; if (join && n >= 1 && n <= join.max) return [join.make(n)];
  if (unit === '분' && n > 0) { const one = n % 10, ten = n - one; if (n > 59) return [...draw(numberSigns(n)), minute(0)]; return one ? [...(ten ? draw(numberSigns(ten)) : []), minute(one)] : [minute(ten)]; }
  if (unit === '층' && n > 9) { const one = n % 10; return one ? [...draw(numberSigns(n - one)), floor(one)] : [...draw(numberSigns(n)), floor(0)]; }
  if (unit === '살') return draw([9746, ...numberSigns(n)]);
  return draw([...numberSigns(n), ...(unit && AFTER[unit] ? [AFTER[unit]] : [])]);
}
export { DIGIT };
