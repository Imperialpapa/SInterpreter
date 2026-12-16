import { Quaternion, Vector3 } from 'three';
import { mixShape, type HandShape, type ShapeName } from './handshape';
import { clamp, handQuat, lerp, minJerk, smooth, toWorld, type SignVec } from './math';
import { FACES, type FaceName, type FaceWeights } from './face';
import type { Anchor, HandPoint, HandTarget, Rig, Side } from './rig';

// ── 수어를 적는 방법 ─────────────────────────────────────────────
// 사전 설명의 네 가지(손 모양, 손끝·손바닥 방향, 위치, 움직임)를 그대로 적는다.
// 방향은 [오른쪽, 위, 밖]이고, 거리는 cm이다. 생략한 항목은 바로 앞 자세를 이어받는다.

const DIRS = { up: [0, 1, 0], down: [0, -1, 0], out: [0, 0, 1], in: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0] } as const satisfies Record<string, SignVec>;
export type Dir = SignVec | keyof typeof DIRS;
const dir = (d: Dir) => (typeof d === 'string' ? DIRS[d] : d);

export interface Hand {
  /** 손 모양 */ s?: ShapeName | HandShape;
  /** 손끝이 향하는 쪽 */ f?: Dir;
  /** 손바닥이 향하는 쪽 */ n?: Dir;
  /** 닿거나 가까이 가는 곳. 'R.palm'처럼 쓰면 다른 손 위의 점 */ at?: Anchor | `${Side}.${HandPoint | 'elbow'}`;
  /** 그곳에서 떨어진 거리 cm [오른쪽, 위, 밖] */ off?: SignVec;
  /** 손에서 닿는 부분 */ p?: HandPoint;
  /** 팔꿈치 각도를 직접 정할 때 */ sw?: number;
}
export interface Key {
  /** 앞 자세에서 여기까지 걸리는 시간(초) */ d?: number;
  /** 이 자세로 머무는 시간(초) */ hold?: number;
  R?: Hand; L?: Hand;
  /** 움직이는 길을 휘게 하는 정도 cm */ arc?: { R?: SignVec; L?: SignVec };
  face?: FaceName; head?: SignVec; body?: SignVec;
  /** 멈추지 않고 지나가는 자세 */ pass?: boolean;
}
export interface SignMotion { keys: Key[]; /** 한 손 수어인데 왼손이 받쳐 주는 경우 등 */ note?: string }

// ── 계산된 자세 ──────────────────────────────────────────────────
export interface Frame {
  t: number; R: HandTarget | null; L: HandTarget | null;
  arcR?: Vector3; arcL?: Vector3; face: FaceWeights; head: SignVec; body: SignVec; pass?: boolean;
}
export interface Clip { frames: Frame[]; duration: number; /** 녹화한 동작은 촘촘한 자세라 곡선을 쓰지 않는다 */ dense?: boolean }

const ZERO: SignVec = [0, 0, 0];

export function compile(rig: Rig, motion: SignMotion): Clip {
  const cur: Record<Side, Hand | null> = { R: null, L: null };
  let face: FaceName = 'calm', head: SignVec = ZERO, body: SignVec = ZERO, t = 0; const frames: Frame[] = [];
  motion.keys.forEach((k, i) => {
    if (i) t += k.d ?? 0.3;
    for (const s of ['R', 'L'] as const) if (k[s]) cur[s] = { ...cur[s], ...k[s] };
    face = k.face ?? face; head = k.head ?? head; body = k.body ?? body;
    rig.setTorso(head, body);
    const out: Record<Side, HandTarget | null> = { R: null, L: null };
    const solve = (s: Side) => {
      const h = cur[s]; if (!h) return;
      const shape = typeof h.s === 'string' ? rig.shapes[h.s] : (h.s ?? rig.shapes.flat);
      const quat = handQuat(toWorld(dir(h.f ?? 'up')), toWorld(dir(h.n ?? 'out')));
      const pos = new Vector3(); const at = h.at ?? 'space';
      if (at[1] === '.') {
        const o = at[0] as Side, ot = out[o]; if (!ot) throw new Error(`${at}: 기준이 되는 손이 먼저 있어야 합니다`);
        if (at.endsWith('elbow')) rig.elbow(o, rig.shoulderPosition(o), ot.pos, ot.swivel, pos, new Vector3());
        else pos.copy(rig.handPoint(o, ot.shape, at.slice(2) as HandPoint)).applyQuaternion(ot.quat).add(ot.pos);
      } else rig.anchor(at as Anchor, pos);
      pos.add(toWorld(h.off ?? ZERO, 0.01)).sub(rig.handPoint(s, shape, h.p ?? 'palm').applyQuaternion(quat));
      const target: HandTarget = { pos, quat, shape, swivel: 0 };
      target.swivel = h.sw ?? rig.comfortableSwivel(s, target); out[s] = target;
    };
    const rOnL = cur.R?.at?.startsWith('L.'); for (const s of (rOnL ? ['L', 'R'] : ['R', 'L']) as Side[]) solve(s);
    const f: Frame = { t, ...out, face: FACES[face], head, body, pass: k.pass };
    if (k.arc?.R) f.arcR = toWorld(k.arc.R, 0.01); if (k.arc?.L) f.arcL = toWorld(k.arc.L, 0.01);
    frames.push(f);
    const hold = k.hold ?? (i === motion.keys.length - 1 ? 0.16 : 0);
    if (hold) { t += hold; frames.push({ ...f, t, arcR: undefined, arcL: undefined, pass: false }); }
  });
  return { frames, duration: t };
}

