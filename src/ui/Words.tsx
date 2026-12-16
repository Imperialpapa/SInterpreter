import { useEffect, useMemo, useState } from 'react';
import { compile } from '../engine/clip';
import { compose } from '../signs/compose';
import { noteOf } from '../signs/library';
import { allSigns, dropSign, recorded, saveSigns } from '../store/mine';
import { fromFile, toFile, type Sign } from '../store/pack';
import { toJamo } from '../text/hangul';
import { lexicon, say, toRecord, useApp, useMine } from './state';
import { Btn, download, PickFile, Sheet } from './bits';
import { player } from './player';
import { ABOUT, DictLink, HandText, Row, SearchBox } from './WordSheet';

const name = (s: string) => `낱말:${s}`;
/** 무대에서 낱말 하나를 보여 준다: 녹화한 것, 초안, 없으면 지문자 */
async function show(word: string, no?: number, key = no !== undefined ? String(no) : `말:${word}`) {
  const rig = await player.ready, lex = await lexicon(), own = recorded(key); if (own) return player.one(name(word), [own]);
  const draft = no !== undefined ? lex.motionsOf(no) : null; if (draft) return player.one(name(word), draft.map((m) => compile(rig, m)));
  const p = compose(rig, [{ text: word, mood: 'say', by: 'rule', glosses: [{ word, spell: word }] }], lex); if (p.spans.length) player.set({ id: name(word), timeline: p.timeline, spans: p.spans });
}

/** 단어장: 사전에서 찾아 보고, 직접 녹화하고, 모은 동작을 파일로 주고받는다 */
export function Words() {
  const { lex } = useApp(), [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null), [drop, setDrop] = useState<Sign | null>(null), word = q.trim(); useMine();
  useEffect(() => { lexicon().catch(() => say('단어장을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); }, []);
  const hits = useMemo(() => (lex && word ? lex.search(word, 50) : []), [lex, word]), mine = allSigns();
  const flip = (key: string, w: string, no?: number) => { if (open === key) return setOpen(null); setOpen(key); void show(w, no, key); };
  const bring = async (f: File) => { try { const list = fromFile(await f.text()); await saveSigns(list); say(`동작 ${list.length}개를 넣었습니다.`); } catch (e) { say((e as Error).message); } };
  return (
    <div className="body">
      <SearchBox value={q} onChange={(v) => { setQ(v); setOpen(null); }} label="낱말 찾기" />
      {word ? <>
        {!lex && <p>단어장을 여는 중입니다.</p>}
        <ul className="list">{hits.map((e) => { const key = String(e.no), w = lex!.label(e.no), on = open === key; return <li key={key}><Row entry={e} expanded={on} onClick={() => flip(key, w, e.no)} />
          {on && <div className="more"><p>{recorded(key) ? ABOUT.recorded : lex!.hasMotion(e.no) ? ABOUT.draft : ABOUT.spell}</p>{noteOf(e.no) && <p className="note">{noteOf(e.no)}</p>}<div className="row"><Btn icon="play" onClick={() => void show(w, e.no)}>다시 보기</Btn><Btn icon="camera" onClick={() => toRecord({ key, word: w, no: e.no, back: 'words' })}>녹화하기</Btn></div><HandText no={e.no} /><DictLink no={e.no} /></div>}</li>; })}
          {toJamo(word).length > 0 && lex && !hits.some((e) => e.words.includes(word)) && <li><button type="button" className="pick" aria-expanded={open === `말:${word}`} onClick={() => flip(`말:${word}`, word)}><i className="dot none" /><span>‘{word}’ 새로 만들기<small>사전에 없는 말입니다</small></span></button>{open === `말:${word}` && <div className="more"><p>지금은 지문자로 보여 줍니다. 쓰는 수어가 있으면 녹화해 주세요.</p><Btn icon="camera" onClick={() => toRecord({ key: `말:${word}`, word, back: 'words' })}>‘{word}’ 녹화하기</Btn></div>}</li>}
        </ul></> : <>
        <p>낱말을 찾으면 수어로 보여 줍니다.{lex && ` 사전 낱말은 모두 ${lex.entries.size.toLocaleString('ko')}개입니다.`}</p>
        <section className="group" aria-labelledby="mine"><h2 id="mine">녹화한 동작 {mine.length}개</h2>
          {mine.length ? <ul className="list">{mine.map((s) => <li key={s.key}><button type="button" className="pick" aria-expanded={open === s.key} onClick={() => flip(s.key, s.word, s.no)}><i className="dot solid" /><span>{s.word}<small>{[s.checked ? '농인이 확인함' : '확인하기 전', `${s.seconds.toFixed(1)}초`].join(', ')}</small></span></button>
            {open === s.key && <div className="more"><div className="row"><Btn icon="play" onClick={() => void show(s.word, s.no, s.key)}>다시 보기</Btn><Btn icon="camera" onClick={() => toRecord({ key: s.key, word: s.word, no: s.no, back: 'words' })}>다시 녹화하기</Btn></div><div className="row"><Btn kind="quiet" icon="check" aria-pressed={s.checked} onClick={() => void saveSigns([{ ...s, checked: !s.checked }])}>{s.checked ? '확인 취소하기' : '농인이 확인했음'}</Btn><Btn kind="warn" icon="trash" onClick={() => setDrop(s)}>지우기</Btn></div></div>}</li>)}</ul>
            : <p className="tell">아직 없습니다. 낱말을 찾아 ‘녹화하기’를 누르면 내 수어가 아바타의 동작이 됩니다.</p>}
          <div className="row">{mine.length > 0 && <Btn icon="save" onClick={() => download(new Blob([toFile(mine)], { type: 'application/json' }), `수어 동작 ${mine.length}개.json`)}>파일로 내보내기</Btn>}<PickFile icon="file" accept=".json,application/json" onPick={(f) => void bring(f)}>동작 파일 넣기</PickFile></div>
          <p className="note">녹화한 동작은 이 기기에만 있습니다. 다른 기기에서 쓰거나 나누려면 파일로 내보내세요.</p>
        </section></>}
      {drop && <Sheet title={`‘${drop.word}’ 동작을 지울까요?`} onClose={() => setDrop(null)}><p>지우면 되돌릴 수 없습니다. 영상에서는 초안이나 지문자로 바뀝니다.</p><div className="row"><Btn onClick={() => setDrop(null)}>그대로 두기</Btn><Btn kind="warn" icon="trash" onClick={() => { void dropSign(drop.key); setDrop(null); setOpen(null); player.idle(); }}>지우기</Btn></div></Sheet>}
    </div>
  );
}
