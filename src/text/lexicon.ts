import { hasMotion as drawn, motionsOf as draw } from '../signs/library';
import type { SignMotion } from '../engine/clip';

export interface WordsFile { date: string; cats: string[]; everyday: Row[]; terms: Row[] }
/** [표제어 번호, '낱말,낱말', 분류, 이어 만드는 조각의 번호] */
export type Row = [number, string, number, number[]?];
export interface Entry { no: number; words: string[]; cat: string; daily: boolean; parts?: number[] }

const bare = (w: string) => w.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();

/** 한국수어사전의 낱말과 번호. 검색, 동음이의 고르기, 합성어 풀기를 맡는다 */
export class Lexicon {
  readonly date: string;
  readonly entries = new Map<number, Entry>();
  private readonly index = new Map<string, number[]>();
  private readonly ready = new Map<number, boolean>();

  constructor(file: WordsFile) {
    this.date = file.date;
    const add = (rows: Row[], daily: boolean) => {
      for (const [no, words, cat, parts] of rows) {
        const e: Entry = { no, words: words.split(/,(?![^(]*\))/), cat: file.cats[cat], daily, parts }; this.entries.set(no, e);
        for (const w of e.words) for (const k of new Set([w, bare(w)])) if (k) { const a = this.index.get(k); if (!a) this.index.set(k, [no]); else if (!a.includes(no)) a.push(no); }
      }
    };
    add(file.everyday, true); add(file.terms, false);
    for (const [k, list] of this.index) if (list.length > 1) list.sort((a, b) => this.rank(k, a) - this.rank(k, b));
  }

  /** 작을수록 먼저: 동작을 직접 적은 것, 이어 만든 것, 일상 수어, 그 말이 앞쪽에 적힌 것 */
  private rank(word: string, no: number) {
    const e = this.entries.get(no)!; const at = e.words.findIndex((w) => bare(w) === word);
    return (drawn(no) ? 0 : this.hasMotion(no) ? 12 : 100) + (e.daily ? 0 : 50) + Math.min(at, 9) * 2 + (e.words[at] === word ? 0 : 1);
  }

  find(word: string): number[] { return this.index.get(word) ?? []; }
  has(word: string) { return this.index.has(word); }
  label(no: number) { return this.entries.get(no) ? bare(this.entries.get(no)!.words[0]) : ''; }

  /** 동작을 보여 줄 수 있나: 직접 적은 것이거나, 조각이 모두 있어 이어 만들 수 있는 것 */
  hasMotion(no: number): boolean {
    if (drawn(no)) return true; const known = this.ready.get(no); if (known !== undefined) return known;
    this.ready.set(no, false); // 조각이 서로를 가리킬 때 멈추게
    const parts = this.entries.get(no)?.parts, ok = !!parts && parts.every((p) => this.hasMotion(p)); this.ready.set(no, ok); return ok;
  }
  motionsOf(no: number): SignMotion[] | null {
    if (!this.hasMotion(no)) return null;
    return draw(no) ?? this.entries.get(no)!.parts!.flatMap((p) => this.motionsOf(p) ?? []);
  }

  /** 낱말 찾기: 똑같은 말 → 그 말로 시작 → 그 말이 들어간 것. 동작이 있는 것을 앞에 */
  search(query: string, limit = 60): Entry[] {
    const q = bare(query); if (!q) return []; const hit: [number, Entry][] = []; const stem = q.length > 1 ? q.replace(/다$/, '') : q;
    for (const e of this.entries.values()) {
      let s = 99; for (const w0 of e.words) { const w = bare(w0); const v = w === q || w === `${q}다` || w === `${q}하다` ? 0 : w.startsWith(stem) ? 2 + (w.length - stem.length) * 0.1 : w.includes(stem) ? 5 + (w.length - stem.length) * 0.1 : 99; if (v < s) s = v; }
      if (s < 99) hit.push([s + (this.hasMotion(e.no) ? 0 : 1.5) + (e.daily ? 0 : 1), e]);
    }
    return hit.sort((a, b) => a[0] - b[0]).slice(0, limit).map((h) => h[1]);
  }
}

/** 사전의 원래 쪽 (영상은 여기서 본다. 앱에 담지 않는다) */
export const dictionaryUrl = (no: number) => `https://sldict.korean.go.kr/front/sign/signContentsView.do?origin_no=${no}`;
