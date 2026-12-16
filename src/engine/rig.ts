import { Bone, BufferAttribute, BufferGeometry, Mesh, Object3D, Quaternion, Raycaster, SkinnedMesh, Vector3 } from 'three';
import { clamp, DEG, frame, handQuat, lerp, twistAngle } from './math';
import { fingerAxes, makeShape, SHAPES, type HandShape, type ShapeName, type ShapeSpec } from './handshape';

export type Side = 'R' | 'L';
export const other = (s: Side): Side => (s === 'R' ? 'L' : 'R');
const FULL = { R: 'Right', L: 'Left' } as const;
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;

/** 손에서 몸이나 다른 손에 닿는 곳. 사전 설명의 '끝·바닥·등·옆면'에 해당 */
export type HandPoint =
  | 'wrist' | 'palm' | 'back' | 'heel' | 'radial' | 'ulnar' | 'knuckles' | 'tips' | 'pads' | 'pinch' | 'fist'
  | '1tip' | '2tip' | '3tip' | '4tip' | '5tip' | '1pad' | '2pad' | '3pad' | '4pad' | '5pad' | '1back' | '2back' | '4back' | '5back'
  | '1side' | '1mid' | '5side' | '12tip' | '12pad' | '4side' | 'tipsBack';

interface FingerRig { bones: Bone[]; rest: Quaternion[]; restFrame: Quaternion[]; base: Vector3; len: [number, number, number] }
interface HandRig {
  side: Side; right: boolean;
  shoulder: Bone; arm: Bone; fore: Bone; hand: Bone;
  upperLen: number; foreLen: number;
  shoulderPos: Vector3;
  restArm: Quaternion; restFore: Quaternion; restHand: Quaternion;
  armFrame: Quaternion; foreFrame: Quaternion;
  foreAxis: Vector3; restRel: Quaternion; restTwist: number;
  /** 손 좌표 -> 손 뼈 회전 */ offset: Quaternion;
  fingers: FingerRig[]; thumb: FingerRig;
}

export interface HandTarget { pos: Vector3; quat: Quaternion; shape: HandShape; swivel: number }

const q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion(), v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3();
const DOWN = new Vector3(0, -1, 0), BACK = new Vector3(0, 0, -1);
const worldQ = (o: Object3D) => o.getWorldQuaternion(new Quaternion());
const worldP = (o: Object3D) => o.getWorldPosition(new Vector3());

/** 몸의 기준점. x는 아바타의 오른쪽(+)·왼쪽(-), y는 높이(m). 앞뒤 위치는 피부에서 잰다. */
const FACE_POINTS = {
  forehead: [0, 1.70], foreheadR: [0.032, 1.695], foreheadL: [-0.032, 1.695], templeR: [0.061, 1.672], templeL: [-0.061, 1.672],
  eyeR: [0.034, 1.651], eyeL: [-0.034, 1.651], browR: [0.034, 1.672], browL: [-0.034, 1.672],
  nose: [0, 1.612], noseR: [0.013, 1.61], noseL: [-0.013, 1.61], noseBridge: [0, 1.64], underNose: [0, 1.594],
  mouth: [0, 1.577], mouthR: [0.026, 1.577], mouthL: [-0.026, 1.577], teeth: [0, 1.578],
  chin: [0, 1.549], cheekR: [0.047, 1.597], cheekL: [-0.047, 1.597], cheekLowR: [0.044, 1.575], cheekLowL: [-0.044, 1.575],
} as const;
const BODY_POINTS = {
  neck: [0, 1.475], throat: [0, 1.50], collarR: [0.07, 1.435], collarL: [-0.07, 1.435],
  chest: [0, 1.33], chestR: [0.085, 1.33], chestL: [-0.085, 1.33], chestUpR: [0.10, 1.40], chestUpL: [-0.10, 1.40],
  solar: [0, 1.215], belly: [0, 1.11], bellyR: [0.07, 1.11], bellyL: [-0.07, 1.11], shoulderR: [0.155, 1.43], shoulderL: [-0.155, 1.43],
} as const;
/** 몸과 머리의 껍질: 앞에서 본 깊이와 뒤에서 본 깊이를 4mm 간격으로 적어 둔 것 */
interface Shell { bone: Bone; restInv: Quaternion; restPos: Vector3; /** 쉬는 자세에서 지금 자세까지 */ turn: Quaternion; back2rest: Quaternion; pos: Vector3; front: Float32Array; back: Float32Array; sides: readonly (readonly [number, number])[] }
const CELL = 0.004, LEFT = -0.34, LOW = 0.8, COLS = 170, ROWS = 270;

export type Anchor = keyof typeof FACE_POINTS | keyof typeof BODY_POINTS | 'earR' | 'earL' | 'space' | 'underChin' | 'topHead';

