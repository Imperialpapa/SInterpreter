import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { restTarget, type Clip, type Frame } from '../engine/clip';
import { limitShape, SHAPE_SIZE, type HandShape } from '../engine/handshape';
import { clamp, DEG, handQuat, lerp, smooth, type SignVec } from '../engine/math';
import type { HandPoint, HandTarget, Rig, Side } from '../engine/rig';
import type { RawFrame, Track } from './tracker';

// 사람의 동작을 아바타에게 옮긴다.
// 몸집이 달라도 뜻이 변하지 않아야 하므로, 얼굴 가까이에서는 얼굴을, 몸 앞에서는 어깨를 기준으로 자리를 맞추고
// 손끝이 닿는 곳(입, 턱, 관자놀이 …)이 어긋나지 않게 손목 자리를 거꾸로 구한다.

export interface Options {
  /** 왼손잡이가 한 동작: 좌우를 바꿔 담는다 */ mirror?: boolean;
  /** 쓸 구간(초). 없으면 손이 올라와 있는 동안을 찾는다 */ trim?: [number, number];
  /** 카메라의 세로·가로 가운데 긴 쪽 화각(도) */ fov?: number;
}
export interface Captured {
  clip: Clip; trim: [number, number]; length: number;
  /** 손을 들고 있는 동안 손이 또렷이 보인 비율 */ seen: Record<Side, number | null>;
  /** 사람에게 알릴 것 */ problem?: 'nobody' | 'hands' | 'far' | 'cut';
  /** 영상이 시작될 때 이미, 또는 끝날 때까지 손을 들고 있었는가. 동작의 앞이나 뒤가 잘렸을 수 있다 */ early?: boolean; late?: boolean;
}

const SIDES = ['R', 'L'] as const, TIPS: readonly (readonly [HandPoint, number])[] = [['1tip', 8], ['2tip', 12], ['3tip', 16], ['4tip', 20], ['5tip', 4]];
/** 몸의 점 번호 */ const P = { R: { shoulder: 12, elbow: 14, wrist: 16 }, L: { shoulder: 11, elbow: 13, wrist: 15 } } as const;
/** 같은 인식기가 아바타를 보았을 때의 자리(m). 사람도 이 자리에 맞춘다. 양쪽을 같은 자로 재면 인식기의 버릇이 서로 지워진다 */
const SEEN = { shoulderY: 1.4245, shoulderWidth: 0.327, eyeY: 1.655, mouthY: 1.588, /** 손목 점이 아바타의 손목 뼈보다 손끝 쪽에 있는 거리 */ wrist: 0.016 };
const at = (a: Float32Array, i: number, out = new Vector3()) => out.set(a[i * 3], -a[i * 3 + 1], -a[i * 3 + 2]);
const median = (v: number[]) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };

// 인식기는 손바닥이나 손등을 마주 볼 때 손가락을 덜 굽은 것으로 본다. 굽힘을 아는 아바타 손 40가지를 같은 인식기로 재어 만든 표로 되돌린다.
// [잰 굽힘의 합, 실제 굽힘의 합] (세 마디를 더한 각도)
type Curve = readonly (readonly [number, number])[];
const EDGE: Curve = [[0, 0], [20, 8], [69, 80], [133, 144], [200, 240], [240, 248]], PALM: Curve = [[0, 0], [45, 10], [62, 30], [84, 80], [110, 140], [150, 225], [180, 248]], BACK: Curve = [[0, 0], [45, 10], [75, 68], [110, 125], [150, 220], [170, 248]];
const along = (c: Curve, v: number) => { if (v <= c[0][0]) return c[0][1]; for (let i = 1; i < c.length; i++) if (v <= c[i][0]) return lerp(c[i - 1][1], c[i][1], (v - c[i - 1][0]) / (c[i][0] - c[i - 1][0])); return c[c.length - 1][1]; };
function bendOf(mcp: number, pip: number, dip: number, facing: number): [number, number, number] {
  const seen = Math.max(0, mcp) + pip + dip, w = smooth(Math.abs(facing)), sum = lerp(along(EDGE, seen), along(facing > 0 ? PALM : BACK, seen), w), r = clamp(seen > 1 ? Math.max(0, mcp) / seen : 0.3, 0, 1), fist = smooth((sum - 170) / 60);
  return [lerp(mcp < 0 && sum < 40 ? mcp * 0.5 : r * sum, 84, fist), lerp((1 - r) * sum * 0.63, 102, fist), lerp((1 - r) * sum * 0.37, 62, fist)];
}

