import { readNumber } from './hangul';
import type { Lexicon } from './lexicon';
import { ASK, BY_CONTEXT, DONE, DROP, G, PHRASES, TIME, TIME_UNITS, TYPOS, UNIT_OF, USER_WORDS, WORDS, type Sense } from './rules';
import type { Gloss, Line, Mood, Unit } from './types';

/** 형태소 하나. span은 그것이 든 어절의 자리 */
interface Token { text: string; pos: string; start: number; end: number; span: [number, number] }
/** 형태소 분석기(garu-ko)에서 쓰는 만큼만. start·end는 어절의 자리다 */
export interface Analyzer { analyze(text: string): unknown; addUserWords(words: { surface: string; pos: 'NNG'; freq?: number }[]): void }

type Pair = readonly [string, number];
type Role = 'noun' | 'pred' | 'aux' | 'time' | 'ask' | 'num' | 'set' | 'link';
interface Piece { g: Gloss; role: Role; lemma: string; /** 때를 나타내는 말이지만 목적어라서 자리를 옮기지 않는다 */ fixed?: boolean }

const NOUN = new Set(['NNG', 'NNP', 'NNB', 'NR', 'NP', 'XR', 'SL', 'XPN']);
const hangul = (s: string) => /[가-힣]/.test(s);