export class Rig {
  readonly hands: Record<Side, HandRig>;
  readonly shapes: Record<ShapeName, HandShape>;
  private readonly head: Bone; private readonly neck: Bone; private readonly spine: Bone; private readonly chest: Bone;
  private readonly restLocal = new Map<Object3D, Quaternion>();
  private readonly anchors = new Map<string, { pos: Vector3; onHead: boolean }>();
  private readonly morphs: { mesh: Mesh; map: Map<string, number> }[] = [];
  private readonly shells: Shell[];
  private readonly headRestInv: Quaternion; private readonly headRestPos: Vector3;
  readonly eyes: Bone[];
  readonly neutral = new Vector3(0, 1.3, 0.3);

  constructor(readonly root: Object3D) {
    root.updateWorldMatrix(true, true);
    const bone = (n: string) => { const b = root.getObjectByName(n); if (!b) throw new Error(`아바타에 ${n} 뼈가 없습니다`); return b as Bone; };
    root.traverse((o) => {
      this.restLocal.set(o, o.quaternion.clone());
      const m = o as Mesh;
      if (m.isMesh) {
        m.frustumCulled = false;
        if (m.morphTargetDictionary) this.morphs.push({ mesh: m, map: new Map(Object.entries(m.morphTargetDictionary)) });
      }
    });
    this.head = bone('Head'); this.neck = bone('Neck'); this.spine = bone('Spine1'); this.chest = bone('Spine2');
    this.eyes = [bone('LeftEye'), bone('RightEye')];
    this.headRestInv = worldQ(this.head).invert(); this.headRestPos = worldP(this.head);
    const tips = this.findTips(root);
    this.hands = { R: this.buildHand('R', bone, tips), L: this.buildHand('L', bone, tips) };
    const solid = this.freeze(root); this.findAnchors(solid); this.shells = this.findShells(solid);
    this.shapes = this.buildShapes();
  }