/** 손의 점 21개로 손의 방향과 모양을 구한다 */
export function readHand(world: Float32Array, side: Side): { quat: Quaternion; shape: HandShape } {
  const right = side === 'R', p = (i: number) => at(world, i), W = p(0), f = p(9).sub(W), a = p(5).sub(p(17));
  const n = right ? new Vector3().crossVectors(a, f) : new Vector3().crossVectors(f, a), facing = n.z / (n.length() || 1), quat = handQuat(f, n), inv = quat.clone().invert(), shape = new Float32Array(SHAPE_SIZE);
  const seg = (i: number) => p(i + 1).sub(p(i)).applyQuaternion(inv).normalize();
  for (let i = 0; i < 4; i++) {
    const b = 5 + i * 4, d = [seg(b), seg(b + 1), seg(b + 2)], straight = smooth((0.96 - Math.abs(d[0].z)) / 0.4);
    const fan = Math.atan2(-d[0].x, Math.max(d[0].y, 0.25)) * straight, ux = -Math.sin(fan), uy = Math.cos(fan);
    const ang = d.map((v) => Math.atan2(v.z, v.x * ux + v.y * uy) / DEG), turn = (v: number) => (v < -70 ? v + 360 : v), bend = bendOf(turn(ang[0]), Math.max(0, turn(ang[1] - ang[0])), Math.max(0, turn(ang[2] - ang[1])), facing);
    shape.set([...bend, (fan / DEG) * (i === 0 ? 1 : -1) * (right ? -1 : 1) * (1 - smooth((bend[0] - 30) / 40))], i * 4);
  }
  for (let k = 0; k < 3; k++) { const d = seg(1 + k); shape.set([right ? d.x : -d.x, d.y, d.z], 16 + k * 3); }
  return { quat, shape: limitShape(shape) };
}

/** 얼굴과 몸의 앞면이 있는 깊이(대략). 손이 몸속으로 들어가지 않게 한다 */
function surface(x: number, y: number, headX: number) {
  const dy = (y - 1.64) / 0.125, dx = (x - headX) / 0.08, r = dx * dx + dy * dy; if (r < 1) return 0.005 + 0.1 * Math.sqrt(1 - r);
  if (y > 1.46 || Math.abs(x) > 0.185) return -1; return 0.0 + 0.125 * Math.sqrt(Math.max(0, 1 - (x / 0.185) ** 2));
}

/** 값이 빈 곳은 앞뒤로 잇고, 튀는 값을 고른 뒤 부드럽게 한다 */
function settle(rows: (Float64Array | null)[], size: number, sigma: number, quatAt = -1): Float64Array[] | null {
  const known = rows.flatMap((r, i) => (r ? [i] : [])); if (!known.length) return null; let k = 0;
  const full = rows.map((r, i) => {
    if (r) return r; while (k < known.length - 1 && known[k + 1] <= i) k++; const a = known[k], b = known[k + 1]; if (i < a || b === undefined) return rows[i < a ? a : known[k]]!;
    const u = (i - a) / (b - a), A = rows[a]!, B = rows[b]!, flip = quatAt >= 0 && dot4(A, B, quatAt) < 0 ? -1 : 1; return A.map((v, j) => v + (B[j] * (j >= quatAt && j < quatAt + 4 && quatAt >= 0 ? flip : 1) - v) * u);
  });
  if (quatAt >= 0) for (let i = 1; i < full.length; i++) if (dot4(full[i - 1], full[i], quatAt) < 0) { full[i] = full[i].slice(); for (let j = quatAt; j < quatAt + 4; j++) full[i][j] *= -1; }
  const n = full.length, mid = full.map((_, i) => { const a = full[Math.max(0, i - 1)], b = full[i], c = full[Math.min(n - 1, i + 1)]; const o = new Float64Array(size); for (let j = 0; j < size; j++) o[j] = Math.max(Math.min(a[j], b[j]), Math.min(Math.max(a[j], b[j]), c[j])); return o; });
  const r = Math.ceil(sigma * 2.5), weight = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  return mid.map((_, i) => { const o = new Float64Array(size); let s = 0; for (let d = -r; d <= r; d++) { const m = mid[clamp(i + d, 0, n - 1)], w = weight[d + r]; s += w; for (let j = 0; j < size; j++) o[j] += m[j] * w; } for (let j = 0; j < size; j++) o[j] /= s; return o; });
}
const dot4 = (a: ArrayLike<number>, b: ArrayLike<number>, o: number) => a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3];

