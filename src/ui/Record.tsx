import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { canUseCamera, closeCamera, film, openCamera } from '../capture/camera';
import type { Captured } from '../capture/retarget';
import type { Track } from '../capture/tracker';
import { saveSigns } from '../store/mine';
import { pack } from '../store/pack';
import { setPrefs, usePrefs } from '../store/prefs';
import { buzz, go, say, useApp } from './state';
import { Btn, Choice, PickFile, Progress, Switch } from './bits';
import { player } from './player';

type Step = { at: 'ready' } | { at: 'camera' } | { at: 'count'; n: number } | { at: 'film'; left: number } | { at: 'work'; load: number } | { at: 'check'; track: Track } | { at: 'fail'; why: string };
const WHY = { nobody: '사람을 찾지 못했습니다. 머리부터 허리까지 화면에 다 보이게 찍어 주세요.', hands: '손을 찾지 못했습니다. 밝은 곳에서, 손이 화면 밖으로 나가지 않게 찍어 주세요.', far: '사람이 너무 작게 보입니다. 카메라에 조금 더 가까이 오세요.', cut: '손이 가려지거나 흐린 때가 있었습니다. 아바타의 손이 맞는지 잘 보아 주세요.' };

/** 동작의 앞이나 뒤가 잘렸을 수 있을 때 */
const edge = ({ early, late }: Captured) => (early && late ? '영상 처음부터 끝까지 손이 올라와 있었습니다. 동작의 앞뒤가 빠지지 않았는지 보아 주세요.' : early ? '녹화가 시작될 때 손이 이미 올라와 있었습니다. 앞부분이 빠졌으면, 손을 내리고 기다렸다가 다시 찍어 주세요.' : late ? '녹화가 끝날 때 손이 아직 올라와 있었습니다. 뒷부분이 빠졌으면, 녹화하는 시간을 늘려 다시 찍어 주세요.' : null);