// ── 이어 붙이기 ──────────────────────────────────────────────────
export interface Item { clip: Clip; /** 이 동작 뒤에 쉬는 시간(초) */ pause?: number; /** 지문자처럼 빠르게 이어지는 동작 */ quick?: boolean }
export interface Timeline { frames: Frame[]; duration: number; spans: { start: number; end: number }[]; dense: boolean[] }

/** 손을 편히 내린 자세 */
export function restTarget(rig: Rig, side: Side): HandTarget {
  const k = side === 'R' ? 1 : -1; const quat = handQuat(toWorld([k * 0.05, -1, 0.22]), toWorld([-k, -0.05, -0.1]));
  const pos = toWorld([k * 0.215, 0.965, 0.075]); return { pos, quat, shape: rig.shapes.rest, swivel: 38 };
}

const reach = (a: HandTarget | null, b: HandTarget | null) => (a && b ? a.pos.distanceTo(b.pos) + a.quat.angleTo(b.quat) * 0.05 : 0);

export function sequence(rig: Rig, items: Item[], opts: { lead?: number; tail?: number } = {}): Timeline {
  const rest = { R: restTarget(rig, 'R'), L: restTarget(rig, 'L') }; const frames: Frame[] = [], spans: Timeline['spans'] = [], dense: boolean[] = [];
  const calm = { face: FACES.calm, head: ZERO, body: ZERO };
  const push = (f: Frame, linear = false) => { frames.push(f); dense.push(linear); };
  push({ t: 0, R: rest.R, L: rest.L, ...calm }); let t = opts.lead ?? 0.25; push({ t, R: rest.R, L: rest.L, ...calm });

  items.forEach((item, i) => {
    const { clip } = item, first = clip.frames[0]; if (!first) { spans.push({ start: t, end: t }); return; }
    const prev = frames[frames.length - 1], next = items[i + 1]?.clip.frames[0];
    // 쓰지 않는 손은 내린다. 바로 다음 동작에서 다시 쓰면 그 자리에 둔다.
    const idle = (s: Side): HandTarget | null => (clip.frames.some((f) => f[s]) ? null : next?.[s] && prev[s] !== rest[s] && !item.pause ? prev[s] : rest[s]);
    const idleR = idle('R'), idleL = idle('L');
    const fill = (f: Frame): Frame => ({ ...f, R: f.R ?? idleR ?? rest.R, L: f.L ?? idleL ?? rest.L });
    const a = fill(first), dist = Math.max(reach(prev.R, a.R), reach(prev.L, a.L));
    const move = clamp((item.quick ? 0.13 : 0.2) + dist / 1.35, item.quick ? 0.17 : 0.26, 0.72);
    // 얼굴 앞에서 몸 앞으로 옮길 때는 몸을 뚫지 않게 앞으로 둥글게
    const bow = (p: HandTarget | null, q: HandTarget | null) => { if (!p || !q) return undefined; const d = p.pos.distanceTo(q.pos); return d > 0.12 ? new Vector3(0, 0, Math.min(0.07, d * 0.18)) : undefined; };
    const start = t + move; push({ ...a, t: start, arcR: bow(prev.R, a.R), arcL: bow(prev.L, a.L) });
    for (const f of clip.frames.slice(1)) push({ ...fill(f), t: start + f.t }, clip.dense);
    const end = start + clip.duration; spans.push({ start, end }); t = end;
    if (item.pause) { t += item.pause; push({ ...frames[frames.length - 1], t, arcR: undefined, arcL: undefined, pass: false }); }
  });
  const last = frames[frames.length - 1]; t += clamp(0.25 + Math.max(reach(last.R, rest.R), reach(last.L, rest.L)) / 1.2, 0.4, 0.8);
  push({ t, R: rest.R, L: rest.L, ...calm }); t += opts.tail ?? 0.35; push({ t, R: rest.R, L: rest.L, ...calm });
  return { frames, duration: t, spans, dense };
}