export function toClip(rig: Rig, { width: W, height: H, fps, frames }: Track, { mirror = false, trim, fov = 66 }: Options = {}): Captured {
  const length = frames.length / fps, none = (problem: Captured['problem']): Captured => ({ clip: { frames: [], duration: 0, dense: true }, trim: trim ?? [0, length], length, seen: { R: null, L: null }, problem });
  const seenBody = frames.filter((f) => f.pose); if (seenBody.length < Math.max(4, frames.length * 0.3)) return none('nobody');
  // 화면 좌표(px, 위가 +). x는 화면 오른쪽 = 아바타의 +x
  const px = (a: Float32Array, i: number, step: number, out = new Vector3()) => out.set(a[i * step] * W, -a[i * step + 1] * H, 0);
  const shoulders = (f: RawFrame) => { const r = px(f.pose!, 12, 4), l = px(f.pose!, 11, 4); return { mid: r.clone().add(l).multiplyScalar(0.5), width: r.distanceTo(l), roll: Math.atan2(l.y - r.y, l.x - r.x) }; };
  const faceRef = (f: RawFrame) => { const a = f.face!, p = (i: number) => px(a, i, 3), eye = p(2).add(p(3)), mouth = p(6).add(p(7)); eye.multiplyScalar(0.5); mouth.multiplyScalar(0.5); return { mid: eye.clone().add(mouth).multiplyScalar(0.5), size: eye.distanceTo(mouth) }; };
  const SW = median(seenBody.map((f) => shoulders(f).width)), FS = median(frames.filter((f) => f.face).map((f) => faceRef(f).size));
  if (SW < Math.max(W, H) * 0.09) return none('far');

  const myMid = new Vector3(0, SEEN.shoulderY, rig.hands.R.shoulderPos.z), scale = SEEN.shoulderWidth / SW, focal = Math.max(W, H) / 2 / Math.tan((fov / 2) * DEG), dist = clamp(focal * scale, 0.45, 8), center = new Vector3(W / 2, -H / 2, 0);

  // ── 머리와 몸통 ──────────────────────────────────────────────
  const m4 = new Matrix4(), euler = new Euler();
  const headRows = frames.map((f) => {
    if (!f.face) return null; const a = f.face, p = (i: number) => new Vector3(a[i * 3] * W, -a[i * 3 + 1] * H, -a[i * 3 + 2] * W);
    const x = p(3).sub(p(2)).normalize(), y = p(0).sub(p(1)); y.addScaledVector(x, -y.dot(x)).normalize(); euler.setFromRotationMatrix(m4.makeBasis(x, y, new Vector3().crossVectors(x, y)), 'YXZ');
    return new Float64Array([-euler.y / DEG, euler.x / DEG, euler.z / DEG]);
  });
  const bodyRows = frames.map((f) => { if (!f.pose || !f.body) return null; const d = at(f.body, 11).sub(at(f.body, 12)); return new Float64Array([Math.atan2(d.z, d.x) / DEG, 0, shoulders(f).roll / DEG]); });
  const heads = settle(headRows, 3, 1.4), bodies = settle(bodyRows, 3, 3)!;
  // 손을 들기 전의 얼굴 방향을 '앞을 봄'으로 삼는다 (카메라가 위나 아래에 있어도 괜찮게)
  const low = (f: RawFrame, s: Side) => !f.pose || (shoulders(f).mid.y - px(f.pose, P[s].wrist, 4).y) / SW > 1.15;
  let calm = frames.findIndex((f) => !low(f, 'R') || !low(f, 'L')); if (calm < 4) calm = 0; const span = calm ? [Math.max(0, calm - 15), calm] : [0, frames.length];
  const zero = [0, 1].map((j) => (heads ? clamp(median(heads.slice(span[0], span[1]).map((h) => h[j])), -18, 18) : 0)), lean = median(bodies.map((b) => b[0])), tilt = median(bodies.map((b) => b[2]));
  const headAt = (i: number): SignVec => (heads ? [clamp(heads[i][0] - zero[0], -55, 55), clamp(heads[i][1] - zero[1], -35, 35), clamp(heads[i][2] - tilt * 0.5, -28, 28)] : [0, 0, 0]);
  const bodyAt = (i: number): SignVec => [clamp((bodies[i][0] - lean) * 0.5, -14, 14), 0, clamp((bodies[i][2] - tilt) * 0.6, -8, 8)];

  // ── 손 ───────────────────────────────────────────────────────
  type Ref = { mid: Vector3; my: Vector3; scale: number } | null;
  const refs = frames.map((f, i) => {
    rig.setTorso(headAt(i), bodyAt(i)); const face: Ref = f.face ? (() => { const r = faceRef(f), eye = rig.anchor('eyeR').add(rig.anchor('eyeL')).multiplyScalar(0.5), mouth = rig.anchor('mouth'), my = eye.add(mouth).multiplyScalar(0.5); my.y += (SEEN.eyeY + SEEN.mouthY) / 2 - 1.614; return { mid: r.mid, my, scale: (SEEN.eyeY - SEEN.mouthY) / FS }; })() : null;
    const S = { R: rig.shoulderPosition('R'), L: rig.shoulderPosition('L') }; return { body: f.pose ? shoulders(f).mid : null, face, S, headX: rig.anchor('nose').x };
  });
  const high = { R: frames.map((f) => !low(f, 'R')), L: frames.map((f) => !low(f, 'L')) };
  // 팔 길이: 팔을 내리고 있을 때 본 위팔 길이로 사람마다 맞춘다
  const onPlane = (p: Vector3, ahead: number) => p.clone().sub(center).multiplyScalar(1 - clamp(ahead, -0.05, 0.55) / dist).add(center), place = (p: Vector3, i: number) => new Vector3(myMid.x + (p.x - refs[i].body!.x) * scale, myMid.y + (p.y - refs[i].body!.y) * scale, 0);
  const stretch = clamp(Math.max(...SIDES.map((s) => { const d = frames.flatMap((f, i) => (f.pose && low(f, s) && f.pose[P[s].elbow * 4 + 3] > 0.5 ? [Math.hypot(...place(px(f.pose, P[s].elbow, 4), i).sub(refs[i].S[s]).toArray().slice(0, 2)) / rig.hands[s].upperLen] : [])); return d.length > 5 ? median(d) / 0.93 : 0; })) || 1, 0.92, 1.2); // 내린 팔은 조금 비스듬해서 93%쯤으로 보인다

  const rows = Object.fromEntries(SIDES.map((s) => {
    const arm = rig.hands[s], U = arm.upperLen * stretch * 1.05, F = arm.foreLen * stretch * 1.04, picks: ({ quat: Quaternion; shape: HandShape; elbow: Vector3; at: (ahead: number) => Vector3; z: [number, number]; cost: [number, number] } | null)[] = frames.map((f, i) => {
      const h = f[s], ref = refs[i]; if (!h || !f.pose || !ref.body || !high[s][i]) return null;
      const { quat, shape } = readHand(h.world, s), w2 = px(h.img, 0, 3);
      quat.premultiply(new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), new Vector3(w2.x - center.x, w2.y - center.y, -focal).normalize())); // 화면 가장자리에서는 비스듬히 보이므로 그만큼 되돌린다
      const imply = new Vector3(), depth = (j: number) => -(h.world[j * 3 + 2] - h.world[2]);
      /** 어깨보다 ahead만큼 앞에 있다고 볼 때의 손목 자리 */
      const at = (ahead: number) => {
        const pos = new Vector3(); let sum = 0;
        const put = (j: number, part: HandPoint, base: number) => {
          const q = onPlane(px(h.img, j, 3), ahead + (j ? depth(j) : 0)), b = place(q, i); let w = 0; // 앞으로 나온 손은 크게 보인다
          if (ref.face) { const k = ref.face.scale, fx = ref.face.my.x + (q.x - ref.face.mid.x) * k, fy = ref.face.my.y + (q.y - ref.face.mid.y) * k; w = smooth((b.y - 1.45) / 0.1) * (1 - smooth((Math.abs(fx - ref.face.my.x) - 0.13) / 0.14)); b.x += (fx - b.x) * w; b.y += (fy - b.y) * w; }
          if (j) imply.copy(rig.handPoint(s, shape, part)); else imply.set(0, SEEN.wrist, 0); imply.applyQuaternion(quat); const weight = base + (j ? w * 0.9 : 0); pos.x += (b.x - imply.x) * weight; pos.y += (b.y - imply.y) * weight; sum += weight;
        };
        put(0, 'wrist', 0.6); for (const [part, j] of TIPS) put(j, part, 0.06); pos.multiplyScalar(1 / sum); pos.z = myMid.z + ahead; return pos;
      };
      // 깊이: 어깨-팔꿈치-손목의 화면 길이와 팔 길이의 차이에서 얻는다. 인식기가 주는 깊이보다 훨씬 정확하다
      const S = ref.S[s], e2 = px(f.pose, P[s].elbow, 4), elbow = place(onPlane(e2, 0.1), i); let z: [number, number] = [0.25, 0.1];
      for (let pass = 0; pass < 2; pass++) {
        const up = Math.sqrt(Math.max(0, U * U - (elbow.x - S.x) ** 2 - (elbow.y - S.y) ** 2)); elbow.copy(place(onPlane(e2, up), i)); elbow.z = S.z + up;
        z = [0, 1].map((k) => { const w = at(z[k]), fore = Math.sqrt(Math.max(0, F * F - (w.x - elbow.x) ** 2 - (w.y - elbow.y) ** 2)); return up + (k ? -fore : fore); }) as [number, number];
      }
      // 아래팔이 앞으로 갔는지 뒤로 갔는지: 손목이 꺾일 수 있는 만큼인가, 손이 몸속에 들어가지 않는가
      const cost = z.map((v) => {
        const w = at(v), l = w.clone().sub(elbow).normalize().applyQuaternion(quat.clone().invert()), bend = Math.atan2(l.z, l.y) / DEG, gap = clearance(rig, s, shape, quat, w, ref.headX);
        return Math.max(0, Math.abs(bend) - 45) ** 2 * 0.02 + bend ** 2 * 0.001 + (gap < -0.05 ? ((gap + 0.05) * 100) ** 2 : 0) + (gap < 1 && gap > 0.04 && w.y > 1.4 ? ((gap - 0.04) * 60) ** 2 * 0.25 : 0);
      }) as [number, number];
      return { quat, shape, elbow, at, z, cost };
    });
    // 앞뒤를 시간에 따라 매끄럽게 고른다
    const swap = 12, best: [number, number][] = [], from: [number, number][] = []; let prev: [number, number] = [0, 0];
    picks.forEach((p, i) => { const c = p?.cost ?? [0, 0], step = [0, 1].map((k) => (prev[k] <= prev[1 - k] + swap ? k : 1 - k)) as [number, number]; from[i] = step; best[i] = prev = [0, 1].map((k) => c[k] + (step[k] === k ? prev[k] : prev[1 - k] + swap)) as [number, number]; });
    const way: number[] = []; let k = prev[0] <= prev[1] ? 0 : 1; for (let i = picks.length - 1; i >= 0; i--) { way[i] = k; k = from[i][k]; }
    // 동작 가운데 손을 내리면 쉬는 자세로. 내려가는 동안(0.15초)은 앞뒤를 잇는다
    const r = restTarget(rig, s), idle = new Float64Array([...r.pos, r.quat.x, r.quat.y, r.quat.z, r.quat.w, r.pos.x * 1.1, 1.17, 0, ...r.shape]), down = (i: number) => { for (let d = -4; d <= 4; d++) if (high[s][clamp(i + d, 0, frames.length - 1)]) return false; return true; };
    return [s, picks.map((p, i) => { if (!p) return down(i) ? idle : null; const pos = p.at(p.z[way[i]]); return new Float64Array([pos.x, pos.y, pos.z, p.quat.x, p.quat.y, p.quat.z, p.quat.w, p.elbow.x, p.elbow.y, p.elbow.z, ...p.shape]); })];
  })) as Record<Side, (Float64Array | null)[]>;

  // ── 쓸 구간 ──────────────────────────────────────────────────
  const found = (s: Side) => rows[s].map((r, i) => (high[s][i] ? r : null)), used = SIDES.filter((s) => found(s).filter(Boolean).length >= Math.min(6, frames.length * 0.15)); if (!used.length) return none('hands');
  const [from, to] = trim ? [clamp(Math.round(trim[0] * fps), 0, frames.length - 2), clamp(Math.round(trim[1] * fps), 1, frames.length)] : findSpan(frames.length, fps, used.map(found), used.map((s) => high[s]));
  const inside = (s: Side) => high[s].slice(from, to).filter(Boolean).length, seen = { R: null, L: null } as Record<Side, number | null>;
  const active = used.filter((s) => inside(s) > Math.max(3, (to - from) * 0.2)); for (const s of active) seen[s] = found(s).slice(from, to).filter(Boolean).length / inside(s);
  if (!active.length) return none('hands');

  // ── 아바타 자세 ──────────────────────────────────────────────
  const smoothRows: Partial<Record<Side, Float64Array[]>> = {};
  for (const s of active) smoothRows[s] = settle(rows[s], 10 + SHAPE_SIZE, 1.1, 3)!;
  const blendNames = [...new Set(frames.flatMap((f) => Object.keys(f.blend ?? {})))].filter((k) => !/^_|^eyeLook/.test(k)), faces = settle(frames.map((f) => (f.blend ? new Float64Array(blendNames.map((k) => f.blend![k] ?? 0)) : null)), blendNames.length, 1.2);
  const out: Frame[] = [];
  for (let i = from; i < to; i++) {
    const head = headAt(i), body = bodyAt(i), f: Frame = { t: (i - from) / fps, R: null, L: null, face: faces ? Object.fromEntries(blendNames.map((k, j) => [k, round(clamp(faces[i][j] * 1.08 - 0.02, 0, 1))]).filter(([, v]) => v)) : {}, head, body };
    for (const s of active) f[s] = settleHand(rig, s, smoothRows[s]![i], refs[i]);
    out.push(f);
  }
  const clip: Clip = { frames: mirror ? out.map(flip) : out, duration: (out.length - 1) / fps, dense: true };
  const worst = Math.min(...active.map((s) => seen[s]!)), early = active.some((s) => high[s].slice(0, from + 1).every(Boolean)), late = active.some((s) => high[s].slice(to - 1).every(Boolean));
  return { clip, trim: [from / fps, to / fps], length, seen: mirror ? { R: seen.L, L: seen.R } : seen, problem: worst < 0.6 ? 'cut' : undefined, early, late };
}
const round = (v: number) => Math.round(v * 1000) / 1000;

