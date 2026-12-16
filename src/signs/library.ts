import type { SignMotion } from '../engine/clip';
import { ACTIONS } from './data/actions';
import { COMMON } from './data/common';
import { DAILY } from './data/daily';
import { DATES } from './data/dates';
import { EXTRA } from './data/extra';
import { FEELINGS } from './data/feelings';
import { GRAMMAR } from './data/grammar';
import { LIFE } from './data/life';
import { MIND } from './data/mind';
import { MORE } from './data/more';
import { PEOPLE } from './data/people';
import { SAMPLE } from './data/sample';
import { WORLD } from './data/world';
import type { SignTable } from './notation';

/**
 * 수어 동작 초안 모음.
 *
 * 열쇠는 한국수어사전의 '수어 표제어 번호'다. (음수는 합성어의 앞·뒤 조각)
 * 국립국어원이 공공데이터포털에 '이용허락범위 제한 없음'으로 공개한 수형설명 글만 보고 적었다.
 * 사전 영상을 따라 만든 것이 아니며, 농인의 검수를 받기 전의 초안이다.
 */
export const LIBRARY: SignTable = { ...SAMPLE, ...FEELINGS, ...PEOPLE, ...ACTIONS, ...GRAMMAR, ...WORLD, ...MORE, ...DAILY, ...MIND, ...COMMON, ...DATES, ...EXTRA, ...LIFE };

export const isCompound = (m: SignMotion | readonly number[]): m is readonly number[] => Array.isArray(m);

/** 합성어를 풀어 실제 동작의 차례로 */
export function motionsOf(no: number): SignMotion[] | null {
  const m = LIBRARY[no];
  if (!m) return null;
  return isCompound(m) ? m.flatMap((x) => motionsOf(x) ?? []) : [m];
}
export const hasMotion = (no: number) => no in LIBRARY;

/** 가운뎃손가락을 세우는 수어. 한국수어의 올바른 모양이지만 처음 보는 사람이 오해할 수 있어 화면에 풀이를 붙인다 */
const MIDDLE_FINGER = new Set([1004, 3753, 6903, 7998, 5395, 12505, 9215, 711, 6905]);
export const noteOf = (no: number) => (MIDDLE_FINGER.has(no) ? '가운뎃손가락을 세우는 것이 이 말의 바른 수어 모양입니다.' : '');
