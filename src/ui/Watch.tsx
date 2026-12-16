import { useEffect, useState, type CSSProperties } from 'react';
import { clipKey, shownAs, type Shown } from '../signs/compose';
import { recorded, signOf } from '../store/mine';
import type { Gloss } from '../text/types';
import { resetLine, set, useApp, useMine, usePlayer } from './state';
import { Btn } from './bits';
import { player } from './player';
import { SaveVideo } from './SaveVideo';
import { clock } from './Voice';
import { WordSheet } from './WordSheet';

const SUB: { [K in Shown]?: string } = { spell: '지문자', none: '동작 없음' };

/** 바꾼 수어를 보고, 낱말을 고치고, 영상으로 저장한다 */
export function Watch() {
  const { lines, program, lex, edit } = useApp(), p = usePlayer(), [saving, setSaving] = useState(false); useMine();
  const at = program?.spans[p.span];
  useEffect(() => { document.querySelector('.chip[aria-current="true"]')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [p.span, program, edit]);
  if (!lines || !program || !lex) return null; const now = at && lines[at.line].glosses[at.gloss], own = (g: Gloss) => { const k = clipKey(g); return k ? signOf(k) : undefined; };
  const kinds = new Set(lines.flatMap((l) => l.glosses.map((g) => shownAs(g, lex, recorded))));
  return (
    <>
      <div className="play">
        <div className="keys">
          <Btn icon="prev" onClick={() => player.step(-1)}>앞 낱말</Btn><Btn kind="main" icon={p.playing ? 'pause' : 'play'} onClick={player.toggle}>{p.playing ? '멈추기' : '보기'}</Btn><Btn icon="next" onClick={() => player.step(1)}>뒤 낱말</Btn>
        </div>
        <div className="time"><input type="range" aria-label="보는 곳" aria-valuetext={`${clock(p.duration)} 가운데 ${clock(p.t)}`} min={0} max={p.duration} step={0.1} value={p.t} style={{ ['--at']: `${(p.t / (p.duration || 1)) * 100}%` } as CSSProperties} onPointerDown={player.pause} onChange={(e) => player.seek(+e.target.value)} /><span>{clock(p.t)} / {clock(p.duration)}</span></div>
      </div>
      <div className="body">
        {lines.map((l, li) => (
          <section className="line" key={`${li}${l.text}`} aria-label={`${li + 1}번째 줄`}>
            <p>{l.text}</p>
            <ol className="chips">{l.glosses.map((g, gi) => { const shown = shownAs(g, lex, recorded), i = program.spans.findIndex((s) => s.line === li && s.gloss === gi), here = i >= 0 && i === p.span, sub = own(g)?.checked ? '농인 확인' : SUB[shown];
              return <li key={gi}><button type="button" className="chip" data-shown={shown} aria-current={here} onClick={() => (i >= 0 ? player.word(i) : set({ edit: [li, gi] }))}>{g.num !== undefined ? `${g.num}${g.unit ?? ''}` : g.word}{sub && <small>{sub}</small>}</button></li>; })}</ol>
            {l.skipped?.length ? <p className="note">옮기지 못하고 뺀 말: {l.skipped.join(', ')}</p> : null}
            {l.by !== 'rule' && <p className="note">고친 줄입니다. 같은 문장에 다시 씁니다. <button type="button" className="fix" onClick={() => void resetLine(li)}>처음대로 돌리기</button></p>}
          </section>
        ))}
        <ul className="legend"><li><i />사전 설명으로 만든 초안. 농인이 확인하기 전입니다.</li>{kinds.has('recorded') && <li><i className="solid" />카메라로 녹화한 동작</li>}</ul>
      </div>
      <div className="bar"><Btn icon="pen" disabled={!now} onClick={() => { if (at) { player.pause(); set({ edit: [at.line, at.gloss] }); } }}>낱말 고치기</Btn><Btn kind="main" className="wide" icon="film" onClick={() => { player.pause(); setSaving(true); }}>영상 만들기</Btn></div>
      {edit && <WordSheet line={edit[0]} gloss={edit[1]} onClose={() => set({ edit: null })} />}
      {saving && <SaveVideo onClose={() => setSaving(false)} />}
    </>
  );
}
