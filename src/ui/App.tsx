import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SIGNING_VIEW } from '../engine/stage';
import { setPrefs, usePrefs } from '../store/prefs';
import type { Line } from '../text/types';
import { get, go, PROGRAM, set, useApp, usePlayer, type Route } from './state';
import { Btn, Hand, Icon, Progress, type IconName } from './bits';
import { player } from './player';
import { Watch } from './Watch';
import { Write } from './Write';

const Words = lazy(() => import('./Words').then((m) => ({ default: m.Words }))), Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings }))), Record = lazy(() => import('./Record').then((m) => ({ default: m.Record })));
const TITLES: { [R in Route]: string } = { write: '글을 수어로', watch: '수어 보기', words: '단어장', record: '동작 녹화', settings: '설정' };

/** 화면 하나를 받지 못하거나 탈이 나도 앱 전체가 사라지지 않게 한다 */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() { return this.state.broken ? <div className="body"><p className="tell bad" role="alert">화면을 열지 못했습니다. 인터넷이 이어져 있는지 보고 다시 열어 주세요. 쓰던 글은 그대로 있습니다.</p><Btn kind="main" onClick={() => location.reload()}>다시 열기</Btn></div> : this.props.children; }
}

export function App() {
  const { route, toast } = useApp(), prefs = usePrefs(), main = useRef<HTMLElement>(null), first = useRef(true);
  useLayoutEffect(() => { const r = document.documentElement; r.style.setProperty('--scale', String(prefs.size)); if (prefs.theme === 'auto') delete r.dataset.theme; else r.dataset.theme = prefs.theme; }, [prefs.size, prefs.theme]);
  useEffect(() => { player.speed = prefs.speed; player.loop = prefs.loop; player.look({ background: prefs.background }); }, [prefs.speed, prefs.loop, prefs.background]);
  useEffect(() => { document.title = `${TITLES[route]} | 수어로`; if (first.current) first.current = false; else { main.current?.focus(); main.current?.scrollTo(0, 0); } }, [route]);
  return (
    <div className="app" data-route={route} onPointerDownCapture={() => toast && set({ toast: null })}>
      <header className="top">
        {route === 'write' ? <a className="brand" href="#write" onClick={(e) => e.preventDefault()}><Hand />수어로</a> : <BackTo route={route} />}
        <Go to="words" icon="book">단어장</Go><Go to="settings" icon="tune">설정</Go>
      </header>
      <StageArea />
      <main className="panel" ref={main} tabIndex={-1}><h1 className="sr">{TITLES[route]}</h1>
        <Guard key={route}><Suspense fallback={<div className="body"><p>여는 중입니다.</p></div>}>{route === 'write' ? <Write /> : route === 'watch' ? <Watch /> : route === 'words' ? <Words /> : route === 'record' ? <Record /> : <Settings />}</Suspense></Guard>
      </main>
      <div role="status" aria-live="polite">{toast && <div className="toast">{toast}</div>}</div>
    </div>
  );
}

const Go = ({ to, icon, children }: { to: Route; icon: IconName; children: ReactNode }) => { const { route } = useApp(); return <button type="button" className="go" aria-current={route === to ? 'page' : undefined} onClick={() => go(to)}><Icon name={icon} /><span>{children}</span></button>; };
/** 어디로 돌아가는지 적어 준다 */
function BackTo({ route }: { route: Route }) {
  const { program, record } = useApp(), to: Route = route === 'record' ? (record?.back ?? 'write') : route !== 'watch' && program ? 'watch' : 'write';
  return <button type="button" className="brand" onClick={() => go(to)}><Icon name="back" />{to === 'write' ? '글 고치기' : to === 'watch' ? '수어 보기' : '단어장'}</button>;
}