const PARTS = ['wrist', 'palm', 'back', '1tip', '2tip', '3tip', '4tip', '5tip'] as const;
/** 손과 몸 앞면 사이의 거리(m). 음수면 몸속. 몸 앞이 아니면 큰 값 */
function clearance(rig: Rig, side: Side, shape: HandShape, quat: Quaternion, pos: Vector3, headX: number) {
  let gap = 9; const p = new Vector3(); for (const part of PARTS) { p.copy(rig.handPoint(side, shape, part)).applyQuaternion(quat).add(pos); const s = surface(p.x, p.y, headX); if (s > -1) gap = Math.min(gap, p.z - s - (part === 'wrist' ? 0.03 : 0.006)); } return gap;
}
/** 부드럽게 한 값으로 손 자세를 만든다. 몸을 뚫지 않게 밀고, 몸에 거의 닿은 손은 닿게 한다 */
function settleHand(rig: Rig, side: Side, r: Float64Array, ref: { S: Record<Side, Vector3>; headX: number }): HandTarget {
  const quat = new Quaternion(r[3], r[4], r[5], r[6]).normalize(), shape = limitShape(new Float32Array(r.subarray(10))), pos = new Vector3(r[0], r[1], r[2]);
  for (let k = 16; k < SHAPE_SIZE; k += 3) { const n = Math.hypot(shape[k], shape[k + 1], shape[k + 2]) || 1; for (let j = 0; j < 3; j++) shape[k + j] /= n; }
  const gap = clearance(rig, side, shape, quat, pos, ref.headX), toward = Math.max(-new Vector3(0, 0, 1).applyQuaternion(quat).z, -new Vector3(0, 1, 0).applyQuaternion(quat).z);
  if (gap < 0) pos.z -= gap; else if (gap < 0.12 && (toward > 0.3 || pos.y > 1.42)) pos.z -= gap * (1 - smooth((gap - 0.03) / 0.09));
  const S = ref.S[side], reach = rig.armLength(side) * 0.985, d = pos.distanceTo(S); if (d > reach) pos.sub(S).multiplyScalar(reach / d).add(S);
  const seen = rig.swivelOf(side, S, pos, new Vector3(r[7], r[8], r[9])), easy = rig.comfortableSwivel(side, { pos, quat });
  return { pos, quat, shape, swivel: seen === null ? easy : clamp(seen, -15, 100) * 0.6 + easy * 0.4 };
}

