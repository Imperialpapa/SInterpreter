import { applyAt, compile, sequence, type Clip, type Timeline } from '../engine/clip';
import { Rig } from '../engine/rig';
import { ABOVE_TEXT, loadAvatar, SIGNING_VIEW, Stage, type AvatarName } from '../engine/stage';
import { spanAt, type Span } from '../signs/compose';
import { motionsOf } from '../signs/library';
import { getPrefs } from '../store/prefs';

export interface Playing { ready: boolean; failed: string | null; loading: number; playing: boolean; t: number; duration: number; /** 지금 보여 주는 낱말 */ span: number }
/** 무엇을 보여 주고 있나. 글 한 편, 낱말 하나, 첫 인사 */
export interface Show { id: string; timeline: Timeline; spans: readonly Span[] }

/** 아바타 무대와 재생. 화면이 바뀌어도 하나만 두고 계속 쓴다 */
class Player {
  readonly canvas = document.createElement('canvas');
  private stage: Stage | null = null; rig: Rig | null = null; /** 지금 서 있는 아바타 */ who: AvatarName = 'woman';
  private show: Show | null = null; private clock = 0; private raf = 0; private stopAt = Infinity; private told = 0;
  private heard = new Set<() => void>(); private state: Playing = { ready: false, failed: null, loading: 0, playing: false, t: 0, duration: 0, span: -1 };
  speed = 1; loop = false;
  /** 지금 아바타의 뼈대. 아바타를 바꾸면 새 약속으로 바뀐다 */ ready: Promise<Rig>;

