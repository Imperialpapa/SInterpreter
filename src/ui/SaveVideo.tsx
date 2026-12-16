import { useEffect, useRef, useState } from 'react';
import type { Made } from '../export/video';
import { BACKGROUNDS, setPrefs, usePrefs, type Prefs } from '../store/prefs';
import { buzz, currentCues, useApp } from './state';
import { Btn, Choice, download, Progress, Sheet, Switch } from './bits';
import { player } from './player';
import { clock } from './Voice';

type Step = { at: 'ask' } | { at: 'make'; done: number; left: number | null } | { at: 'done'; made: Made; url: string } | { at: 'fail'; why: string };

/** 글의 첫 문장으로 파일 이름을 짓는다. 낱말 가운데에서 자르지 않는다 */
function fileName(text: string) { const s = text.trim().split(/[\n.!?]/)[0].replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim(); return `수어 ${s.length > 24 ? s.slice(0, 25).replace(/\s\S*$/, '').slice(0, 24) : s}`.trim(); }

/** 영상 파일로 만들어 저장하거나 보낸다 */
export function SaveVideo({ onClose }: { onClose: () => void }) {
  const { program, text } = useApp(), prefs = usePrefs(), v = prefs.video, [step, setStep] = useState<Step>({ at: 'ask' }), stop = useRef(new AbortController()), url = useRef('');
  const put = (p: Partial<Prefs['video']>) => setPrefs({ video: { ...v, ...p } }), name = fileName(text);
  useEffect(() => () => { stop.current.abort(); if (url.current) URL.revokeObjectURL(url.current); }, []);
  async function start() {
    stop.current = new AbortController(); setStep({ at: 'make', done: 0, left: null }); const began = performance.now(); let told = 0;
    try {
      const { makeVideo } = await import('../export/video');
      const made = await makeVideo(program!.timeline, currentCues(), { avatar: player.who, shape: v.shape, size: v.size, background: v.background, captions: v.captions, mirror: prefs.left, label: v.label ? 'AI 수어 초안' : null }, { signal: stop.current.signal, onProgress: (done) => { const now = performance.now(); if (now - told < 250 && done < 1) return; told = now; setStep({ at: 'make', done, left: done > 0.05 ? ((now - began) / 1000 / done) * (1 - done) : null }); } });
      url.current = URL.createObjectURL(made.blob); buzz(60, 60, 60); setStep({ at: 'done', made, url: url.current });
    } catch (e) { if ((e as Error).name !== 'AbortError') { console.error(e); setStep({ at: 'fail', why: /브라우저/.test((e as Error).message) ? (e as Error).message : '영상을 만들지 못했습니다. 화질을 낮추어 다시 해 주세요.' }); } }
  }
  const send = async (made: Made) => { try { await navigator.share({ files: [new File([made.blob], `${name}.${made.ext}`, { type: made.type })] }); } catch (e) { if ((e as Error).name !== 'AbortError') setStep({ at: 'fail', why: '보내지 못했습니다. 저장한 뒤에 보내 주세요.' }); } };
  const canSend = (made: Made) => { try { return !!navigator.canShare?.({ files: [new File([made.blob], `a.${made.ext}`, { type: made.type })] }); } catch { return false; } };
  return (
    <Sheet title={step.at === 'done' ? '영상을 만들었습니다' : '영상 만들기'} onClose={onClose}>
      {step.at === 'ask' && <>
        <Choice title="화면 모양" options={[['세로 (휴대폰)', 'tall'], ['가로 (TV, 컴퓨터)', 'wide']]} value={v.shape} onChange={(shape) => put({ shape })} />
        <Choice title="화질" options={[['선명하게', 1080], ['가볍게', 720]]} value={v.size} onChange={(size) => put({ size })} />
        <Choice title="배경색" options={BACKGROUNDS.map(([n, c]) => [n, c, c] as const)} value={v.background} onChange={(background) => put({ background })} />
        <Switch title="글 자막 넣기" help="남이 쓴 시나 글을 널리 올릴 때는 끄는 것이 안전합니다. 글의 저작권은 따로 있습니다." value={v.captions} onChange={(captions) => put({ captions })} />
        <Switch title="‘AI 수어 초안’ 표시 넣기" help="보는 사람이 사람의 수어와 구별할 수 있습니다." value={v.label} onChange={(label) => put({ label })} />
        <Btn kind="main" icon="film" onClick={() => void start()}>{clock(program?.timeline.duration ?? 0)} 영상 만들기</Btn>
      </>}
      {step.at === 'make' && <><p>영상을 만들고 있습니다. 이 화면을 켜 두세요.</p><Progress value={step.done} label="영상 만들기" /><p className="clock" aria-live="off">{Math.round(step.done * 100)}%</p>{step.left !== null && <p className="note">{step.left < 60 ? `${Math.max(1, Math.round(step.left))}초쯤 남았습니다.` : `${Math.round(step.left / 60)}분쯤 남았습니다.`}</p>}<Btn onClick={onClose}>그만두기</Btn></>}
      {step.at === 'done' && <><video src={step.url} controls playsInline loop muted autoPlay={!matchMedia('(prefers-reduced-motion: reduce)').matches} /><p className="note">{clock(step.made.seconds)}, {(step.made.blob.size / 1e6).toFixed(1)}MB, {step.made.ext.toUpperCase()}</p><div className="row"><Btn kind="main" icon="save" onClick={() => download(step.made.blob, `${name}.${step.made.ext}`)}>저장하기</Btn>{canSend(step.made) && <Btn icon="share" onClick={() => void send(step.made)}>보내기</Btn>}</div></>}
      {step.at === 'fail' && <><p className="tell bad" role="alert">{step.why}</p><Btn kind="main" onClick={() => setStep({ at: 'ask' })}>다시 고르기</Btn></>}
    </Sheet>
  );
}