/** 수어가 보이는 자리. 글은 구석의 작은 창에 */
function StageArea() {
  const ref = useRef<HTMLDivElement>(null), p = usePlayer(), prefs = usePrefs(), { route } = useApp();
  useLayoutEffect(() => { const el = ref.current!; el.prepend(player.canvas); const fit = () => player.resize(el.clientWidth, el.clientHeight); const watch = new ResizeObserver(fit); watch.observe(el); fit(); return () => watch.disconnect(); }, []);
  return (
    <section ref={ref} className={`stage ${prefs.left ? 'flip' : ''}`} aria-label="수어 화면" style={{ ['--stage-bg' as string]: prefs.background }}>
      {!p.ready && <div className="wait">{p.failed ? <><span role="alert">{p.failed}</span><Btn onClick={() => location.reload()}>다시 열기</Btn></> : <><span>아바타를 부르는 중입니다.</span><div style={{ width: '12rem' }}><Progress value={p.loading} label="아바타 불러오기" /></div></>}</div>}
      {p.ready && (route === 'watch' || ((route === 'words' || route === 'record') && player.showing.startsWith('낱말:'))) && <Views />}
      <TextWindow />
      <div id="over" />
    </section>
  );
}
const view = { zoom: false, turn: false };
/** 보는 방법: 왼쪽은 시간(느리게, 되풀이), 오른쪽은 자리(가까이, 옆모습) */
function Views() {
  const { route } = useApp(), prefs = usePrefs(), [, again] = useState(0); useEffect(() => () => { view.zoom = view.turn = false; player.look(view); }, [route]);
  const flip = (k: 'zoom' | 'turn') => () => { view[k] = !view[k]; player.look(view); again((n) => n + 1); };
  const T = ({ on, icon, act, children }: { on: boolean; icon: IconName; act: () => void; children: string }) => <button type="button" aria-pressed={on} onClick={act}><Icon name={icon} />{children}</button>;
  return (
    <>
      <div className="views left">{T({ on: prefs.speed < 1, icon: 'slow', act: () => setPrefs({ speed: prefs.speed < 1 ? 1 : 0.6 }), children: '느리게' })}{T({ on: prefs.loop, icon: 'loop', act: () => setPrefs({ loop: !prefs.loop }), children: '되풀이' })}</div>
      <div className="views">{T({ on: view.zoom, icon: 'zoom', act: flip('zoom'), children: '가까이' })}{T({ on: view.turn, icon: 'turn', act: flip('turn'), children: '옆모습' })}</div>
    </>
  );
}

/** 글 창이 몸을 덮는 높이. 글이 짧아 구석에만 있으면 덮지 않는 것으로 본다 */
function cover(el: HTMLElement) { const { clientWidth: w, clientHeight: h } = el.offsetParent!, perMeter = Math.min(h / SIGNING_VIEW.height, w / SIGNING_VIEW.width); return el.offsetLeft > w / 2 + 0.32 * perMeter ? 0 : h - el.offsetTop; }
/**
 * 지금 보여 주는 줄. 지금 하는 낱말에 해당하는 곳을 노랗게.
 * 두 줄까지만 띄우고 넘치면 두 줄씩 넘긴다. 창의 높이만큼 아바타를 올려서 글이 손을 가리지 않게 한다.
 */
function TextWindow() {
  const p = usePlayer(), { captions } = usePrefs(), { lines, program, route } = useApp(), room = useRef<HTMLParagraphElement>(null), box = useRef<HTMLSpanElement>(null);
  const showing = player.showing, word = showing === '인사' ? '안녕하세요' : showing.startsWith('낱말:') ? showing.slice(3) : '', texts = !captions || !p.ready || route === 'record' ? [] : word ? [word] : showing === PROGRAM && lines ? lines.map((l) => l.text) : [], s = showing === PROGRAM ? program?.spans[p.span] : undefined, all = texts.join('\n');
  // 가장 높은 줄에 맞추어 자리를 한 번만 정한다. 줄이 바뀔 때마다 아바타가 움직이지 않는다
  useLayoutEffect(() => { const el = room.current; if (!el) return player.look({ pad: 0 }); const fit = () => player.look({ pad: cover(el) }), watch = new ResizeObserver(fit); watch.observe(el); watch.observe(el.offsetParent!); fit(); return () => watch.disconnect(); }, [all]);
  useLayoutEffect(() => { const el = box.current, m = el?.querySelector('mark'); if (el && m) el.scrollTop = Math.floor((m.offsetTop + 2) / el.clientHeight) * el.clientHeight; }, [p.span, all]);
  if (!texts.length) return null;
  return (
    <>
      <p ref={room} className="window room" aria-hidden="true">{texts.map((t, i) => <span key={i}>{t}</span>)}</p>
      {word ? <p className="window"><span>{word}</span></p> : s && <p className="window" key={s.line}><span ref={box}>{marked(lines![s.line], s.gloss)}</span></p>}
    </>
  );
}
export function marked(line: Line, gloss: number): ReactNode { const at = line.glosses[gloss]?.at; if (!at) return line.text; return <>{line.text.slice(0, at[0])}<mark>{line.text.slice(at[0], at[1])}</mark>{line.text.slice(at[1])}</>; }

// 키보드: 스페이스 = 재생·멈춤, 좌우 화살표 = 앞뒤 낱말
window.addEventListener('keydown', (e) => {
  if (get().route !== 'watch' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return; const el = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  if (e.key === ' ' && el.tagName !== 'BUTTON' && el.tagName !== 'SUMMARY') { e.preventDefault(); player.toggle(); } else if (e.key === 'ArrowRight') { e.preventDefault(); player.step(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); player.step(-1); }
});