/** 손이 올라온 때부터 내려가기 시작할 때까지. 올리고 내리는 움직임은 앱이 다시 만들므로 뺀다 */
function findSpan(n: number, fps: number, rows: (Float64Array | null)[][], high: boolean[][]): [number, number] {
  const up = Array.from({ length: n }, (_, i) => high.some((h) => h[i])); let a = up.indexOf(true), b = up.lastIndexOf(true) + 1; if (b - a < 4) return [0, n];
  const speed = Array.from({ length: n }, (_, i) => Math.max(...rows.map((r) => { const p = r[Math.max(0, i - 1)], q = r[Math.min(n - 1, i + 1)]; return p && q ? Math.hypot(q[0] - p[0], q[1] - p[1], (q[2] - p[2]) * 0.5) * fps * 0.5 : 0; })));
  const calmDown = (start: number, step: 1 | -1) => { // 첫 큰 움직임이 잦아드는 곳
    const limit = Math.round(fps * 0.6); let peak = 0, i = start; for (let k = 0; k < limit; k++, i += step) { const v = speed[i]; if (v === undefined) break; if (v > peak) peak = v; else if (peak > 0.35 && v < peak * 0.4) return i; } return start;
  };
  const a2 = calmDown(a, 1), b2 = calmDown(b - 1, -1) + 1; if (b2 - a2 >= fps * 0.2) { a = a2; b = b2; } return [Math.max(0, a), Math.min(n, b)];
}

/** 좌우를 바꾼다 */
function flip(f: Frame): Frame {
  const hand = (h: HandTarget | null) => h && { pos: new Vector3(-h.pos.x, h.pos.y, h.pos.z), quat: flipQuat(h.quat), shape: h.shape, swivel: h.swivel };
  const face = Object.fromEntries(Object.entries(f.face).map(([k, v]) => [k.replace(/(Left|Right)$/, (s) => (s === 'Left' ? 'Right' : 'Left')), v]));
  return { ...f, R: hand(f.L), L: hand(f.R), face, head: [-f.head[0], f.head[1], -f.head[2]], body: [-f.body[0], f.body[1], -f.body[2]] };
}
function flipQuat(q: Quaternion) { const f = new Vector3(0, 1, 0).applyQuaternion(q), n = new Vector3(0, 0, 1).applyQuaternion(q); f.x *= -1; n.x *= -1; return handQuat(f, n); }