  // ── 준비 ───────────────────────────────────────────────────────
  /** 손끝 위치: 끝마디에 붙은 피부 점 가운데 가장 먼 점 */
  private findTips(root: Object3D) {
    const tips = new Map<string, Vector3>();
    root.traverse((o) => {
      const m = o as SkinnedMesh; if (!m.isSkinnedMesh) return;
      const g = m.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
      const track = new Map<number, { name: string; pos: Vector3; best: number }>();
      m.skeleton.bones.forEach((b, i) => { if (/Hand(Index|Middle|Ring|Pinky|Thumb)3$/.test(b.name)) track.set(i, { name: b.name, pos: worldP(b), best: 0 }); });
      if (!track.size) return;
      for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) {
        const t = track.get(si.getComponent(i, k)); if (!t || sw.getComponent(i, k) < 0.6) continue;
        m.getVertexPosition(i, v1); m.localToWorld(v1);
        const d = v1.distanceTo(t.pos); if (d > t.best) { t.best = d; tips.set(t.name, v1.clone()); }
      }
    });
    return tips;
  }

  private buildHand(side: Side, bone: (n: string) => Bone, tips: Map<string, Vector3>): HandRig {
    const p = FULL[side], right = side === 'R';
    const shoulder = bone(`${p}Shoulder`), arm = bone(`${p}Arm`), fore = bone(`${p}ForeArm`), hand = bone(`${p}Hand`);
    const S = worldP(arm), E = worldP(fore), W = worldP(hand);
    const M1 = worldP(bone(`${p}HandMiddle1`)), I1 = worldP(bone(`${p}HandIndex1`)), P1 = worldP(bone(`${p}HandPinky1`));
    const f = M1.clone().sub(W).normalize(), a = I1.clone().sub(P1).normalize();
    const n = right ? new Vector3().crossVectors(a, f) : new Vector3().crossVectors(f, a);
    const Q0 = handQuat(f, n), inv = Q0.clone().invert();
    const toHand = (v: Vector3) => v.clone().sub(W).applyQuaternion(inv);
    const restHand = worldQ(hand);

    const upper = E.clone().sub(S), lower = W.clone().sub(E);
    const hinge = new Vector3().crossVectors(upper, lower).normalize();
    const restFore = worldQ(fore);

    const chain = (name: string): FingerRig => {
      const bones = [1, 2, 3].map((i) => bone(`${p}Hand${name}${i}`));
      const pos = bones.map((b) => toHand(worldP(b)));
      const tip = toHand(tips.get(bones[2].name) ?? worldP(bones[2]).addScaledVector(f, 0.025));
      const pts = [...pos, tip];
      const dirs = [0, 1, 2].map((i) => pts[i + 1].clone().sub(pts[i]));
      return {
        bones, base: pos[0], len: dirs.map((d) => d.length()) as [number, number, number],
        rest: bones.map((b) => inv.clone().multiply(worldQ(b))),
        restFrame: dirs.map((d) => {
          if (name !== 'Thumb') return frame(d, new Vector3(1, 0, 0)).invert();
          return frame(d, this.thumbHinge(d.clone().normalize(), right)).invert();
        }),
      };
    };
    const rig: HandRig = {
      side, right, shoulder, arm, fore, hand, restTwist: 0,
      upperLen: upper.length(), foreLen: lower.length(), shoulderPos: S,
      restArm: worldQ(arm), restFore, restHand,
      armFrame: frame(upper, hinge).invert(), foreFrame: frame(lower, hinge).invert(),
      foreAxis: lower.clone().normalize().applyQuaternion(restFore.clone().invert()),
      restRel: restFore.clone().invert().multiply(restHand),
      offset: inv.clone().multiply(restHand),
      fingers: FINGERS.map(chain), thumb: chain('Thumb'),
    };
    rig.restTwist = this.forearmTwist(rig, lower.clone().normalize(), hinge, n);
    return rig;
  }

  /** 쉬는 자세로 굳힌 살과 옷(머리카락, 속눈썹, 입속은 뺀다). 뼈를 따라 움직이는 그물은 재기에 느려서 한 번만 계산해 둔다 */
  private freeze(root: Object3D): { mesh: Mesh; /** 점마다 몸통 0, 머리 1, 팔과 손 2 */ part: Uint8Array }[] {
    const out: { mesh: Mesh; part: Uint8Array }[] = []; root.traverse((o) => {
      const m = o as SkinnedMesh; if (!m.isSkinnedMesh || /hair|ponytail|lash|teeth|tongue|high/i.test(m.name)) return;
      const n = m.geometry.getAttribute('position').count, si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), P = new Float32Array(n * 3), part = new Uint8Array(n), kind = m.skeleton.bones.map((b) => (/Arm|Hand/.test(b.name) ? 2 : /Head|Eye/.test(b.name) ? 1 : 0));
      for (let i = 0; i < n; i++) { m.localToWorld(m.getVertexPosition(i, v1)).toArray(P, i * 3); const w = [0, 0, 0]; for (let k = 0; k < 4; k++) w[kind[si.getComponent(i, k)]] += sw.getComponent(i, k); part[i] = w[2] > 0.5 ? 2 : w[1] > 0.5 ? 1 : 0; }
      out.push({ mesh: new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(P, 3)).setIndex(m.geometry.index), m.material), part });
    });
    return out;
  }

  private findAnchors(solid: { mesh: Mesh }[]) {
    const meshes = solid.map((s) => s.mesh), ray = new Raycaster();
    const hit = (x: number, y: number, dir: Vector3, from: Vector3) => { ray.set(from, dir); const h = ray.intersectObjects(meshes, false); return h[0]?.point ?? new Vector3(-x, y, 0.1); };
    const add = (name: string, pos: Vector3, onHead: boolean) => this.anchors.set(name, { pos, onHead });
    for (const [k, [x, y]] of Object.entries(FACE_POINTS)) add(k, hit(x, y, BACK, new Vector3(-x, y, 2)), true);
    for (const [k, [x, y]] of Object.entries(BODY_POINTS)) add(k, hit(x, y, BACK, new Vector3(-x, y, 2)), false);
    add('earR', hit(0, 0, new Vector3(1, 0, 0), new Vector3(-1, 1.645, 0.035)), true);
    add('earL', hit(0, 0, new Vector3(-1, 0, 0), new Vector3(1, 1.645, 0.035)), true);
    add('underChin', hit(0, 0, new Vector3(0, 1, 0), new Vector3(0, 1.52, 0.1)), true);
    add('topHead', new Vector3(0, 1.78, 0.02), true);
    add('space', this.neutral.clone(), false);
  }

  private findShells(solid: { mesh: Mesh; part: Uint8Array }[]): Shell[] {
    const shell = (bone: Bone, sides: Shell['sides']): Shell => ({ bone, sides, restInv: worldQ(bone).invert(), restPos: worldP(bone), turn: new Quaternion(), back2rest: new Quaternion(), pos: worldP(bone), front: new Float32Array(COLS * ROWS).fill(-9), back: new Float32Array(COLS * ROWS).fill(9) });
    const body = shell(this.chest, [[-1, 0], [1, 0]]), head = shell(this.head, [[-1, 0], [1, 0], [0, 1]]);
    for (const { mesh, part } of solid) {
      const index = mesh.geometry.index!, P = mesh.geometry.getAttribute('position').array;
      for (let t = 0; t < index.count; t += 3) {
        const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2); if (part[a] === 2 || part[b] === 2 || part[c] === 2) continue; const { front, back } = part[a] ? head : body;
        const X = (i: number) => (P[i * 3] - LEFT) / CELL, Y = (i: number) => (P[i * 3 + 1] - LOW) / CELL, ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c), d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-6) continue;
        for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(ROWS - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(COLS - 1, Math.max(ax, bx, cx)); x++) {
          const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, q = 1 - u - w; if (u < -0.001 || w < -0.001 || q < -0.001) continue;
          const z = u * P[a * 3 + 2] + w * P[b * 3 + 2] + q * P[c * 3 + 2], i = y * COLS + x; if (z > front[i]) front[i] = z; if (z < back[i]) back[i] = z;
        }
      }
    }
    return [body, head];
  }

  /** 점이 몸이나 머리 속에 있으면 가장 가까운 바깥으로 나가는 길. 밖에 있으면 null. room은 점 둘레의 두께(m) */
  wayOut(p: Vector3, room = 0): Vector3 | null {
    for (const { turn, back2rest, pos, restPos, front, back, sides } of this.shells) {
      const { x, y, z } = v2.copy(p).sub(pos).applyQuaternion(back2rest).add(restPos); // 고개를 숙이거나 몸을 튼 만큼 되돌려, 쉬는 자세의 껍질과 견준다
      const at = (dx: number, dy: number) => { const c = Math.round((x + dx - LEFT) / CELL), r = Math.round((y + dy - LOW) / CELL); return c < 0 || r < 0 || c >= COLS || r >= ROWS ? -1 : r * COLS + c; };
      const i = at(0, 0); if (i < 0 || z > front[i] + room || z < back[i] - room) continue; const out = new Vector3(0, 0, front[i] + room - z);
      for (let d = CELL, found = false; d + room < out.length() && !found; d += CELL) for (const [sx, sy] of sides) { const j = at(sx * d, sy * d); if (j < 0 || z > front[j] || z < back[j]) { out.set(sx, sy, 0).multiplyScalar(d + room); found = true; break; } }
      return out.applyQuaternion(turn);
    }
    return null;
  }

  private buildShapes() {
    const out = {} as Record<ShapeName, HandShape>;
    const R = this.hands.R;
    for (const [k, v] of Object.entries(SHAPES) as [ShapeName, ShapeSpec][]) {
      const s = makeShape(v); out[k] = s;
      // 쥔 손가락이 있으면 5지는 그 가운데 마디 위를 덮는다
      const curled = [...v.fingers].flatMap((c, i) => (c === 'f' ? [i] : []));
      if ((v.thumb === 'cross' || v.thumb === 'tuck') && curled.length) {
        const i = curled.includes(1) ? 1 : curled.includes(2) ? 2 : 3; const { dirs } = fingerAxes(s, i, true); const F = R.fingers[i];
        const goal = F.base.clone().addScaledVector(v3.set(...dirs[0]), F.len[0]).addScaledVector(v3.set(...dirs[1]), F.len[1] * 0.62).add(v1.set(0.002, 0, 0.011));
        out[k] = this.solveThumb(s, goal, [0.5, 1.1, 1.1]);
      }
    }
    // 1지와 5지 끝을 맞댄 동그라미: 다른 손가락은 펴기 / 쥐기
    out.ring = this.touchThumb(makeShape({ fingers: 'rooo', thumb: 'front', spread: [0, 2, 7, 12], bend: { 0: [48, 52, 30] } }), [0]);
    out.pinch = this.touchThumb(makeShape({ fingers: 'rfff', thumb: 'front', bend: { 0: [50, 50, 28] } }), [0]);
    out.pinch12 = this.touchThumb(makeShape({ fingers: 'rrff', thumb: 'front', bend: { 0: [54, 44, 22], 1: [52, 46, 22] } }), [0, 1]);
    out.pinch2 = this.touchThumb(makeShape({ fingers: 'oroo', thumb: 'front', spread: [6, 0, 4, 8], bend: { 1: [52, 50, 28] } }), [1]);
    out.pinch123 = this.touchThumb(makeShape({ fingers: 'rrrf', thumb: 'front', spread: [-3, 0, -3, 0], bend: { 0: [56, 38, 20], 1: [52, 42, 20], 2: [54, 40, 20] } }), [0, 1, 2]);
    out.bunch = this.touchThumb(makeShape({ fingers: 'ssss', thumb: 'front', spread: [-6, 0, -6, -12], bend: { 0: [58, 26, 14], 1: [54, 32, 14], 2: [56, 30, 14], 3: [64, 20, 10] } }), [0, 1]);
    return out;
  }

  /** 5지 끝이 다른 손가락 끝에 닿게 */
  touchThumb(shape: HandShape, fingers: number[]): HandShape {
    const goal = new Vector3(); for (const i of fingers) goal.add(this.fingerPoint(this.hands.R, shape, i, 'pad', new Vector3()));
    return this.solveThumb(shape, goal.multiplyScalar(1 / fingers.length), [0.5, 0.75, 0.75]);
  }

  /** 5지 지문이 목표점에 닿도록 엄지 마디를 조금씩 돌려 맞춘다 (오른손 좌표) */
  private solveThumb(shape: HandShape, goal: Vector3, limit: readonly number[]): HandShape {
    const h = this.hands.R, s = shape.slice() as HandShape;
    const dirs = [0, 1, 2].map((i) => new Vector3(s[16 + i * 3], s[17 + i * 3], s[18 + i * 3])), start = dirs.map((d) => d.clone());
    const joint = (k: number) => { const p = h.thumb.base.clone(); for (let i = 0; i < k; i++) p.addScaledVector(dirs[i], h.thumb.len[i]); return p; };
    const pad = () => joint(3).addScaledVector(this.thumbPadNormal(dirs[2]), 0.0065).addScaledVector(dirs[2], -0.006);
    for (let it = 0; it < 60; it++) for (let k = 2; k >= 0; k--) {
      const j = joint(k); v1.copy(pad()).sub(j).normalize(); v2.copy(goal).sub(j).normalize();
      q1.setFromUnitVectors(v1, v2); q2.identity().slerp(q1, 0.5);
      for (let i = k; i < 3; i++) dirs[i].applyQuaternion(q2).normalize();
      const a = start[k].angleTo(dirs[k]); if (a > limit[k]) { v4.copy(dirs[k]); dirs[k].copy(start[k]).lerp(v4, limit[k] / a).normalize(); }
    }
    dirs.forEach((d, i) => s.set([d.x, d.y, d.z], 16 + i * 3));
    return s;
  }
  private thumbPadNormal(d: Vector3) { // 엄지 지문이 향하는 쪽: 대체로 새끼 쪽이면서 손바닥 앞
    return new Vector3(-0.82, -0.1, 0.35).addScaledVector(d, -new Vector3(-0.82, -0.1, 0.35).dot(d)).normalize();
  }

  // ── 손 위의 점 ─────────────────────────────────────────────────
  private fingerPoint(h: HandRig, s: HandShape, i: number, part: 'tip' | 'pad' | 'back' | 'mid' | 'side' | 'base', out: Vector3) {
    const { dirs, hinge } = fingerAxes(s, i, h.right); const F = h.fingers[i];
    out.copy(F.base); if (part === 'base') return out;
    if (part === 'mid' || part === 'side') {
      out.addScaledVector(v3.set(...dirs[0]), F.len[0]).addScaledVector(v3.set(...dirs[1]), F.len[1] * 0.4);
      const z = v4.crossVectors(v2.set(...hinge), v3.set(...dirs[1]));
      return part === 'mid' ? out.addScaledVector(z, 0.008) : out.addScaledVector(v2.set(...hinge), h.right ? 0.009 : -0.009);
    }
    for (let k = 0; k < 3; k++) out.addScaledVector(v3.set(...dirs[k]), F.len[k]);
    if (part === 'tip') return out;
    const z = v4.crossVectors(v2.set(...hinge), v3.set(...dirs[2]));
    return out.addScaledVector(v3.set(...dirs[2]), -0.008).addScaledVector(z, part === 'pad' ? 0.0065 : -0.0065);
  }
  private thumbDirs(h: HandRig, s: HandShape) { return [0, 1, 2].map((i) => new Vector3(s[16 + i * 3] * (h.right ? 1 : -1), s[17 + i * 3], s[18 + i * 3])); }

  /** 손목을 원점으로 한 손 좌표에서 점의 위치 */
  handPoint(side: Side, s: HandShape, name: HandPoint, out = new Vector3()): Vector3 {
    const h = this.hands[side], k = h.right ? 1 : -1; const b = (i: number) => h.fingers[i].base;
    const fp = (i: number, part: 'tip' | 'pad' | 'back' | 'mid' | 'side', o = out) => this.fingerPoint(h, s, i, part, o);
    const mean = (...p: Vector3[]) => { out.set(0, 0, 0); for (const q of p) out.add(q); return out.multiplyScalar(1 / p.length); };
    const N = () => new Vector3();
    switch (name) {
      case 'wrist': return out.set(0, 0, 0);
      case 'palm': return mean(b(0), b(1), b(2), b(3)).multiplyScalar(0.72).add(v1.set(0, 0, 0.017));
      case 'back': return mean(b(0), b(1), b(2), b(3)).multiplyScalar(0.7).add(v1.set(0, 0, -0.014));
      case 'heel': return out.set(0, b(1).y * 0.2, 0.02);
      case 'radial': return out.copy(b(0)).multiplyScalar(0.94).add(v1.set(0.014 * k, 0, 0.004));
      case 'ulnar': return out.copy(b(3)).multiplyScalar(0.72).add(v1.set(-0.014 * k, 0, 0.002));
      case 'knuckles': return mean(b(1), b(2)).add(v1.set(0, 0.004, -0.012));
      case 'fist': return mean(fp(0, 'mid', N()), fp(1, 'mid', N()), fp(2, 'mid', N()), fp(3, 'mid', N())).add(v1.set(0, 0, 0.004));
      case 'tips': return mean(fp(0, 'tip', N()), fp(1, 'tip', N()), fp(2, 'tip', N()), fp(3, 'tip', N()));
      case 'pads': return mean(fp(0, 'pad', N()), fp(1, 'pad', N()), fp(2, 'pad', N()), fp(3, 'pad', N()));
      case 'tipsBack': return mean(fp(0, 'back', N()), fp(1, 'back', N()), fp(2, 'back', N()), fp(3, 'back', N()));
      case '12tip': return mean(fp(0, 'tip', N()), fp(1, 'tip', N()));
      case '12pad': return mean(fp(0, 'pad', N()), fp(1, 'pad', N()));
      case '1side': return fp(0, 'side');
      case '4side': { fp(3, 'mid'); return out.add(v1.set(-0.009 * k, 0, -0.008)); }
      case '1mid': return fp(0, 'mid');
      case '5tip': case '5pad': case '5back': case '5side': case 'pinch': {
        const d = this.thumbDirs(h, s); out.copy(h.thumb.base); d.forEach((q, i) => out.addScaledVector(q, h.thumb.len[i]));
        if (name === '5tip') return out;
        if (name === 'pinch') return out.add(fp(0, 'tip', N())).multiplyScalar(0.5);
        const nrm = this.thumbPadNormal(new Vector3(d[2].x * k, d[2].y, d[2].z)); nrm.x *= k;
        if (name === '5side') return out.addScaledVector(d[2], -0.014).addScaledVector(v1.crossVectors(d[2], nrm), 0.008);
        return out.addScaledVector(d[2], -0.006).addScaledVector(nrm, name === '5pad' ? 0.0065 : -0.0075);
      }
    }
    const i = Number(name[0]) - 1, part = name.slice(1) as 'tip' | 'pad' | 'back';
    return fp(i, part);
  }

  // ── 자세 적용 ──────────────────────────────────────────────────
  reset() { for (const [o, q] of this.restLocal) o.quaternion.copy(q); this.root.updateWorldMatrix(true, true); }

  /** 몸통과 머리. 각도는 도 단위: [오른쪽으로 돌리기, 숙이기, 오른쪽으로 갸웃하기] */
  setTorso(head: readonly number[], body: readonly number[]) {
    const apply = (b: Bone, yaw: number, pitch: number, roll: number) => {
      b.quaternion.copy(this.restLocal.get(b)!); b.updateWorldMatrix(true, false);
      q1.setFromAxisAngle(v1.set(0, 1, 0), -yaw * DEG).multiply(q2.setFromAxisAngle(v1.set(1, 0, 0), pitch * DEG)).multiply(q3.setFromAxisAngle(v1.set(0, 0, 1), roll * DEG));
      setWorldQuat(b, q1.multiply(worldQ(b)));
    };
    apply(this.spine, body[0] * 0.5, body[1] * 0.5, body[2] * 0.5);
    apply(this.chest, body[0] * 0.5, body[1] * 0.5, body[2] * 0.5);
    apply(this.neck, head[0] * 0.4, head[1] * 0.4, head[2] * 0.4);
    apply(this.head, head[0] * 0.6, head[1] * 0.6, head[2] * 0.6);
    this.head.updateWorldMatrix(true, true);
    for (const s of this.shells) { s.bone.getWorldQuaternion(s.turn).multiply(s.restInv); s.back2rest.copy(s.turn).invert(); s.bone.getWorldPosition(s.pos); }
  }

  /** 몸의 기준점이 지금 있는 자리 */
  anchor(name: Anchor, out = new Vector3()): Vector3 {
    const a = this.anchors.get(name); if (!a) throw new Error(`알 수 없는 위치: ${name}`);
    if (!a.onHead) return out.copy(a.pos);
    this.head.getWorldQuaternion(q1).multiply(this.headRestInv); this.head.getWorldPosition(v1);
    return out.copy(a.pos).sub(this.headRestPos).applyQuaternion(q1).add(v1);
  }

  shoulderPosition(side: Side, out = new Vector3()) { return this.hands[side].arm.getWorldPosition(out); }
  armLength(side: Side) { const h = this.hands[side]; return h.upperLen + h.foreLen; }

  /** 팔꿈치 위치. swivel(도): 0이면 아래로, 90이면 바깥 옆으로 */
  elbow(side: Side, S: Vector3, T: Vector3, swivel: number, outE: Vector3, outHinge: Vector3) {
    const h = this.hands[side]; const D = v1.copy(T).sub(S); const d = clamp(D.length(), 0.06, (h.upperLen + h.foreLen) * 0.9995); D.normalize();
    const a = clamp((h.upperLen ** 2 - h.foreLen ** 2 + d * d) / (2 * d), -h.upperLen, h.upperLen), r = Math.sqrt(Math.max(0, h.upperLen ** 2 - a * a));
    const p = v2.copy(DOWN).addScaledVector(D, -DOWN.dot(D)); const near = p.length();
    if (near < 0.35) { v3.copy(BACK).addScaledVector(D, -BACK.dot(D)); p.lerp(v3, (0.35 - near) / 0.35); }
    p.normalize().applyAxisAngle(D, swivel * DEG * (h.right ? -1 : 1));
    outE.copy(S).addScaledVector(D, a).addScaledVector(p, r);
    outHinge.crossVectors(p, D).normalize();
    return d;
  }

  /** elbow()의 반대: 팔꿈치가 E 쪽에 있으려면 몇 도여야 하나. 팔이 거의 펴져 있으면 알 수 없다(null) */
  swivelOf(side: Side, S: Vector3, T: Vector3, E: Vector3): number | null {
    const D = new Vector3().copy(T).sub(S).normalize(), p = new Vector3().copy(DOWN).addScaledVector(D, -DOWN.dot(D)), near = p.length();
    if (near < 0.35) p.lerp(new Vector3().copy(BACK).addScaledVector(D, -BACK.dot(D)), (0.35 - near) / 0.35);
    const e = new Vector3().copy(E).sub(S); e.addScaledVector(D, -e.dot(D)); if (e.length() < 0.05) return null;
    return (Math.atan2(new Vector3().crossVectors(p, e).dot(D), p.dot(e)) / DEG) * (this.hands[side].right ? -1 : 1);
  }

  /** 아래팔 비틀림(도). 0=악수하는 손, +=손바닥이 위로, -=손바닥이 아래로 */
  private forearmTwist(h: HandRig, foreDir: Vector3, hinge: Vector3, palm: Vector3) {
    const k = h.right ? 1 : -1; const u = foreDir;
    const a = new Vector3().copy(hinge).multiplyScalar(-k).addScaledVector(u, hinge.dot(u) * k).normalize();
    const b = new Vector3().copy(palm).addScaledVector(u, -palm.dot(u));
    if (b.lengthSq() < 1e-6) return 0;
    b.normalize(); return (Math.atan2(new Vector3().crossVectors(a, b).dot(u), a.dot(b)) * k) / DEG;
  }

  /** 이 자세에서 손목과 팔꿈치가 얼마나 불편한지 */
  private strain(side: Side, S: Vector3, t: { pos: Vector3; quat: Quaternion }, swivel: number) {
    const h = this.hands[side], E = new Vector3(), H = new Vector3(); this.elbow(side, S, t.pos, swivel, E, H);
    const F = t.pos.clone().sub(E).normalize(), n = new Vector3(0, 0, 1).applyQuaternion(t.quat);
    const l = F.clone().applyQuaternion(t.quat.clone().invert());
    const bend = Math.atan2(l.z, l.y) / DEG, dev = (Math.asin(clamp(l.x, -1, 1)) / DEG) * (h.right ? -1 : 1), tw = this.forearmTwist(h, F, H, n);
    const over = (v: number, lo: number, hi: number) => (v < lo ? lo - v : v > hi ? v - hi : 0);
    const inside = Math.max(0, 0.17 - Math.abs(E.x)) * 100 * (E.z < 0.12 ? 1 : 0.25);
    const cross = (h.right ? E.x : -E.x) > -0.1 ? 40 : 0;
    // 아래팔이 몸통(타원기둥)을 뚫고 지나가지 않게
    let pierce = 0;
    for (const k of [0.3, 0.55, 0.8]) { const x = lerp(E.x, t.pos.x, k), y = lerp(E.y, t.pos.y, k), z = lerp(E.z, t.pos.z, k); if (y < 1.43) pierce += Math.max(0, 1 - (x / 0.175) ** 2 - ((z - 0.01) / 0.15) ** 2); }
    return over(swivel, -20, 56) ** 2 * 0.9 + over(bend, -70, 64) ** 2 * 1.2 + over(dev, -32, 20) ** 2 * 1.4 + over(tw, -110, 95) ** 2 * 1.2
      + bend ** 2 * 0.03 + dev ** 2 * 0.06 + (swivel - 24) ** 2 * 0.05 + inside ** 2 * 2 + cross ** 2 + pierce * 2600;
  }

  strainParts(side: Side, S: Vector3, t: { pos: Vector3; quat: Quaternion }, swivel: number) {
    const h = this.hands[side], E = new Vector3(), H = new Vector3(); this.elbow(side, S, t.pos, swivel, E, H);
    const F = t.pos.clone().sub(E).normalize(), n = new Vector3(0, 0, 1).applyQuaternion(t.quat), l = F.clone().applyQuaternion(t.quat.clone().invert());
    return { bend: Math.round(Math.atan2(l.z, l.y) / DEG), dev: Math.round((Math.asin(clamp(l.x, -1, 1)) / DEG) * (h.right ? -1 : 1)), twist: Math.round(this.forearmTwist(h, F, H, n)), cost: Math.round(this.strain(side, S, t, swivel)) };
  }

  /** 손목이 가장 편한 팔꿈치 각도 */
  comfortableSwivel(side: Side, t: { pos: Vector3; quat: Quaternion }) {
    const S = this.hands[side].shoulderPos; let best = 24, cost = Infinity;
    for (let a = -10; a <= 112; a += 4) { const c = this.strain(side, S, t, a); if (c < cost) { cost = c; best = a; } }
    return best;
  }

  applyArm(side: Side, t: HandTarget) {
    const h = this.hands[side];
    // 손이 어깨보다 높거나 멀면 어깨도 조금 따라간다
    h.shoulder.quaternion.copy(this.restLocal.get(h.shoulder)!); h.shoulder.updateWorldMatrix(true, true);
    h.arm.getWorldPosition(v3); const rise = clamp((t.pos.y - v3.y + 0.02) * 45, 0, 9), far = clamp((t.pos.distanceTo(v3) / (h.upperLen + h.foreLen) - 0.86) * 60, 0, 8);
    q1.setFromAxisAngle(v1.set(0, 0, 1), (h.right ? -1 : 1) * rise * DEG).premultiply(q2.setFromAxisAngle(v1.set(0, 1, 0), (h.right ? 1 : -1) * far * DEG));
    setWorldQuat(h.shoulder, q1.multiply(worldQ(h.shoulder))); h.shoulder.updateWorldMatrix(false, true);

    const S = h.arm.getWorldPosition(new Vector3()), E = new Vector3(), H = new Vector3();
    const d = this.elbow(side, S, t.pos, t.swivel, E, H);
    const W = v4.copy(t.pos).sub(S).normalize().multiplyScalar(d).add(S);
    setWorldQuat(h.arm, frame(v1.copy(E).sub(S), H, q1).multiply(h.armFrame).multiply(h.restArm)); h.arm.updateWorldMatrix(false, true);
    const F = frame(v1.copy(W).sub(E), H, new Quaternion()).multiply(h.foreFrame).multiply(h.restFore);
    const Hq = t.quat.clone().multiply(h.offset);
    // 손목 비틀림의 절반은 아래팔이 나눠 맡는다
    const rel = F.clone().invert().multiply(Hq).multiply(q2.copy(h.restRel).invert());
    const foreDir = new Vector3().copy(W).sub(E).normalize(), want = (this.forearmTwist(h, foreDir, H, new Vector3(0, 0, 1).applyQuaternion(t.quat)) - h.restTwist) * DEG * (h.right ? 1 : -1);
    let tw = twistAngle(rel, h.foreAxis); while (tw - want > Math.PI) tw -= 2 * Math.PI; while (tw - want < -Math.PI) tw += 2 * Math.PI;
    F.multiply(q2.setFromAxisAngle(h.foreAxis, tw * 0.55));
    setWorldQuat(h.fore, F); h.fore.updateWorldMatrix(false, true);
    setWorldQuat(h.hand, Hq); h.hand.updateWorldMatrix(false, true);
    this.applyFingers(h, t.shape, t.quat);
  }

  private applyFingers(h: HandRig, s: HandShape, Q: Quaternion) {
    for (let i = 0; i < 4; i++) {
      const { dirs, hinge } = fingerAxes(s, i, h.right); const F = h.fingers[i]; v2.set(...hinge);
      for (let k = 0; k < 3; k++) this.setSegment(F, k, v1.set(...dirs[k]), v2, Q);
    }
    this.thumbDirs(h, s).forEach((d, i) => this.setSegment(h.thumb, i, d, this.thumbHinge(d, h.right), Q));
  }
  /** 엄지 회전축: 지문이 손가락 쪽을 보도록 */
  private thumbHinge(d: Vector3, right: boolean) {
    const k = right ? 1 : -1, pad = this.thumbPadNormal(new Vector3(d.x * k, d.y, d.z)); pad.x *= k;
    return new Vector3().crossVectors(d, pad);
  }
  private setSegment(F: FingerRig, k: number, d: Vector3, hinge: Vector3, Q: Quaternion) {
    q1.copy(Q).multiply(frame(d, hinge, q2)).multiply(F.restFrame[k]).multiply(F.rest[k]);
    setWorldQuat(F.bones[k], q1); F.bones[k].updateWorldMatrix(false, true);
  }

  // ── 얼굴 ───────────────────────────────────────────────────────
  setFace(w: Readonly<Record<string, number>>) {
    for (const { mesh, map } of this.morphs) for (const [name, i] of map) mesh.morphTargetInfluences![i] = w[name] ?? 0;
  }
  get faceNames() { return [...new Set(this.morphs.flatMap((m) => [...m.map.keys()]))]; }
}

function setWorldQuat(o: Object3D, q: Quaternion) {
  const parent = o.parent!; const pq = parent.getWorldQuaternion(q3);
  o.quaternion.copy(pq.invert()).multiply(q);
}
