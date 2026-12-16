import { useEffect, useRef, useState } from 'react';
import { isSilent, MAX_SECONDS, record, toSamples, type Recording } from '../speech/audio';
import { recognize } from '../speech/recognizer';
import { setPrefs, usePrefs } from '../store/prefs';
import { buzz } from './state';
import { Btn, Hand, PickFile, Progress, Sheet } from './bits';

type Step = { at: 'ask' } | { at: 'listen'; rec: Recording } | { at: 'work'; load: number; ready: boolean; text: string } | { at: 'fail'; why: string; mic?: boolean };
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** 말을 글로. 소리가 들어오는지 손가락 막대로 보여 준다 */
export function Voice({ file, onClose, onText }: { file?: File; onClose: () => void; onText: (t: string) => void }) {
  const { voiceOk } = usePrefs(), [step, setStep] = useState<Step>({ at: 'ask' }), stop = useRef(new AbortController()), live = useRef<Recording | null>(null);
  useEffect(() => { const a = (stop.current = new AbortController()); if (voiceOk) void begin(); return () => { a.abort(); live.current?.cancel(); live.current = null; }; }, []);

  async function begin() { setPrefs({ voiceOk: true }); if (file) return read(file);
    if (!navigator.mediaDevices?.getUserMedia) return setStep({ at: 'fail', mic: true, why: '이 주소에서는 마이크를 쓸 수 없습니다. https로 시작하는 주소에서 열거나, 녹음한 파일을 넣어 주세요.' });
    try { const rec = await record(); if (stop.current.signal.aborted) return rec.cancel(); live.current = rec; buzz(40); setStep({ at: 'listen', rec }); } catch (e) { setStep({ at: 'fail', mic: true, why: (e as Error).name === 'NotAllowedError' ? '마이크를 쓰도록 허락해 주세요. 주소창 옆의 자물쇠 모양을 누르면 바꿀 수 있습니다.' : '마이크를 찾지 못했습니다. 녹음한 파일을 넣을 수도 있습니다.' }); }
  }
  async function read(data: Blob) {
    const { signal } = stop.current; setStep({ at: 'work', load: 0, ready: false, text: '' });
    const grow = (p: Partial<Extract<Step, { at: 'work' }>>) => setStep((s) => (s.at === 'work' ? { ...s, ...p } : s));
    try {
      const x = await toSamples(data); if (signal.aborted) return; if (isSilent(x)) return setStep({ at: 'fail', why: '말소리가 들리지 않습니다. 마이크 가까이에서 다시 말해 주세요.' });
      const text = await recognize(x, { onProgress: (load) => grow({ load }), onReady: () => grow({ ready: true }), onPartial: (t) => grow({ text: t }) }, signal);
      if (signal.aborted) return; buzz(40, 60, 40); if (text) onText(text); else setStep({ at: 'fail', why: '알아들은 말이 없습니다. 조금 더 또렷하게 말해 주세요.' });
    } catch (e) { if ((e as Error).name !== 'AbortError') { console.error(e); setStep({ at: 'fail', why: /읽을 수|깁니다/.test((e as Error).message) ? (e as Error).message : '말을 글로 바꾸지 못했습니다. 인터넷 연결을 확인하고 다시 해 주세요.' }); } }
  }
  async function finish(rec: Recording) { live.current = null; const data = await rec.stop(); buzz(40); await read(data); }

  return (
    <Sheet title={file ? '파일 듣고 글로 쓰기' : '말하기'} onClose={onClose}>
      {step.at === 'ask' && <>
        <p>처음 한 번 음성 인식기(94MB)를 받습니다. 와이파이에서 받는 것이 좋습니다.</p><p>목소리는 이 기기 안에서만 글로 바꿉니다. 밖으로 보내지 않습니다.</p>
        <Btn kind="main" icon={file ? 'save' : 'mic'} onClick={() => void begin()}>{file ? '받고 시작하기' : '받고 말하기'}</Btn>
      </>}
      {step.at === 'listen' && <Listening rec={step.rec} onDone={() => void finish(step.rec)} />}
      {step.at === 'work' && <>
        {step.ready || step.load >= 0.995 ? <p>말을 글로 바꾸고 있습니다.</p> : <><p>음성 인식기를 준비하고 있습니다. 처음 한 번만 오래 걸립니다.</p><Progress value={step.load} label="음성 인식기 받기" /></>}
        <p className="heard" aria-live="polite">{step.text || '…'}</p><Btn kind="quiet" onClick={onClose}>그만두기</Btn>
      </>}
      {step.at === 'fail' && <>
        <p className="tell bad" role="alert">{step.why}</p>{!file && <Btn kind="main" icon="mic" onClick={() => void begin()}>다시 말하기</Btn>}
        {(file || step.mic) && <PickFile icon="file" accept="audio/*,video/*,.m4a,.mp3,.wav" onPick={(f) => void read(f)}>녹음 파일 고르기</PickFile>}
      </>}
    </Sheet>
  );
}

function Listening({ rec, onDone }: { rec: Recording; onDone: () => void }) {
  const [now, setNow] = useState({ level: 0, s: 0 }), low = useRef(0), done = useRef(onDone); done.current = onDone;
  useEffect(() => { const id = setInterval(() => { const s = rec.seconds(), level = rec.level(); if (level > 0.12) low.current = s; setNow((o) => ({ level: level > o.level ? level : o.level * 0.75 + level * 0.25, s })); if (s >= MAX_SECONDS) { clearInterval(id); done.current(); } }, 70); return () => clearInterval(id); }, [rec]);
  return <><div className="hear"><Hand level={now.level} label="목소리가 클수록 손가락이 길어집니다" /><p className="clock">{clock(now.s)}</p><p>{now.s - low.current > 4 ? '소리가 작습니다. 더 가까이에서 말해 주세요.' : '듣고 있습니다. 말하면 손가락이 올라갑니다.'}</p></div><Btn kind="main" icon="check" onClick={onDone}>다 말했습니다</Btn></>;
}
