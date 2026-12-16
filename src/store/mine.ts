import type { Clip } from '../engine/clip';
import type { Gloss } from '../text/types';
import * as db from './db';
import { unpack, type Sign } from './pack';

// 이 기기에 모아 둔 것: 녹화한 동작, 고쳐 둔 문장. 화면은 subscribe로 바뀐 것을 안다.
interface Fixed { key: string; glosses: Gloss[]; date: string }
const signs = new Map<string, Sign>(), clips = new Map<string, Clip>(), lines = new Map<string, Fixed>(), heard = new Set<() => void>(); let version = 0, motions = 0;
const changed = (clip = false) => { version++; if (clip) motions++; for (const f of heard) f(); };
export const subscribe = (f: () => void) => { heard.add(f); return () => void heard.delete(f); };
export const getVersion = () => version;
/** 녹화한 동작이 바뀔 때만 올라간다 */
export const motionVersion = () => motions;

/** 저장한 것을 불러온다. 저장소를 쓸 수 없는 창(사생활 보호 창 등)에서도 앱은 돌아간다 */
export const ready = (async () => {
  try { const [a, b] = await Promise.all([db.readAll<Sign>('clips'), db.readAll<Fixed>('lines')]); for (const s of a) signs.set(s.key, s); for (const l of b) lines.set(l.key, l); changed(true); return true; } catch { return false; }
})();

export const recorded = (key: string): Clip | undefined => { const own = clips.get(key); if (own) return own; const s = signs.get(key); if (!s) return undefined; const c = unpack(s.clip); clips.set(key, c); return c; };
export const signOf = (key: string) => signs.get(key);
export const allSigns = () => [...signs.values()].sort((a, b) => b.made.localeCompare(a.made));
export async function saveSigns(list: readonly Sign[]) { void navigator.storage?.persist?.().catch(() => false); /* 기기에 자리가 모자라도 녹화한 것을 지우지 말라고 부탁한다 */ for (const s of list) { await db.write('clips', s); signs.set(s.key, s); clips.delete(s.key); } changed(true); }
export async function dropSign(key: string) { await db.remove('clips', key); signs.delete(key); clips.delete(key); changed(true); }

export const recall = (key: string) => lines.get(key)?.glosses;
export async function rememberLine(key: string, glosses: Gloss[]) { const v = { key, glosses: glosses.map(({ at: _, ...g }) => g), date: new Date().toISOString() }; lines.set(key, v); changed(); await db.write('lines', v).catch(() => undefined); }
export async function forgetLine(key: string) { lines.delete(key); changed(); await db.remove('lines', key).catch(() => undefined); }
export const savedLines = () => lines.size;
export async function clearAll() { await Promise.all([db.clear('clips'), db.clear('lines')]); signs.clear(); clips.clear(); lines.clear(); changed(true); }