/** 카메라로 수어를 찍어 아바타의 동작으로 만든다 */
export function Record() {
  const { record: want } = useApp(), prefs = usePrefs(), [step, setStep] = useState<Step>({ at: 'ready' }), [wait, setWait] = useState(5), [long, setLong] = useState(6), [left, setLeft] = useState(false), [checked, setChecked] = useState(false), [got, setGot] = useState<Captured | null>(null), [trim, setTrim] = useState<[number, number] | null>(null), [aspect, setAspect] = useState(4 / 3);
  const cam = useRef<MediaStream | null>(null), run = useRef(new AbortController()), video = useRef<HTMLVideoElement | null>(null), over = document.getElementById('over'), shooting = step.at === 'camera' || step.at === 'count' || step.at === 'film';
  useEffect(() => { player.idle(); return () => { run.current.abort(); closeCamera(cam.current); cam.current = null; player.idle(); }; }, []);
  const show = (v: HTMLVideoElement | null) => { video.current = v; if (v && cam.current && v.srcObject !== cam.current) { v.srcObject = cam.current; void v.play().catch(() => undefined); } };

  async function open() {
    setPrefs({ cameraOk: true }); setGot(null);
    void import('../capture/tracker').then((t) => t.prepare()).catch(() => undefined); // 찍는 동안 인식기를 미리 받는다
    try { cam.current = await openCamera(); setStep({ at: 'camera' }); } catch (e) { setStep({ at: 'fail', why: (e as Error).name === 'NotAllowedError' ? '카메라를 쓰도록 허락해 주세요. 주소창 옆의 자물쇠 모양을 누르면 바꿀 수 있습니다.' : '카메라를 열지 못했습니다. 다른 앱이 쓰고 있으면 닫아 주세요.' }); }
  }
  const sleep = (ms: number, s: AbortSignal) => new Promise<void>((ok, no) => { const id = setTimeout(ok, ms); s.addEventListener('abort', () => { clearTimeout(id); no(new DOMException('', 'AbortError')); }, { once: true }); });
  async function shoot() {
    const { signal } = (run.current = new AbortController()); let stop: (() => Promise<Blob>) | null = null;
    try {
      for (let n = wait; n > 0; n--) { setStep({ at: 'count', n }); if (n <= 3) buzz(50); await sleep(1000, signal); }
      stop = film(cam.current!); buzz(200); const end = performance.now() + long * 1000, enough = new AbortController(); finish.current = () => enough.abort(); signal.addEventListener('abort', () => enough.abort());
      while (!enough.signal.aborted && performance.now() < end) { setStep({ at: 'film', left: Math.ceil((end - performance.now()) / 1000) }); await sleep(120, enough.signal).catch(() => undefined); }
      const data = await stop(); closeCamera(cam.current); cam.current = null; buzz(80, 60, 80); if (!signal.aborted) await read(data);
    } catch (e) { if ((e as Error).name === 'AbortError') { void stop?.(); return; } setStep({ at: 'fail', why: '찍지 못했습니다. 다시 해 주세요.' }); }
  }
  const finish = useRef<() => void>(() => undefined);
  async function read(data: Blob) {
    closeCamera(cam.current); cam.current = null; const { signal } = (run.current = new AbortController()); setStep({ at: 'work', load: 0 }); setPrefs({ cameraOk: true });
    try {
      const [{ track }] = await Promise.all([import('../capture/tracker'), import('../capture/retarget')]), t = await track(data, { signal, onProgress: (load) => setStep({ at: 'work', load }) }); const c = await turn(t); buzz(60);
      if (!c.clip.frames.length) return setStep({ at: 'fail', why: WHY[c.problem ?? 'hands'] }); setTrim(c.trim); setStep({ at: 'check', track: t });
    } catch (e) { if ((e as Error).name === 'AbortError') return; console.error(e); setStep({ at: 'fail', why: /영상/.test((e as Error).message) ? (e as Error).message : '동작을 읽지 못했습니다. 인터넷 연결을 확인하고 다시 해 주세요.' }); }
  }
  async function turn(t: Track, cut?: [number, number], mirror = left) { const { toClip } = await import('../capture/retarget'), rig = await player.ready, c = toClip(rig, t, { mirror, trim: cut }); if (c.clip.frames.length) { setGot(c); const keep = player.loop; player.one(`낱말:${want!.word}`, [c.clip]); player.loop = true; loop.current = keep; } return c; }
  const loop = useRef(prefs.loop); useEffect(() => () => { player.loop = loop.current; }, []);
  async function save() { if (!got || !want) return; try { await saveSigns([{ key: want.key, word: want.word, no: want.no, made: new Date().toISOString(), seconds: got.clip.duration, checked, clip: pack(got.clip) }]); say(`‘${want.word}’ 동작을 저장했습니다.`); go(want.back); } catch { say('저장하지 못했습니다. 기기의 남은 공간을 확인해 주세요.'); } }
  const cut = (i: 0 | 1, v: number) => { if (!trim || step.at !== 'check') return; const n: [number, number] = [...trim]; n[i] = i ? Math.max(v, n[0] + 0.2) : Math.min(v, n[1] - 0.2); setTrim(n); void turn(step.track, n); };
  if (!want) return null;

  return (
    <>
      <div className="body">
        {step.at === 'ready' && <>
          <h2>‘{want.word}’ 녹화하기</h2>
          <ol className="steps"><li>머리부터 허리까지 보이게 휴대폰을 세워 둡니다.</li><li>밝은 곳에서, 단색 벽 앞이 좋습니다.</li><li>손을 내리고 기다렸다가, 수어를 한 번 하고, 다시 손을 내립니다.</li></ol>
          {!canUseCamera() && <p className="tell">이 주소에서는 카메라를 바로 열 수 없습니다. 휴대폰으로 찍은 영상을 골라 주세요. https로 시작하는 주소에서는 여기서 바로 찍을 수 있습니다.</p>}
          {!prefs.cameraOk && <p className="tell">처음 한 번 손동작 인식기(28MB)를 받습니다. 영상은 이 기기 안에서만 읽고, 동작만 남긴 뒤 지웁니다.</p>}
        </>}
        {step.at === 'camera' && <><p>점선에 몸을 맞추면 수어를 할 때 손이 화면을 벗어나지 않습니다.</p><Choice title="시작하기 전에 기다리는 시간" options={[['3초', 3], ['5초', 5], ['10초', 10]]} value={wait} onChange={setWait} /><Choice title="녹화하는 시간" options={[['4초', 4], ['6초', 6], ['10초', 10]]} value={long} onChange={setLong} /></>}
        {step.at === 'count' && <p className="loud">손을 내리고 기다리세요.</p>}{step.at === 'film' && <p className="loud">지금 수어를 하세요. 끝나면 손을 내리세요.</p>}
        {step.at === 'work' && <><p>손과 몸의 움직임을 읽고 있습니다.</p><Progress value={step.load} label="동작 읽기" /></>}
        {step.at === 'check' && trim && <>
          <h2>‘{want.word}’ 동작이 맞나요?</h2>{got?.problem && <p className="tell">{WHY[got.problem]}</p>}{got && edge(got) && <p className="tell">{edge(got)}</p>}
          <fieldset className="choice"><legend>쓸 구간</legend>{(['시작', '끝'] as const).map((n, i) => <label key={n} style={{ border: 0, padding: 0, justifyContent: 'flex-start', display: 'flex' }}><span style={{ width: '2.5rem' }}>{n}</span><input style={{ position: 'static', opacity: 1 }} type="range" min={0} max={step.track.frames.length / step.track.fps} step={0.1} value={trim[i]} aria-valuetext={`${trim[i].toFixed(1)}초`} onChange={(e) => cut(i as 0 | 1, +e.target.value)} /><span style={{ width: '3.5rem', textAlign: 'right' }}>{trim[i].toFixed(1)}초</span></label>)}</fieldset>
          <Switch title="왼손잡이입니다" help="좌우를 바꾸어 담습니다." value={left} onChange={(v) => { setLeft(v); void turn(step.track, trim, v); }} />
          <Switch title="농인이 맞다고 확인했습니다" help="확인한 동작은 초안 표시 없이 보여 줍니다." value={checked} onChange={setChecked} />
        </>}
        {step.at === 'fail' && <p className="tell bad" role="alert">{step.why}</p>}
      </div>
      <div className="bar">
        {(step.at === 'ready' || step.at === 'fail') && <><PickFile icon="film" kind={canUseCamera() ? undefined : 'main'} accept="video/*" onPick={(f) => void read(f)}>영상 고르기</PickFile>{canUseCamera() && <Btn kind="main" className="wide" icon="camera" onClick={() => void open()}>{step.at === 'fail' ? '다시 찍기' : '카메라 열기'}</Btn>}</>}
        {step.at === 'camera' && <Btn kind="main" onClick={() => void shoot()}>{wait}초 뒤에 녹화 시작</Btn>}
        {step.at === 'count' && <Btn onClick={() => { run.current.abort(); setStep({ at: 'camera' }); }}>그만두기</Btn>}
        {step.at === 'film' && <Btn kind="main" icon="stop" onClick={() => finish.current()}>여기서 멈추기</Btn>}
        {step.at === 'work' && <Btn onClick={() => { run.current.abort(); setStep({ at: 'ready' }); }}>그만두기</Btn>}
        {step.at === 'check' && <><Btn icon="camera" onClick={() => { player.idle(); void open(); }}>다시 찍기</Btn><Btn kind="main" className="wide" icon="check" onClick={() => void save()}>저장하기</Btn></>}
      </div>
      {shooting && over && createPortal(<div className={`cam ${step.at}`}>
        <div className="frame" style={{ ['--aspect' as string]: aspect }}><video ref={show} muted playsInline aria-label="내 모습" onLoadedMetadata={(e) => setAspect(e.currentTarget.videoWidth / e.currentTarget.videoHeight || 1)} />{step.at !== 'film' && <Outline aspect={aspect} />}</div>
        {step.at === 'count' && <p className="big" role="timer" aria-live="assertive">{step.n}</p>}{step.at === 'film' && <p className="live" role="status">녹화 중 {step.left}</p>}</div>, over)}
    </>
  );
}

/** 서는 자리. 팔을 벌려도 화면을 벗어나지 않는 크기로 몸의 선을 그린다 (한 칸이 1cm) */
function Outline({ aspect }: { aspect: number }) {
  const h = Math.max(104, 108 / aspect), w = h * aspect, x = w / 2, low = Math.min(h, 102), side = (k: 1 | -1) => `M${x + 6 * k} 32C${x + 7 * k} 39 ${x + 22 * k} 37 ${x + 23 * k} 51L${x + 26 * k} ${low}`;
  return <svg className="guide" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">{(['#0b2350', '#fff'] as const).map((c, i) => <g key={c} stroke={c} strokeWidth={i ? 1 : 2} strokeDasharray={i ? '3.2 2.4' : undefined}><ellipse cx={x} cy={19} rx={8.5} ry={12} /><path d={side(-1) + side(1)} /></g>)}</svg>;
}
