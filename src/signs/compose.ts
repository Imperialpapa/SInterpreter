import { compile, sequence, type Clip, type Item, type SignMotion, type Timeline } from '../engine/clip';
import { FACES, type FaceWeights } from '../engine/face';
import type { Rig } from '../engine/rig';
import { toJamo } from '../text/hangul';
import type { Lexicon } from '../text/lexicon';
import type { Gloss, Line, Mood } from '../text/types';
import { isJamo, jamoMotion } from './fingerspell';
import { numberMotions } from './numbers';

/** 이 낱말을 무엇으로 보여 주나: 농인이 녹화한 동작, 사전 설명으로 만든 초안, 숫자, 지문자 */
export type Shown = 'recorded' | 'draft' | 'number' | 'spell' | 'none';
/** 녹화한 동작을 찾는 열쇠. 숫자는 규칙으로 만들므로 녹화하지 않는다 */
export const clipKey = (g: Gloss) => (g.num !== undefined ? undefined : g.no !== undefined ? String(g.no) : `말:${g.spell ?? g.word}`);
export type Recorded = (key: string) => Clip | undefined;

export function shownAs(g: Gloss, lex: Lexicon, recorded: Recorded): Shown {
  const key = clipKey(g); if (key && recorded(key)) return 'recorded';
  if (g.num !== undefined) return 'number';
  if (g.no !== undefined && lex.hasMotion(g.no)) return 'draft';
  return toJamo(g.spell ?? g.word).length ? 'spell' : 'none';
}

export interface Span { line: number; gloss: number; start: number; end: number }
export interface Program { timeline: Timeline; spans: Span[] }

const LINE_PAUSE = 0.5, CLAUSE_PAUSE = 0.2, SYLLABLE_PAUSE = 0.05;
const compiled = new WeakMap<Rig, Map<SignMotion, Clip>>(); // 아바타마다 얼굴과 몸의 깊이가 달라 따로 계산한다
const build = (rig: Rig, m: SignMotion) => { let all = compiled.get(rig); if (!all) compiled.set(rig, (all = new Map())); let c = all.get(m); if (!c) all.set(m, (c = compile(rig, m))); return c; };

function itemsOf(rig: Rig, g: Gloss, lex: Lexicon, recorded: Recorded): Item[] {
  const key = clipKey(g), own = key && recorded(key); if (own) return [{ clip: own }];
  if (g.num !== undefined) return numberMotions(g.num, g.unit).map((m) => ({ clip: compile(rig, m), quick: /[-]|^0\d/.test(g.num!) }));
  const draft = g.no !== undefined ? lex.motionsOf(g.no) : null; if (draft) return draft.map((m) => ({ clip: build(rig, m) }));
  // 지문자: 글자마다 아주 짧게 끊는다
  return toJamo(g.spell ?? g.word).flatMap((syllable) => {
    const list: Item[] = syllable.flatMap((c) => (isJamo(c) ? [{ clip: compile(rig, jamoMotion(c)), quick: true }] : numberMotions(c).map((m) => ({ clip: compile(rig, m), quick: true }))));
    if (list.length) list[list.length - 1].pause = SYLLABLE_PAUSE; return list;
  });
}

/** 묻는 말은 마지막 동작에 표정을 얹고 조금 더 머문다. 한국수어에서 물음표를 대신하는 문법이다 */
function ask(clip: Clip, mood: Mood): Clip {
  if (mood === 'say' || !clip.frames.length) return clip;
  const over = (f: FaceWeights): FaceWeights => ({ ...f, ...FACES[mood] }), frames = clip.frames.map((f) => ({ ...f, face: over(f.face), head: [f.head[0], f.head[1] + 4, f.head[2]] as const }));
  const end = frames[frames.length - 1]; return { ...clip, frames: [...frames, { ...end, t: clip.duration + 0.38, pass: false, arcR: undefined, arcL: undefined }] as Clip['frames'], duration: clip.duration + 0.38 };
}

/** 여러 줄을 하나의 동작으로 잇는다 */
export function compose(rig: Rig, lines: readonly Line[], lex: Lexicon, recorded: Recorded = () => undefined): Program {
  const items: Item[] = [], owner: [number, number][] = [];
  lines.forEach((line, li) => {
    const from = items.length;
    line.glosses.forEach((g, gi) => {
      const list = itemsOf(rig, g, lex, recorded); for (const it of list) { items.push({ ...it }); owner.push([li, gi]); }
      if (g.rest && list.length) items[items.length - 1].pause = CLAUSE_PAUSE;
    });
    if (items.length === from) return;
    const last = items[items.length - 1]; last.clip = ask(last.clip, line.mood); last.pause = LINE_PAUSE;
  });
  if (items.length) delete items[items.length - 1].pause;
  const timeline = sequence(rig, items), spans: Span[] = [];
  timeline.spans.forEach(({ start, end }, i) => {
    const [line, gloss] = owner[i], s = spans[spans.length - 1];
    if (s && s.line === line && s.gloss === gloss) s.end = end; else spans.push({ line, gloss, start, end });
  });
  return { timeline, spans };
}

/** 줄마다 자막이 떠 있을 때. 다음 줄이 시작될 때까지 빈틈 없이 둔다 */
export interface Cue { line: number; start: number; end: number; text: string }
export function cuesOf(lines: readonly Line[], { spans, timeline }: Program): Cue[] {
  const cues: Cue[] = []; for (const s of spans) { const c = cues[cues.length - 1]; if (c?.line === s.line) c.end = s.end; else cues.push({ line: s.line, start: s.start, end: s.end, text: lines[s.line].text.trim() }); }
  cues.forEach((c, i) => { const next = cues[i + 1]; if (next) c.end = next.start = (c.end + next.start) / 2; else c.end = timeline.duration; if (!i) c.start = 0; }); return cues;
}

/** 지금 보여 주고 있는 낱말. 앞 동작에서 넘어오는 중이면 이미 다음 낱말로 본다 */
export function spanAt(spans: readonly Span[], t: number): number {
  let found = -1; for (let i = 0; i < spans.length; i++) { const from = i ? (spans[i - 1].end + spans[i].start) / 2 : 0; if (t >= from) found = i; else break; }
  return found;
}
