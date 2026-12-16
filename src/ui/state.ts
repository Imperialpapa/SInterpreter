import { useSyncExternalStore } from 'react';
import everydayUrl from '../assets/words/desc-everyday.json?url';
import termsUrl from '../assets/words/desc-terms.json?url';
import wordsUrl from '../assets/words/words.json?url';
import { clipKey, compose, cuesOf, type Program } from '../signs/compose';
import * as mine from '../store/mine';
import { getPrefs, onPrefs, setPrefs } from '../store/prefs';
import { Lexicon } from '../text/lexicon';
import { lineKey, Translator } from '../text/translate';
import type { Gloss, Line } from '../text/types';
import { player } from './player';

// 앱의 상태와 일. 화면(tsx)은 여기 있는 것을 보여 주고 부르기만 한다.

export type Route = 'write' | 'watch' | 'words' | 'record' | 'settings';
/** 녹화할 낱말 */
export interface Wanted { key: string; word: string; no?: number; back: Route }
export interface AppState {
  route: Route; text: string; lines: Line[] | null; program: Program | null; busy: boolean; toast: string | null; lex: Lexicon | null;
  /** 고치는 중인 낱말 [줄, 낱말] */ edit: [number, number] | null; record: Wanted | null;
}
/** 한 번에 옮기는 글의 길이. 영상으로 2~4분쯤 된다 */
export const MAX_TEXT = 500;
export const SAMPLE = '안녕하세요. 만나서 반갑습니다.\n저는 내일 오후 3시에 병원에 가요.\n같이 갈 수 있어요?';

const DRAFT = 'sueoro.text', ROUTES: readonly Route[] = ['write', 'watch', 'words', 'record', 'settings'];
const saved = () => { try { return localStorage.getItem(DRAFT) ?? ''; } catch { return ''; } };
let state: AppState = { route: 'write', text: saved(), lines: null, program: null, busy: false, toast: null, lex: null, edit: null, record: null };
const heard = new Set<() => void>();
export const set = (p: Partial<AppState>) => { state = { ...state, ...p }; for (const f of heard) f(); };
export const get = () => state;
const subscribe = (f: () => void) => { heard.add(f); return () => void heard.delete(f); };
export const useApp = () => useSyncExternalStore(subscribe, get);
export const useMine = () => useSyncExternalStore(mine.subscribe, mine.getVersion);
export const usePlayer = () => useSyncExternalStore(player.subscribe, player.get);

// ── 화면 옮기기: 휴대폰의 뒤로 가기로 앞 화면에 돌아간다 ─────────
export function go(route: Route) { if (route === state.route) return; history.pushState(null, '', `#${route}`); arrive(route); }
function arrive(route: Route) {
  const r = (route === 'watch' && !state.program) || (route === 'record' && !state.record) ? 'write' : route; if (r === state.route) return;
  const from = state.route; if (from === 'watch') spot = here(); set({ route: r, edit: null }); if (r !== 'watch') return r === 'words' ? player.idle() : player.pause();
  // 떠났던 낱말로 돌아온다. 방금 녹화했으면 문장 안에서 어떻게 보이는지 바로 보여 준다
  const i = find(spot); showProgram({ at: i < 0 ? 0 : state.program!.spans[i].start }); if (from === 'record' && i >= 0) player.word(i);
}
/** 지금 보고 있는 낱말 [줄, 낱말] */
let spot: [number, number] | null = null;
const here = (): typeof spot => { const s = state.program?.spans[player.get().span]; return s ? [s.line, s.gloss] : null; }, find = (at: typeof spot) => (at && state.program ? state.program.spans.findIndex((s) => s.line === at[0] && s.gloss === at[1]) : -1);
const fromUrl = () => { const h = location.hash.slice(1) as Route; return ROUTES.includes(h) ? h : 'write'; };
addEventListener('popstate', () => arrive(fromUrl()));
if (location.hash && !['#words', '#settings'].includes(location.hash)) history.replaceState(null, '', location.pathname); else state.route = fromUrl();

let timer = 0;
export function say(toast: string) { clearTimeout(timer); set({ toast }); timer = window.setTimeout(() => set({ toast: null }), 5000); }
/** 소리 대신 떨림으로 알린다 */
export const buzz = (...ms: number[]) => { try { navigator.vibrate?.(ms); } catch { /* 떨림이 없는 기기 */ } };

