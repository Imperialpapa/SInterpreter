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

/** 몸에 부딪히는지 살펴볼 손의 자리와 그 둘레의 두께(m) */
const GUARD: readonly (readonly [HandPoint, number])[] = [['wrist', 0.02], ['heel', 0], ['palm', 0], ['back', 0], ['radial', 0], ['ulnar', 0], ['knuckles', 0], ['fist', 0], ['1tip', 0.003], ['2tip', 0.003], ['3tip', 0.003], ['4tip', 0.003], ['5tip', 0.003]];
/** 손에서 몸속으로 가장 깊이 들어간 자리와 나가는 길. 8mm까지는 살이 눌린 것으로 본다 */
function deepest(rig: Rig, side: Side, { pos, quat, shape }: HandTarget) {
  let most = 0.008, found: { at: Vector3; out: Vector3 } | null = null;
  for (const [part, thick] of GUARD) { const at = rig.handPoint(side, shape, part).applyQuaternion(quat).add(pos), out = rig.wayOut(at, thick), d = out?.length() ?? 0; if (out && d > most) { most = d; found = { at, out }; } }
  return found;
}
/** 손이 옷이나 얼굴 속으로 들어가면, 닿는 곳(touch)은 그대로 두고 손목을 든다. 그래도 모자라면 손을 밖으로 뺀다 */
function keepOut(rig: Rig, side: Side, t: HandTarget, touch: Vector3) {
  for (let n = 0, turned = 0; n < 6; n++) {
    const hit = deepest(rig, side, t); if (!hit) return; const arm = hit.at.sub(touch), far = arm.length(), deep = hit.out.length(), axis = new Vector3().crossVectors(arm, hit.out), angle = Math.min(0.5 - turned, Math.asin(Math.min(1, deep / (far || 1))));
    if (far > 0.05 && angle > 0.03 && axis.length() > far * deep * 0.5) { const q = new Quaternion().setFromAxisAngle(axis.normalize(), angle); t.quat.premultiply(q); t.pos.sub(touch).applyQuaternion(q).add(touch); turned += angle; } else t.pos.add(hit.out);
  }
}

const STOPS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8], /** 길이 휘는 한계(m) */ FAR = 0.26;
/** 다음 자세로 가는 길에 손이 몸을 뚫으면, 길을 더 휘게 해 몸을 돌아가게 한다 */
function goAround(rig: Rig, a: Frame, b: Frame) {
  let sides = (['R', 'L'] as const).filter((s) => a[s] && b[s] && a[s] !== b[s]);
  for (let n = 0; sides.length && n < 5; n++) {
    const need = new Map<Side, Vector3>();
    for (const raw of STOPS) {
      const [u, us] = pace(raw, a, b), k = smooth(raw); rig.setTorso(mix3(a.head, b.head, k), mix3(a.body, b.body, k));
      for (const s of sides) { const hit = deepest(rig, s, between(a[s]!, b[s]!, b[ARC[s]], u, us, probe)); if (!hit) continue; const push = hit.out.multiplyScalar(1 / (4 * u * (1 - u))); if (push.length() > (need.get(s)?.length() ?? 0)) need.set(s, push); }
    }
    for (const [s, push] of need) b[ARC[s]] = push.add(b[ARC[s]] ?? new Vector3()).clampLength(0, FAR); sides = sides.filter((s) => need.has(s));
  }
}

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
      const touch = pos.add(toWorld(h.off ?? ZERO, 0.01)).clone(); pos.sub(rig.handPoint(s, shape, h.p ?? 'palm').applyQuaternion(quat));
      const target: HandTarget = { pos, quat, shape, swivel: 0 }; if (at[1] !== '.') keepOut(rig, s, target, touch);
      target.swivel = h.sw ?? rig.comfortableSwivel(s, target); out[s] = target;
    };
    const rOnL = cur.R?.at?.startsWith('L.'); for (const s of (rOnL ? ['L', 'R'] : ['R', 'L']) as Side[]) solve(s);
    // 다른 손에 기댄 손이 몸속으로 들어가면, 두 손의 사이가 변하지 않게 함께 민다
    const lean = (['R', 'L'] as const).find((s) => cur[s]?.at?.[1] === '.');
    if (lean && out.R && out.L) for (let n = 0; n < 3; n++) { const hit = deepest(rig, lean, out[lean]!); if (!hit) break; for (const s of ['R', 'L'] as const) { out[s]!.pos.add(hit.out); if (cur[s]!.sw === undefined) out[s]!.swivel = rig.comfortableSwivel(s, out[s]!); } }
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