/** 줄과 문장 부호로 나눈다. 시처럼 줄을 바꾼 글은 줄마다 한 덩어리 */
export function splitText(text: string): string[] {
  const clean = text.normalize('NFC').replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, ' ').replace(/[ \t\u00a0]+/g, ' ');
  const out: string[] = [];
  for (const row of clean.split(/\r?\n/)) for (const s of row.match(/(?:\d[.,:]\d|[^.!?。…])+[.!?。…]*["'”’)\]]*/g) ?? []) if (/[가-힣A-Za-z0-9]/.test(s)) out.push(s.trim());
  return out;
}
/** 고친 문장을 다시 찾을 때 쓰는 열쇠: 띄어쓰기와 부호는 무시 */
export const lineKey = (text: string) => text.normalize('NFC').replace(/[^가-힣A-Za-z0-9?]/g, '').replace(/\?+$/, '?');

export class Translator {
  constructor(private readonly tagger: Analyzer, private readonly lex: Lexicon, private readonly recall: (key: string) => Gloss[] | undefined = () => undefined) {
    tagger.addUserWords(USER_WORDS.map((surface) => ({ surface, pos: 'NNG', freq: 20000 })));
  }

  text(text: string): Line[] { return splitText(text).map((t) => this.line(t)); }

  line(text: string): Line {
    const mood = this.mood(text), saved = this.recall(lineKey(text));
    if (saved) return { text, glosses: saved, mood, by: 'saved' };
    const fixed = TYPOS.reduce((s, [re, to]) => s.replace(re, to), text);
    const skipped: string[] = [], glosses = this.gloss(fixed, skipped);
    return { text, glosses, mood, by: 'rule', ...(skipped.length ? { skipped } : {}) };
  }

  private mood(text: string): Mood {
    const end = text.replace(/["'”’)\]]+$/, '').trimEnd(), bare = end.replace(/[.…]+$/, '');
    // 물음표가 없어도 '-ㅂ니까', '-ㄹ까요'는 묻는 말. '-니까'(까닭)와 가리려고 앞 글자의 받침을 본다
    const tail = (re: RegExp, coda: number) => { const m = re.exec(bare); return !!m && (m[1].charCodeAt(0) - 0xac00) % 28 === coda; };
    if (!end.endsWith('?') && !tail(/([가-힣])니까$/, 17) && !tail(/([가-힣])까요?$/, 8)) return 'say';
    return /무엇|무슨|뭐|뭘|뭔|누구|누가|어디|어느|언제(?!나)|왜|어떻|어떤|어떡|얼마|몇|며칠/.test(text) ? 'askWhat' : 'askYesNo';
  }

  // ── 낱말 고르기 ──
  private sense(lemma: string, around: string): Sense | undefined {
    for (const [re, s] of BY_CONTEXT[lemma] ?? []) if (re.test(around)) return s;
    if (lemma in WORDS) return WORDS[lemma];
    const f = this.lex.find(lemma); if (!f.length) return undefined;
    // 한 글자 말은 뜻이 여럿이라, 사전의 첫머리에 실린 것만 믿는다
    return lemma.length === 1 ? f.find((no) => this.lex.entries.get(no)!.words[0].replace(/\([^)]*\)/g, '') === lemma) : f[0];
  }
  private make(word: string, sense: Sense, at: [number, number]): Gloss[] {
    if (typeof sense !== 'number') return sense.map(([w, no]) => ({ word: w, no, at }));
    const other = this.lex.find(word.endsWith('다') || this.lex.has(word) ? word : `${word}다`).filter((n) => n !== sense && this.lex.entries.get(n)!.daily).slice(0, 5);
    return [{ word, no: sense, at, ...(other.length ? { senses: [sense, ...other] } : {}) }];
  }

  private tokens(text: string): Token[] {
    const raw = (this.tagger.analyze(text) as { tokens: Omit<Token, 'span'>[] }).tokens;
    let cursor = 0;
    return raw.map((x, i): Token => {
      const prev = raw[i - 1], next = raw[i + 1], joined = !!prev && prev.start === x.start && prev.end === x.end;
      // 분석기는 어절의 자리만 알려 주므로, 어절 안에서 글자를 맞춰 형태소의 자리를 찾는다
      if (!joined) cursor = x.start;
      const plain = x.text.replace(/^[ㄱ-ㅎ]/, ''), found = plain ? text.indexOf(plain, cursor) : -1, hit = found >= 0 && found + plain.length <= x.end;
      const start = hit ? found : Math.min(cursor, x.end - 1), end = hit ? found + plain.length : Math.min(start + 1, x.end); if (hit) cursor = end;
      const t: Token = { text: x.text, pos: x.pos, start, end, span: [x.start, x.end] };
      if (x.pos === 'NP' && x.text === '네') return { ...t, text: '너' };
      if (x.pos === 'MM' && x.text === '저') return { ...t, text: '저것' };
      // '추우니까'의 '까', '드리오리다'의 '오리'처럼 씨끝에서 떨어져 나온 조각은 낱말이 아니다
      if (joined && /^NN[GP]$/.test(x.pos) && /^(V[VAX]|EC|EP)$/.test(prev.pos)) return { ...t, text: x.text === '까' && /니$/.test(prev.text) ? '니까' : x.text, pos: 'EC' };
      if (x.pos === 'XSN' && !joined) return { ...t, pos: 'NNG' };
      // 줄어든 말 '꿨어요, 춰요'의 줄기를 이름씨로 볼 때
      const short = /^NN[GP]$/.test(x.pos) && next && /^(E|JX|VX|VV)/.test(next.pos) ? ({ 꿨: '꾸', 꿔: '꾸', 궈: '꾸', 췄: '추', 춰: '추' } as Record<string, string>)[x.text] : undefined;
      if (short) return { ...t, text: short, pos: 'VV' };
      // 분석기가 '가요', '와요'의 줄기를 이름씨로 볼 때가 있다
      if (x.pos === 'NNG' && next?.text === '요' && next.pos === 'JX' && /^(가|와|봐|자|사|타|서)$/.test(x.text)) return { ...t, pos: 'VV', text: ({ 와: '오', 봐: '보' } as Record<string, string>)[x.text] ?? x.text };
      return t;
    });
  }

  // ── 한 줄 ──
  private gloss(text: string, skipped: string[]): Gloss[] {
    const set = this.setPhrases(text), toks = this.tokens(text);
    const lemmas = toks.map((t) => (/^(VV|VA|VX|VCN)$/.test(t.pos) ? `${t.text}다` : t.text));
    const clauses: Piece[][] = [[]]; const put = (...p: Piece[]) => clauses[clauses.length - 1].push(...p); const cut = () => { if (clauses[clauses.length - 1].length) clauses.push([]); };
    const last = () => { const c = clauses[clauses.length - 1]; return c[c.length - 1]; };
    const pieces = (word: string, s: Sense, role: Role, t: { span: [number, number] }): Piece[] => this.make(word, s, t.span).map((g) => ({ g, role, lemma: word }));
    const aux = (p: Pair, t: Token): Piece => ({ g: { word: p[0], no: p[1], at: t.span }, role: 'aux', lemma: p[0] });

    let i = 0, usedSet = 0, negate: Token | null = null;
    const flushSet = (until: number) => { while (usedSet < set.length && set[usedSet].start <= until) { const s = set[usedSet++]; put(...s.glosses.map((g): Piece => ({ g, role: g.num !== undefined ? (when(g, s.stop) ? 'time' : 'num') : 'set', lemma: g.word }))); if (s.end) cut(); } };
    // '30분'은 시각의 일부일 때만, '4월 20일'은 문장을 맺는 말이 아닐 때만 앞으로 보낸다 (이어진 날짜는 한 덩어리로)
    const when = (g: Gloss, stop: number) => { const tail = text.slice(stop).replace(/^(\s*\d+\s*[년월일시분])+/, ''); return !!g.unit && TIME_UNITS.has(g.unit) && (g.unit !== '분' || /시\s*\d+\s*분$/.test(text.slice(0, stop))) && !/^(입니다|이에요|예요|이다|이야|이고|이며)/.test(tail); };
    while (i < toks.length) {
      const t = toks[i]; flushSet(t.start);
      if (set.some((s) => t.start < s.stop && t.end > s.start)) { i++; continue; }
      const around = lemmas.slice(Math.max(0, i - 5), i + 6).join(' '), next = toks[i + 1];

      // 수: 하나, 세 번, 스물다섯 살
      if (t.pos === 'NR' || t.pos === 'MM' || t.pos === 'SN') {
        let j = i, raw = ''; while (j < toks.length && /^(NR|MM|SN)$/.test(toks[j].pos) && readNumber(raw + toks[j].text) !== null) raw += toks[j++].text;
        const n = raw ? readNumber(raw) : null, counter = toks[j], unit = counter && /^NN[BG]$/.test(counter.pos) ? UNIT_OF[counter.text] : undefined;
        if (n !== null && !(t.pos === 'MM' && /^(이|일|오|구|사)$/.test(t.text))) {
          if (unit) {
            const native = !/\d/.test(raw), u: Unit = native && counter.text === '분' ? '명' : native && counter.text === '번' ? '개' : unit;
            const word = text.slice(t.start, counter.end), g: Gloss = { word, num: String(n), ...(u === '개' ? {} : { unit: u }), at: [t.span[0], counter.span[1]] };
            put({ g, role: TIME_UNITS.has(u) && !(u === '년' && native) ? 'time' : 'num', lemma: word }); i = j + 1;
            if (toks[i]?.text === '반' && (u === '시' || u === '시간')) { put({ g: { word: '반', no: G.반[1], at: toks[i].span }, role: last()!.role, lemma: '반' }); i++; }
            continue;
          }
          if (t.pos !== 'MM') { put({ g: { word: raw, num: String(n), at: [t.span[0], toks[j - 1].span[1]] }, role: 'num', lemma: raw }); i = j; continue; }
          i = j; continue; // '한 남자'의 '한'
        }
      }
      // 몇 시, 몇 명, 무슨 일, 어느 나라 → 이름 먼저, 묻는 말은 뒤로
      if (t.text === '몇' || ((t.pos === 'MM' || t.pos === 'VA') && /^(무슨|어느|어떤)$/.test(t.text))) {
        const c = toks[i + 1], at = t.span;
        const of: Record<string, Pair> = { 시: G.시간, 시간: G.시간, 분: toks[i + 2]?.pos === 'VCP' || toks[i + 2]?.pos === 'JKS' ? G.사람 : G.시간, 명: G.사람, 사람: G.사람, 살: G.나이, 월: G.달, 달: G.달, 개월: G.달, 년: G.년, 번: G.번호, 호: G.번호, 일: ['날', 4374] };
        if (t.text === '몇' && c && of[c.text]) { put({ g: { word: of[c.text][0], no: of[c.text][1], at: c.span }, role: 'ask', lemma: c.text }, { g: { word: '몇', no: G.몇[1], at }, role: 'ask', lemma: '몇' }); i += 2; continue; }
        put({ g: { word: t.text, no: ASK[t.text] as number, at }, role: 'ask', lemma: t.text }); i++; continue;
      }

      // 이름씨 무리: 사전에 있는 가장 긴 묶음을 찾는다
      if (NOUN.has(t.pos) || t.pos === 'MM' || t.pos === 'MAG' || t.pos === 'MAJ' || t.pos === 'IC') {
        const pred = next && /^(XSV|XSA)$/.test(next.pos);
        // '봄비라는 시' → 시 이름 봄비
        if (next?.pos === 'VCP' && /^(란|이란|라는|라고|이라는|라)$/.test(toks[i + 2]?.text ?? '') && toks[i + 3] && NOUN.has(toks[i + 3].pos) && !/^(말|뜻|것|거|게|건)$/.test(toks[i + 3].text)) {
          const head = this.nouns(toks, i + 3, text, around, skipped); put(...head.pieces, aux(G.이름, t), ...this.nouns(toks, i, text, around, skipped, i + 1).pieces.map((p) => ({ ...p, fixed: true }))); i = head.next; continue;
        }
        if (ASK[t.text] !== undefined && !pred) { put(...pieces(t.text, ASK[t.text], 'ask', t)); i++; continue; }
        if (t.text === '안' && t.pos === 'MAG') { negate = t; i++; continue; }
        if (t.text === '못' && t.pos === 'MAG') { negate = t; i++; continue; }
        if (pred && /^(하|되|시키|받|당하|스럽|롭|답)$/.test(next.text)) {
          const base = t.text, whole = `${base}${next.text === '되' ? '되' : '하'}다`, s = this.sense(whole, around) ?? this.sense(`${base}하다`, around) ?? this.sense(base, around) ?? (this.lex.find(`${base}스럽다`)[0] as number | undefined);
          if (s !== undefined) put(...pieces(s === WORDS[base] || !(whole in WORDS) ? base : whole, s, 'pred', t));
          else put(...this.nouns(toks, i, text, around, skipped, i + 1).pieces.map((p): Piece => ({ ...p, role: 'pred' })));
          i = this.endings(toks, i + 2, `${base}하다`, put, cut, aux, last, negate, clauses); negate = null; continue;
        }
        if (t.pos === 'IC' && WORDS[t.text] === undefined) { i++; continue; }
        if (t.pos === 'MAJ') { if (WORDS[t.text] !== undefined) put(...pieces(t.text, WORDS[t.text], 'link', t)); i++; continue; }
        const r = this.nouns(toks, i, text, around, skipped); const after = toks[r.next];
        if (after?.pos === 'JKO') r.pieces.forEach((p) => (p.fixed = true));
        put(...r.pieces); i = Math.max(r.next, i + 1); continue;
      }

      // 풀이말
      if (/^(VV|VA|VCN|VX)$/.test(t.pos)) {
        let lemma = `${t.text}다`; const honor = /^(세요|시|셔|십|실|신|셨)/.test(next?.text ?? '');
        if (t.text === '들' && t.pos === 'VV') lemma = honor ? '먹다' : /가방|짐|손|무겁|상자|물건/.test(around) ? '들다' : '듣다';
        if (t.text === '되' && negate?.text === '안') { put(aux(G.안됨, t)); negate = null; i = this.endings(toks, i + 1, '안되다', put, cut, aux, last, null, clauses); continue; }
        if (ASK[lemma] !== undefined) { put(...pieces(lemma, ASK[lemma], 'ask', t)); i = this.endings(toks, i + 1, lemma, put, cut, aux, last, null, clauses); continue; }
        const prev = last(); let s = this.sense(lemma, around);
        // '운동을 하다'의 '하다'는 앞말이 뜻을 다 나타낸다
        if (lemma === '하다' && prev && (prev.role === 'noun' || prev.role === 'pred')) s = [];
        if (lemma === '되다' && prev && /^(ask|num|time)$/.test(prev.role)) s = [];
        if (lemma === '걸리다' && s !== 9359 && prev?.lemma === '얼마나' && prev.role === 'ask') put({ g: { word: '시간', no: G.시간[1], at: t.span }, role: 'noun', lemma: '시간' });
        if (s === undefined) { const g: Gloss = { word: lemma, at: t.span }; put({ g, role: 'pred', lemma }); } else put(...pieces(lemma, s, 'pred', t));
        i = this.endings(toks, i + 1, lemma, put, cut, aux, last, negate, clauses); negate = null; continue;
      }

      if (t.pos === 'VCP') { i = this.endings(toks, i + 1, '이다', put, cut, aux, last, null, clauses); continue; }
      // 토씨
      if (t.text === '까지' && /^J/.test(t.pos)) put({ ...aux(G.까지, t), role: last()?.role ?? 'noun' });
      else if (t.text === '부터' && /^J/.test(t.pos)) put({ ...aux(G.부터, t), role: last()?.role ?? 'noun' });
      else if (t.text === '만' && t.pos === 'JX' && last()?.role !== 'time' && last()?.role !== 'num') put({ ...aux(G.만, t), role: 'noun' });
      else if (/^(처럼|같이)$/.test(t.text) && /^J/.test(t.pos)) put(aux(G.같다, t));
      else if (t.pos === 'SW' && t.text === '%') put(aux(G.퍼센트, t));
      else if (t.pos === 'SP' && t.text === ',') { const g = last()?.g; if (g) g.rest = true; }
      i++;
    }
    flushSet(Infinity);
    return this.order(clauses);
  }

  /** 이어진 이름씨를 사전 낱말로 묶는다. 사전에 없으면 둘로 쪼개 보고, 그래도 없으면 지문자 */
  private nouns(toks: Token[], from: number, text: string, around: string, skipped: string[], limit = toks.length): { pieces: Piece[]; next: number } {
    const t = toks[from], role = (w: string): Role => (TIME.has(w) ? 'time' : ASK[w] !== undefined ? 'ask' : 'noun');
    let to = from; while (to + 1 < limit && to - from < 4 && (NOUN.has(toks[to + 1].pos) || toks[to + 1].pos === 'XSN') && !(toks[to + 1].pos === 'NNB' && UNIT_OF[toks[to + 1].text])) to++;
    for (let j = to; j >= from; j--) {
      const part = toks.slice(from, j + 1), joined = part.map((x) => x.text).join(''), spaced = text.slice(t.start, toks[j].end);
      for (const w of new Set([joined, spaced])) {
        if (j > from && !(w in WORDS) && !this.lex.has(w)) continue;
        const s = this.sense(w, around); if (s === undefined) continue;
        return { pieces: this.make(w, s, [t.span[0], toks[j].span[1]]).map((g) => ({ g, role: role(w), lemma: w })), next: j + 1 };
      }
    }
    const w = t.text, at = t.span, next = from + 1;
    if (DROP.has(w) || t.pos === 'XPN' || (t.pos === 'NNB' && w.length === 1)) return { pieces: [], next };
    if (t.pos === 'NNP') return { pieces: [{ g: { word: w, spell: w, at }, role: 'noun', lemma: w }], next };
    if (t.pos === 'MAG' || t.pos === 'IC' || t.pos === 'MM') {
      const stem = w.replace(/(히|이|게)$/, ''), s = stem !== w ? [`${stem}하다`, `${stem}다`, stem].map((x) => this.sense(x, around)).find((x) => x !== undefined) : undefined;
      if (s !== undefined) return { pieces: this.make(w, s, at).map((g) => ({ g, role: 'noun', lemma: w })), next };
      skipped.push(w); return { pieces: [], next };
    }
    // 김치찌개 → 김치 + 찌개, 서울역 → 서울 + 역
    for (let k = w.length - 1; k >= 1; k--) {
      const a = w.slice(0, k), b = w.slice(k), tail: Record<string, Pair> = { 집: ['집', 8410], 실: ['방', 8493], 역: ['곳', 4623], 장: ['곳', 4623], 소: ['곳', 4623], 점: ['가게', 11699], 비: ['돈', 2374], 료: ['돈', 2374], 인: ['사람', 8239], 자: ['사람', 8239], 과: ['곳', 4623], 날: ['날', 4374], 법: ['법', 6561], 관: ['곳', 4623], 원: ['곳', 4623] };
      const sa = a.length > 1 ? this.known(a, around) : undefined, sb = b.length > 1 ? this.known(b, around) : tail[b]?.[1]; if (sa === undefined || sb === undefined) continue;
      return { pieces: [...this.make(a, sa, at), ...(b.length > 1 ? this.make(b, sb, at) : [{ word: tail[b][0], no: tail[b][1], at }])].map((g) => ({ g, role: role(a), lemma: w })), next };
    }
    return { pieces: hangul(w) || /[A-Za-z]/.test(w) ? [{ g: { word: w, spell: w, at }, role: role(w), lemma: w }] : [], next };
  }
  /** 동작까지 있는 낱말만 */
  private known(w: string, around: string): Sense | undefined { const s = this.sense(w, around); return typeof s === 'number' ? (s < 0 || this.lex.hasMotion(s) ? s : undefined) : s; }

  /** 풀이말 뒤의 씨끝을 읽어 수어의 도움말로 바꾼다: -고 싶다, -ㄹ 수 있다, -지 마세요 … 다음에 볼 자리를 돌려준다 */
  private endings(toks: Token[], from: number, lemma: string, put: (...p: Piece[]) => void, cut: () => void, aux: (p: Pair, t: Token) => Piece, last: () => Piece | undefined, negate: Token | null, clauses: Piece[][]): number {
    let i = from; const at = (k: number) => toks[k] as Token | undefined, next = (k: number) => at(k + 1), is = (k: number, re: RegExp, pos?: RegExp) => { const t = at(k); return !!t && re.test(t.text) && (!pos || pos.test(t.pos)); };
    const deny = (t: Token, p: Pair) => { const l = last(); if (p[1] === G.않다[1] && l?.lemma === '있다') { l.g = { word: '없다', no: G.없다[1], at: l.g.at }; l.lemma = '없다'; } else put(aux(p, t)); };
    if (negate) deny(negate, negate.text === '못' || /^(들리다|보이다)$/.test(lemma) ? G.못하다 : G.않다);
    let past = false; const verb = DONE.has(lemma) || DONE.has(lemma.replace(/되다$/, '하다'));
    const done = (t: Token) => { if (past && verb && last()?.role === 'pred' && !negate && !clauses[clauses.length - 1].some((p) => p.role === 'time' || p.role === 'ask' || /^(이미|벌써)$/.test(p.lemma))) put(aux(G.끝, t)); };
    while (i < toks.length) {
      const t = toks[i];
      if (t.pos === 'EP') { if (/^(았|었|였|ㅆ)/.test(t.text)) past = true; i++; continue; }
      if (t.pos === 'XSV' || t.pos === 'XSA') { i++; continue; }
      if (t.pos === 'EC' || t.pos === 'ETM' || t.pos === 'ETN' || t.pos === 'EF') {
        const skip = (k: number) => { while (at(k) && /^(JX|JKS|JKO|JKC)$/.test(at(k)!.pos)) k++; return k; };
        const k = skip(i + 1), u = at(k);
        if (/^지$/.test(t.text) && u) {
          if (is(k, /^않/)) { deny(u, G.않다); i = k + 1; continue; }
          if (is(k, /^못하/)) { put(aux(G.못하다, u)); i = k + 1; continue; }
          if (is(k, /^말$/, /^V/)) { put(aux(G.안됨, u)); i = k + 1; continue; }
        }
        if (/^고$/.test(t.text) && is(k, /^싶/)) { put(aux(G.싶다, u!)); i = k + 1; continue; }
        if (/^고$/.test(t.text) && is(k, /^(있|계시)$/, /^V/)) { i = k + 1; continue; }
        if (/^(어야|아야|여야|야)$/.test(t.text) && is(k, /^(하|되)$/, /^(VX|VV|XSV)$/)) { put(aux(['꼭', G.꼭[1]], u!)); i = k + 1; continue; }
        if (/(ㄹ|을)$/.test(t.text) && is(i + 1, /^수$/)) { const v = skip(i + 2); if (is(v, /^있/)) { put(aux(G.할수있다, at(v)!)); i = v + 1; continue; } if (is(v, /^없/)) { put(aux(G.못하다, at(v)!)); i = v + 1; continue; } }
        if (/^(ㄹ|을)$/.test(t.text) && is(i + 1, /^줄$/)) { const v = skip(i + 2); if (is(v, /^(알|모르)$/)) { put(aux(is(v, /^알$/) ? G.할수있다 : ['모르다', 11931], at(v)!)); i = v + 1; continue; } }
        if (/^(ㄹ|을)$/.test(t.text) && is(i + 1, /^(것|거)$/)) { i = skip(i + 2); if (at(i)?.pos === 'VCP') i++; continue; }
        if (/면$/.test(t.text) && is(i + 1, /^안$/, /MAG/) && is(i + 2, /^되$/)) { put(aux(G.안됨, at(i + 2)!)); i += 3; continue; }
        if (/면$/.test(t.text) && is(i + 1, /^(되|좋)$/, /^V/)) { if (is(i + 1, /^좋$/)) put(aux(G.싶다, at(i + 1)!)); i += 2; continue; }
        if (/^(어도|아도|여도|도)$/.test(t.text) && is(i + 1, /^(되|괜찮|좋)$/, /^V/)) { put(aux(G.괜찮다, at(i + 1)!)); i += 2; continue; }
        if (/^(어|아|여)$/.test(t.text) && u && /^V/.test(u.pos)) {
          if (is(i + 1, /^(주|주시|달)$/, /VX/)) { const rest = toks.slice(i + 2, i + 5).map((x) => x.text).join(''); if (!/^(았|었|셨|ㅆ|시었)/.test(rest)) put(aux(G.부탁, u)); i += 2; continue; }
          if (is(i + 1, /^보$/, /VX/)) { put(aux(G.해보다, u)); i += 2; continue; }
          if (is(i + 1, /^(버리|놓|두|가|오|내|드리|있|계시|지|대|나)$/, /VX/)) { i += 2; continue; }
        }
        if (/^기$/.test(t.text) && is(i + 1, /^때문$/)) { put(aux(G.때문, at(i + 1)!)); i = skip(i + 2); while (at(i)?.pos === 'JKB') i++; cut(); return i; }
        if (t.pos === 'EF') { if (/^(주다|도와주다|알려주다|보여주다|가르쳐주다)$/.test(lemma) && /^(세요|십시오|실래요|시겠어요|ㄹ래요?|시죠|렴|라)$/.test(t.text)) put(aux(G.부탁, t)); done(t); if (/^(까|ㄹ까|을까|ㅂ시다|자|읍시다)$/.test(t.text)) past = false; i++; while (at(i) && /^(JX|JKV)$/.test(at(i)!.pos)) i++; cut(); return i; }
        if (t.pos === 'EC') {
          if (next(i)?.text === '니까') { put(aux(G.때문, t)); cut(); return i + 2; }
          if (/(면|거든)$/.test(t.text) && !/면서$/.test(t.text)) { put(aux(G.면, t)); cut(); return i + 1; }
          if (/(니까|므로|느라)$/.test(t.text)) { put(aux(G.때문, t)); cut(); return i + 1; }
          if (/^(아서|어서|여서|서)$/.test(t.text)) { const l = last(); if (l && /^(아프다|바쁘다|고장|없다|모르다|힘들다|어렵다|춥다|덥다|좋다|싫다|비싸다|늦다|무섭다|피곤하다|피곤|위험하다|많다|적다|비|눈|감기|열|걸리다|배고프다|배부르다|멀다|맵다|짜다|시끄럽다|미끄럽다|못하다|않다)$/.test(l.lemma)) put(aux(G.때문, t)); cut(); return i + 1; }
          if (/지만$/.test(t.text)) { put(aux(G.하지만, t)); cut(); return i + 1; }
          if (/^(고|며|으며|는데|은데|ㄴ데|자마자|다가)$/.test(t.text)) { done(t); cut(); return i + 1; }
          return i + 1;
        }
        // 있다는 것. 처럼 문장을 '것'으로 맺을 때만 남긴다
        if (t.pos === 'ETM') {
          if (is(i + 1, /^(것|거)$/, /NNB/)) { let e = i + 2; const end = !at(e) || /^S/.test(at(e)!.pos); if (end) put({ ...aux(G.것, at(i + 1)!), role: 'noun' }); while (at(e) && /^(J|VCP)/.test(at(e)!.pos)) e++; return e; }
          return i + 1;
        }
        return i + 1;
      }
      return i;
    }
    return i;
  }

  /** 때 → 나머지 → 묻는 말 차례로 놓고, 절 사이에서 숨을 고른다 */
  private order(clauses: Piece[][]): Gloss[] {
    const out: Gloss[] = []; const all = clauses.filter((c) => c.length);
    all.forEach((c, n) => {
      const head: Piece[] = [], time: Piece[] = [], mid: Piece[] = [], ask: Piece[] = [];
      let lead = true;
      for (const p of c) {
        if (lead && (p.role === 'set' || p.role === 'link')) { head.push(p); continue; } lead = false;
        if (p.role === 'time' && !p.fixed) time.push(p); else if (p.role === 'ask') ask.push(p); else mid.push(p);
      }
      // '얼마'처럼 묻는 말 하나뿐인 절은 그대로
      const seq = [...head, ...time, ...mid, ...ask];
      for (const { g } of seq) { const prev = out[out.length - 1]; if (prev && prev.no !== undefined && prev.no === g.no && !prev.rest) { prev.at = prev.at && g.at ? [Math.min(prev.at[0], g.at[0]), Math.max(prev.at[1], g.at[1])] : prev.at; continue; } out.push({ ...g }); }
      if (n < all.length - 1 && out.length) out[out.length - 1].rest = true;
    });
    if (out.length) delete out[out.length - 1].rest;
    return out;
  }

  /** 굳은 말과 아라비아 숫자를 글자 그대로 먼저 찾는다 */
  private setPhrases(text: string): { start: number; stop: number; glosses: Gloss[]; end?: boolean }[] {
    const found: { start: number; stop: number; glosses: Gloss[]; end?: boolean }[] = [];
    const free = (a: number, b: number) => !found.some((f) => a < f.stop && b > f.start);
    for (const [re, pairs] of PHRASES) for (const m of text.matchAll(new RegExp(re.source, 'g'))) if (free(m.index, m.index + m[0].length)) found.push({ start: m.index, stop: m.index + m[0].length, end: true, glosses: pairs.map(([word, no]) => ({ word, no, at: [m.index, m.index + m[0].length] })) });
    const num = (m: RegExpMatchArray, glosses: Gloss[]) => { const a = m.index!, b = a + m[0].length; if (free(a, b)) found.push({ start: a, stop: b, glosses: glosses.map((g) => ({ at: [a, b], ...g })) }); };
    for (const m of text.matchAll(/\d{2,4}[-.\s]\d{3,4}[-.\s]\d{4}|\d{4}-\d{4}/g)) num(m, [{ word: m[0], num: m[0].replace(/[.\s]/g, '-') }]);
    for (const m of text.matchAll(/(?<!\d)(119|112|110|114|113|1339|1388|1577|1588|1544|1330|107)(?![\d원년층호])/g)) num(m, [{ word: m[0], num: [...m[0]].join('-') }]);
    for (const m of text.matchAll(/(\d{1,2}):(\d{2})/g)) num(m, [{ word: `${Number(m[1])}시`, num: String(Number(m[1])), unit: '시' }, ...(Number(m[2]) ? [{ word: `${Number(m[2])}분`, num: String(Number(m[2])), unit: '분' } as Gloss] : [])]);
    for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(억|만|천|백)?\s*(시간|개월|주일|퍼센트|사람|인분|켤레|봉지|조각|그릇|송이|마리|가지|시|분|월|일|년|명|살|세|번|호|층|원|주|달|개|권|장|잔|병|대|회|통|편|%)?(?!\d)/g)) {
      const n = Number(m[1].replace(/,/g, '')) * ({ 억: 1e8, 만: 1e4, 천: 1e3, 백: 100 }[m[2] ?? ''] ?? 1); let u = m[3], tail = m[0].length;
      // '3일'의 '일'과 '3 일하다'를 가린다
      if (u && /\s$/.test(m[0].slice(0, m[0].length - u.length)) && u.length === 1 && /[가-힣]/.test(text[m.index + tail] ?? '') && !/[에은이을부까만동정전후쯤도의]/.test(text[m.index + tail])) { tail -= u.length; u = undefined as unknown as string; }
      const a = m.index, b = a + m[0].slice(0, tail).trimEnd().length; if (!free(a, b)) continue; const word = text.slice(a, b), unit = u ? UNIT_OF[u] : undefined;
      const glosses: Gloss[] = [{ word, num: String(n), ...(unit && unit !== '개' ? { unit } : {}), at: [a, b] }];
      if (u === '%' || u === '퍼센트') glosses.push({ word: '퍼센트', no: G.퍼센트[1], at: [a, b] });
      const half = unit === '시' || unit === '시간' ? /^\s*반(?![가-힣]{2})/.exec(text.slice(b)) : null; if (half) glosses.push({ word: '반', no: G.반[1], at: [b, b + half[0].length] });
      found.push({ start: a, stop: b + (half?.[0].length ?? 0), glosses });
    }
    return found.sort((x, y) => x.start - y.start);
  }
}