// ── 사전과 변환기 ───────────────────────────────────────────────
const once = <T,>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f().catch((e) => { p = null; throw e; })); };
const file = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); };
export const lexicon = once(async () => { const lex = new Lexicon(await file(wordsUrl)); set({ lex }); return lex; });
const translator = once(async () => { const [lex, { Garu }] = await Promise.all([lexicon(), import('garu-ko'), mine.ready]); return new Translator(await Garu.load(), lex, mine.recall); });
/** 손 모양 설명 (국립국어원 자료). 일상 수어를 먼저 찾고 없으면 전문 용어에서 */
const everyday = once(() => file(everydayUrl) as Promise<Record<string, string>>), terms = once(() => file(termsUrl) as Promise<Record<string, string>>);
export const describe = async (no: number) => (await everyday())[no] ?? (await terms())[no] ?? null;

export function setText(text: string) { set({ text }); try { localStorage.setItem(DRAFT, text); } catch { /* 저장할 수 없으면 그냥 둔다 */ } }

/** 글을 수어로 바꾸고 바로 보여 준다 */
export async function convert() {
  const text = state.text.trim(); if (!text || state.busy) return; set({ busy: true });
  try {
    const [tr, rig, lex] = await Promise.all([translator(), player.ready, lexicon()]), lines = tr.text(text), program = compose(rig, lines, lex, mine.recorded);
    if (!program.spans.length) { say('수어로 바꿀 말이 없습니다. 한글 문장을 넣어 주세요.'); return; }
    spot = null; set({ lines, program }); player.idle(); go('watch'); showProgram({ play: true }); buzz(40); scrollTo(0, 0);
  } catch (e) { console.error(e); say(player.get().failed ?? '수어로 바꾸지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.'); } finally { set({ busy: false }); }
}
export const PROGRAM = '글';
function showProgram({ play = false, at = 0 } = {}) { const p = state.program; if (p && (player.showing !== PROGRAM || play || at)) player.set({ id: PROGRAM, timeline: p.timeline, spans: p.spans }, { play, at }); }

/** 낱말이 바뀌면 동작을 다시 잇는다. 고친 낱말을 바로 보여 준다 */
function rebuild(lines: Line[], focus?: [number, number]) {
  const { rig } = player, { lex } = state; if (!rig || !lex) return; const program = compose(rig, lines, lex, mine.recorded); set({ lines, program }); if (state.route !== 'watch') return;
  player.set({ id: PROGRAM, timeline: program.timeline, spans: program.spans }, { play: false }); const i = find(focus ?? null); if (i >= 0) player.word(i);
}
let seen = 0;
mine.subscribe(() => { if (mine.motionVersion() === seen) return; seen = mine.motionVersion(); if (!state.lines) return; const at = here(); rebuild(state.lines); const i = find(at); if (i >= 0 && state.route === 'watch') player.seek(state.program!.spans[i].start); });

/** 설정에서 아바타를 바꾸면 새 몸에 맞추어 동작을 다시 잇는다 */
let worn = getPrefs().avatar;
onPrefs(() => {
  const who = getPrefs().avatar, before = worn; if (who === before) return; worn = who;
  player.change(who).then(() => {
    const { lines, lex } = state, { rig } = player; if (worn !== who) return; if (!lines || !lex || !rig) return player.showing === '' || calm() ? player.idle() : player.greet();
    const at = player.get().t, program = compose(rig, lines, lex, mine.recorded); set({ program }); player.set({ id: PROGRAM, timeline: program.timeline, spans: program.spans }, { play: false, at: Math.min(at, program.timeline.duration) });
  }, () => { if (worn !== who) return; worn = before; setPrefs({ avatar: before }); say('아바타를 받지 못했습니다. 인터넷 연결을 확인하고 다시 골라 주세요.'); });
});

/** 사람이 고친 줄은 기억해 두었다가 같은 문장에 다시 쓴다 */
export function changeLine(li: number, glosses: Gloss[], focus?: number) {
  const lines = state.lines!.map((l, i): Line => (i === li ? { ...l, glosses, by: 'person' } : l)); rebuild(lines, focus === undefined ? undefined : [li, focus]); void mine.rememberLine(lineKey(lines[li].text), glosses);
}
export async function resetLine(li: number) { const tr = await translator(), { text } = state.lines![li]; await mine.forgetLine(lineKey(text)); rebuild(state.lines!.map((l, i) => (i === li ? tr.line(text) : l))); say('처음 바꾼 대로 돌려놓았습니다.'); }

export const toRecord = (w: Wanted) => { set({ record: w, edit: null }); go('record'); };
export const wantedOf = (g: Gloss, back: Route): Wanted | null => { const key = clipKey(g); return key ? { key, word: g.word, no: g.no, back } : null; };
export const currentCues = () => (state.lines && state.program ? cuesOf(state.lines, state.program) : []);

// 첫 화면에서 아바타가 먼저 인사한다. 움직임을 줄여 달라고 한 기기에서는 가만히 있는다
function calm() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
void player.ready.then(() => { player.speed = getPrefs().speed; if (!player.showing && !calm()) setTimeout(() => { if (!player.showing) player.greet(); }, 500); }, () => undefined);