  constructor() {
    this.canvas.className = 'avatar';
    this.ready = this.open(); this.ready.catch((e) => this.tell({ failed: /WebGL|context/i.test(String(e)) ? '이 브라우저에서는 3차원 그림을 그릴 수 없습니다. 크롬이나 사파리 최신 버전에서 열어 주세요.' : '아바타를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.' }));
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.pause(); }); this.canvas.addEventListener('webglcontextrestored', () => this.draw());
  }
  private async open() {
    const stage = new Stage(this.canvas, { shadows: true }), who = getPrefs().avatar, told = (r: number) => this.tell({ loading: r });
    // 고른 아바타를 받지 못하면 늘 모아 두는 기본 아바타로 연다
    const rig = await this.enter(stage, who, told).catch((e) => { if (who === 'woman') throw e; return this.enter(stage, 'woman', told); }); this.idle(); this.tell({ ready: true, loading: 1 }); return rig;
  }
  private async enter(stage: Stage, who: AvatarName, told?: (r: number) => void) { const avatar = await loadAvatar(who, told); stage.add(avatar); this.stage = stage; this.who = who; return (this.rig = new Rig(avatar)); }
  /** 다른 아바타로 바꾼다. 받지 못하면 있던 아바타를 그대로 둔다. 동작은 부른 쪽에서 새 뼈대로 다시 이어야 한다 */
  async change(who: AvatarName) { const before = this.ready, next = (this.ready = before.then(() => this.enter(this.stage!, who))); try { await next; } catch (e) { if (this.ready === next) this.ready = before; throw e; } this.draw(); }

  subscribe = (f: () => void) => { this.heard.add(f); return () => void this.heard.delete(f); };
  get = () => this.state;
  private tell(p: Partial<Playing>) { this.state = { ...this.state, ...p }; for (const f of this.heard) f(); }

  // ── 무대 ─────────────────────────────────────────────────────
  private size = [0, 0, 1];
  resize(w: number, h: number) { if (!w || !h) return; this.size = [w, h, Math.min(devicePixelRatio || 1, 2)]; this.draw(); }
  look(p: Partial<typeof this.want>) {
    this.want = { ...this.want, ...p }; this.draw();
  }
  private want = { background: '#d9eaf0', zoom: false, turn: false, /** 글 창이 덮는 높이 */ pad: 0 }; private drawn = '';
  private draw() {
    const { stage, rig, size, want } = this; if (!stage || !rig || !size[0]) return; const key = JSON.stringify([size, want]);
    if (key !== this.drawn) { this.drawn = key; stage.resize(size[0], size[1], size[2]); stage.setBackground(want.background); stage.setView({ ...SIGNING_VIEW, ...(want.zoom ? { y: 1.48, height: 0.65, width: 0.6 } : want.pad ? ABOVE_TEXT : {}), turn: want.turn ? 38 : 0, pad: want.pad }); }
    if (this.show) applyAt(rig, this.show.timeline, this.state.t, { alive: true }); stage.render();
  }
  /** 손을 내리고 서 있는 모습 */
  idle() { if (!this.rig) return; cancelAnimationFrame(this.raf); this.show = { id: '', timeline: sequence(this.rig, []), spans: [] }; this.tell({ playing: false, t: 0, duration: 0, span: -1 }); this.draw(); }

  // ── 재생 ─────────────────────────────────────────────────────
  get showing() { return this.show?.id ?? ''; }
  set(show: Show, { play = true, at = 0 } = {}) { this.show = show; this.stopAt = Infinity; this.tell({ t: at, duration: show.timeline.duration, span: spanAt(show.spans, at) }); if (play) this.play(); else this.pause(); this.draw(); }
  /** 동작 하나만 보여 준다 */
  one(id: string, clips: readonly Clip[], play = true) { if (!this.rig) return; const timeline = sequence(this.rig, clips.map((clip) => ({ clip }))), s = timeline.spans; this.set({ id, timeline, spans: s.length ? [{ line: 0, gloss: 0, start: s[0].start, end: s[s.length - 1].end }] : [] }, { play }); }
  /** 사전 번호로 동작 하나를 보여 준다 */
  greet() { const m = motionsOf(3331); if (this.rig && m) this.one('인사', m.map((x) => compile(this.rig!, x))); }

  play = () => {
    if (!this.show?.timeline.duration) return; if (this.state.t >= this.state.duration - 0.02) this.tell({ t: 0 });
    this.stopAt = Infinity; this.start();
  };
  private start() { cancelAnimationFrame(this.raf); this.clock = performance.now(); this.tell({ playing: true }); this.raf = requestAnimationFrame(this.tick); }
  pause = () => { cancelAnimationFrame(this.raf); if (this.state.playing) this.tell({ playing: false }); };
  toggle = () => (this.state.playing ? this.pause() : this.play());
  seek(t: number) { const { duration } = this.state; this.stopAt = Infinity; const at = Math.min(duration, Math.max(0, t)); this.tell({ t: at, span: spanAt(this.show?.spans ?? [], at) }); this.draw(); }
  /** 낱말 하나만 보고 멈춘다 */
  word(i: number) {
    const s = this.show?.spans[i]; if (!s) return; const before = this.show!.spans[i - 1]; this.tell({ t: Math.max(before ? before.end : 0, s.start - 0.35), span: i }); this.stopAt = s.end + 0.12; this.draw(); this.start();
  }
  step(d: 1 | -1) { const n = this.show?.spans.length ?? 0; if (n) this.word(Math.min(n - 1, Math.max(0, this.state.span + d))); }

  private tick = (now: number) => {
    const { state, show } = this; if (!state.playing || !show) return; const dt = Math.min(0.1, (now - this.clock) / 1000); this.clock = now; let t = state.t + dt * this.speed, playing = true;
    if (t >= this.stopAt) { t = this.stopAt; playing = false; } else if (t >= state.duration) { if (this.loop) t = 0; else { t = state.duration; playing = false; } }
    const span = Number.isFinite(this.stopAt) ? state.span : spanAt(show.spans, t); this.state = { ...state, t, playing, span }; this.draw();
    if (span !== state.span || !playing || now - this.told > 120) { this.told = now; this.tell({}); } // 화면 글자는 1초에 8번이면 넉넉하다
    if (playing) this.raf = requestAnimationFrame(this.tick);
  };
}
export const player = new Player();
