import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { clipKey, shownAs, type Shown } from '../signs/compose';
import { noteOf } from '../signs/library';
import { recorded, signOf } from '../store/mine';
import { dictionaryUrl, type Entry } from '../text/lexicon';
import { toJamo } from '../text/hangul';
import type { Gloss } from '../text/types';
import { changeLine, describe, toRecord, useApp, useMine, wantedOf } from './state';
import { Btn, Icon, Sheet } from './bits';

export const ABOUT: { [K in Shown]: string } = {
  recorded: '카메라로 녹화한 동작입니다.', draft: '사전의 손 모양 설명을 읽고 만든 초안입니다. 농인이 아직 확인하지 않았습니다.', number: '숫자 수어입니다.',
  spell: '이 말의 동작이 아직 없습니다. 그래서 한 글자씩 지문자로 보여 줍니다.', none: '보여 줄 동작이 없습니다.',
};
/** 국립국어원이 적은 손 모양 설명 */
export function HandText({ no }: { no: number }) {
  const [text, setText] = useState<string | null | undefined>(undefined); useEffect(() => { let on = true; setText(undefined); describe(no).then((t) => on && setText(t), () => on && setText(null)); return () => { on = false; }; }, [no]);
  return text ? <details><summary>손 모양 설명 읽기</summary><div><p>{text}</p></div></details> : null;
}
export const DictLink = ({ no }: { no: number }) => <a className="btn" href={dictionaryUrl(no)} target="_blank" rel="noreferrer"><Icon name="out" /><span>한국수어사전에서 영상 보기</span></a>;

/** 낱말 하나를 고친다: 다른 뜻, 다른 말, 녹화, 지문자, 자리 옮기기, 빼기 */
export function WordSheet({ line, gloss, onClose }: { line: number; gloss: number; onClose: () => void }) {
  const { lines, lex } = useApp(), [find, setFind] = useState<'swap' | 'add' | null>(null); useMine(); const list = lines?.[line]?.glosses, g = list?.[gloss]; if (!lex || !list || !g) return null;
  const shown = shownAs(g, lex, recorded), key = clipKey(g), own = key ? signOf(key) : undefined, wanted = wantedOf(g, 'watch'), others = (g.senses ?? []).filter((no) => no !== g.no && (lex.hasMotion(no) || signOf(String(no))));
  const put = (next: Gloss[], focus?: number) => { onClose(); changeLine(line, next, focus); }, swap = (x: Gloss) => put(list.map((o, i) => (i === gloss ? { ...x, at: g.at, rest: g.rest } : o)), gloss);
  const move = (d: 1 | -1) => { const a = list.slice(), [x] = a.splice(gloss, 1); a.splice(gloss + d, 0, x); put(a, gloss + d); };
  if (find) return <Sheet title={find === 'swap' ? `‘${g.word}’ 대신 쓸 말` : '뒤에 넣을 말'} onClose={onClose}><WordSearch first={find === 'swap' && shown === 'spell' ? g.word : ''} onPick={(x) => (find === 'swap' ? swap(x) : put([...list.slice(0, gloss + 1), x, ...list.slice(gloss + 1)], gloss + 1))} /></Sheet>;
  return (
    <Sheet title={`‘${g.num !== undefined ? g.num + (g.unit ?? '') : g.word}’ 고치기`} onClose={onClose}>
      <div className="group" style={{ gap: '.4rem' }}><p>{own?.checked ? '농인이 맞다고 확인한 동작입니다.' : ABOUT[shown]}</p>{g.no !== undefined && noteOf(g.no) && <p className="note">{noteOf(g.no)}</p>}{g.no !== undefined && <HandText no={g.no} />}</div>
      {others.length > 0 && <div><h3>다른 뜻으로 바꾸기</h3><ul className="list">{others.map((no) => <li key={no}><Row entry={lex.entries.get(no)!} onClick={() => swap({ word: g.word, no, senses: g.senses })} /></li>)}</ul></div>}
      <div className="menu">
        {wanted && <Btn kind={shown === 'spell' ? 'main' : undefined} icon="camera" onClick={() => toRecord(wanted)}>{own ? '카메라로 다시 녹화하기' : '카메라로 녹화하기'}</Btn>}
        <Btn icon="search" onClick={() => setFind('swap')}>다른 말로 바꾸기</Btn>
        {g.num === undefined && shown !== 'spell' && toJamo(g.word).length > 0 && <Btn icon="hand" onClick={() => swap({ word: g.word, spell: g.word, senses: g.senses ?? (g.no !== undefined ? [g.no] : undefined) })}>지문자로 쓰기</Btn>}
        <Btn icon="add" onClick={() => setFind('add')}>뒤에 낱말 넣기</Btn>
        <div className="two"><Btn icon="back" disabled={gloss === 0} onClick={() => move(-1)}>앞으로</Btn><Btn icon="forward" disabled={gloss === list.length - 1} onClick={() => move(1)}>뒤로</Btn></div>
        {g.no !== undefined && <DictLink no={g.no} />}
        <Btn kind="warn" icon="trash" disabled={list.length === 1} onClick={() => put(list.filter((_, i) => i !== gloss), Math.max(0, gloss - 1))}>이 낱말 빼기</Btn>
      </div>
    </Sheet>
  );
}

// ── 낱말 찾기 ────────────────────────────────────────────────────
export function Row({ entry, onClick, expanded, children }: { entry: Entry; onClick: () => void; expanded?: boolean; children?: ReactNode }) {
  const { lex } = useApp(), own = signOf(String(entry.no)), has = lex?.hasMotion(entry.no), words = entry.words.slice(0, 5).join(', ');
  return <button type="button" className="pick" onClick={onClick} aria-expanded={expanded}><i className={`dot ${own ? 'solid' : has ? '' : 'none'}`} /><span>{words}<small>{[entry.cat, own ? (own.checked ? '농인이 확인한 동작' : '녹화한 동작') : has ? '' : '동작 없음'].filter(Boolean).join(', ')}</small></span>{children}</button>;
}
export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <div className="find"><Icon name="search" /><input type="search" enterKeyHint="search" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={label} autoComplete="off" lang="ko" /></div>;
}
function WordSearch({ first, onPick }: { first: string; onPick: (g: Gloss) => void }) {
  const { lex } = useApp(), [q, setQ] = useState(first), word = q.trim(), hits = useMemo(() => (lex && word ? lex.search(word, 30) : []), [lex, word]), number = /^\d[\d-]*$/.test(word);
  return (
    <>
      <SearchBox value={q} onChange={setQ} label="낱말 찾기" />
      {word && <ul className="list">
        {number && <li><button type="button" className="pick" onClick={() => onPick({ word, num: word })}><span>{word}<small>숫자 수어</small></span></button></li>}
        {hits.map((e) => <li key={e.no}><Row entry={e} onClick={() => onPick({ word: lex!.label(e.no), no: e.no })} /></li>)}
        {toJamo(word).length > 0 && !number && <li><button type="button" className="pick" onClick={() => onPick({ word, spell: word })}><span>‘{word}’ 지문자로 쓰기<small>한 글자씩 보여 줍니다</small></span></button></li>}
      </ul>}
      {word && !hits.length && <p className="note">사전에 없는 말입니다. 뜻이 비슷한 다른 말로 찾아 보세요.</p>}
    </>
  );
}