const rests = new WeakMap<Rig, Record<Side, HandTarget>>();
/** 손을 편히 내린 자세 */
export function restTarget(rig: Rig, side: Side): HandTarget {
  const hang = (s: Side): HandTarget => {
    const k = s === 'R' ? 1 : -1, t = { pos: toWorld([k * 0.188, 0.952, 0.07]), quat: handQuat(toWorld([k * 0.05, -1, 0.22]), toWorld([-k, -0.05, -0.1])), shape: rig.shapes.rest, swivel: 15 };
    for (let n = 0; n < 12 && deepest(rig, s, t); n++) t.pos.x -= k * 0.005; return t; // 엉덩이가 넓은 아바타는 손을 그만큼 옆에 둔다
  };
  let both = rests.get(rig); if (!both) { rig.setTorso(ZERO, ZERO); rests.set(rig, (both = { R: hang('R'), L: hang('L') })); } return both[side];
}

const reach = (a: HandTarget | null, b: HandTarget | null) => (a && b ? a.pos.distanceTo(b.pos) + a.quat.angleTo(b.quat) * 0.05 : 0);

export function sequence(rig: Rig, items: Item[], opts: { lead?: number; tail?: number } = {}): Timeline {
  const rest = { R: restTarget(rig, 'R'), L: restTarget(rig, 'L') }; const frames: Frame[] = [], spans: Timeline['spans'] = [], dense: boolean[] = [];
  const calm = { face: FACES.calm, head: ZERO, body: ZERO };
  const push = (f: Frame, linear = false) => { if (frames.length && !linear) goAround(rig, frames[frames.length - 1], f); frames.push(f); dense.push(linear); };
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
const buf = { R: mk(), L: mk() }, probe = mk(), ARC = { R: 'arcR', L: 'arcL' } as const;
const mix3 = (a: SignVec, b: SignVec, u: number): SignVec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

export function locate(frames: Frame[], t: number) {
  let lo = 0, hi = frames.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (frames[m].t <= t) lo = m; else hi = m; } return lo;
}

/** 지나가는 자세에서는 멈추지 않도록 양 끝의 속도를 남긴다 */
function ease(u: number, a: Frame, b: Frame) { if (a.pass && b.pass) return u; if (a.pass) return Math.sin((u * Math.PI) / 2); if (b.pass) return 1 - Math.cos((u * Math.PI) / 2); return minJerk(u); }

/** 시간이 raw(0~1)만큼 흘렀을 때 손이 간 거리와, 손 모양·방향이 바뀐 정도. 손 모양은 도착 전에 먼저 완성된다 */
function pace(raw: number, a: Frame, b: Frame, linear = false): [go: number, turn: number] { if (linear) return [raw, raw]; const u = ease(raw, a, b); return [u, a.pass || b.pass ? u : minJerk(Math.min(1, raw / 0.82))]; }
/** 두 자세 사이의 손 */
function between(p: HandTarget, q: HandTarget, arc: Vector3 | undefined, u: number, us: number, o: HandTarget) {
  o.pos.lerpVectors(p.pos, q.pos, u); if (arc) o.pos.addScaledVector(arc, 4 * u * (1 - u));
  o.quat.slerpQuaternions(p.quat, q.quat, us); mixShape(p.shape, q.shape, us, o.shape); o.swivel = lerp(p.swivel, q.swivel, u); return o;
}

export interface LiveExtras { /** 숨쉬기, 눈 깜박임 */ alive?: boolean }

export function applyAt(rig: Rig, tl: Timeline, time: number, extras: LiveExtras = {}) {
  const t = clamp(time, 0, tl.duration), i = locate(tl.frames, t), a = tl.frames[i], b = tl.frames[Math.min(i + 1, tl.frames.length - 1)];
  const span = b.t - a.t, raw = span > 1e-6 ? clamp((t - a.t) / span, 0, 1) : 1, [u, us] = pace(raw, a, b, tl.dense[i + 1]);
  const breath = extras.alive ? Math.sin(time * 1.7) * 0.35 : 0;
  const head = mix3(a.head, b.head, smooth(raw)), body = mix3(a.body, b.body, smooth(raw));
  rig.setTorso(head, [body[0], body[1] + breath, body[2]]);
  for (const s of ['R', 'L'] as const) { const p = a[s], q = b[s]; if (p && q) rig.applyArm(s, between(p, q, b[ARC[s]], u, us, buf[s])); }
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