// ── 시간 t의 자세 ────────────────────────────────────────────────
const mk = (): HandTarget => ({ pos: new Vector3(), quat: new Quaternion(), shape: new Float32Array(25), swivel: 0 });
const buf = { R: mk(), L: mk() };
const mix3 = (a: SignVec, b: SignVec, u: number): SignVec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

export function locate(frames: Frame[], t: number) {
  let lo = 0, hi = frames.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (frames[m].t <= t) lo = m; else hi = m; } return lo;
}

/** 지나가는 자세에서는 멈추지 않도록 양 끝의 속도를 남긴다 */
function ease(u: number, a: Frame, b: Frame) { if (a.pass && b.pass) return u; if (a.pass) return Math.sin((u * Math.PI) / 2); if (b.pass) return 1 - Math.cos((u * Math.PI) / 2); return minJerk(u); }

export interface LiveExtras { /** 숨쉬기, 눈 깜박임 */ alive?: boolean }

export function applyAt(rig: Rig, tl: Timeline, time: number, extras: LiveExtras = {}) {
  const t = clamp(time, 0, tl.duration), i = locate(tl.frames, t), a = tl.frames[i], b = tl.frames[Math.min(i + 1, tl.frames.length - 1)];
  const span = b.t - a.t, raw = span > 1e-6 ? clamp((t - a.t) / span, 0, 1) : 1, linear = tl.dense[i + 1];
  const u = linear ? raw : ease(raw, a, b), us = linear ? raw : a.pass || b.pass ? u : minJerk(Math.min(1, raw / 0.82)); // 손 모양은 도착 전에 먼저 완성된다
  const breath = extras.alive ? Math.sin(time * 1.7) * 0.35 : 0;
  const head = mix3(a.head, b.head, smooth(raw)), body = mix3(a.body, b.body, smooth(raw));
  rig.setTorso(head, [body[0], body[1] + breath, body[2]]);
  for (const s of ['R', 'L'] as const) {
    const p = a[s], q = b[s]; if (!p || !q) continue; const o = buf[s], arc = s === 'R' ? b.arcR : b.arcL;
    o.pos.lerpVectors(p.pos, q.pos, u); if (arc) o.pos.addScaledVector(arc, 4 * u * (1 - u));
    o.quat.slerpQuaternions(p.quat, q.quat, us); mixShape(p.shape, q.shape, us, o.shape); o.swivel = lerp(p.swivel, q.swivel, u);
    rig.applyArm(s, o);
  }
  const w: Record<string, number> = {}; const fu = smooth(raw);
  for (const k in a.face) w[k] = (a.face[k] ?? 0) * (1 - fu); for (const k in b.face) w[k] = (w[k] ?? 0) + (b.face[k] ?? 0) * fu;
  if (extras.alive) { const c = blink(time); w.eyeBlinkLeft = Math.max(w.eyeBlinkLeft ?? 0, c); w.eyeBlinkRight = Math.max(w.eyeBlinkRight ?? 0, c); }
  rig.setFace(w);
}

/** 3~5초마다 한 번씩 자연스럽게 깜박인다 (같은 시각이면 항상 같은 값 = 영상으로 저장해도 똑같다) */
function blink(t: number) {
  const n = Math.floor(t / 3.7), at = n * 3.7 + 1.2 + (Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1) * 2, d = t - at;
  return d > 0 && d < 0.2 ? Math.sin((d / 0.2) * Math.PI) : 0;
}
