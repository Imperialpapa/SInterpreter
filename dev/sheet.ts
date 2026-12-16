// 손 모양과 동작을 한 장에 모아 보는 개발용 화면. 사전 설명과 하나씩 대조할 때 쓴다.
import { Quaternion, Vector3 } from 'three';
import { handQuat, toWorld, type SignVec } from '../src/engine/math';
import { Rig, type Anchor, type HandPoint, type Side } from '../src/engine/rig';
import type { ShapeName } from '../src/engine/handshape';
import { loadAvatar, Stage } from '../src/engine/stage';
import { applyAt, compile, sequence, type SignMotion } from '../src/engine/clip';
import { jamoMotion } from '../src/signs/fingerspell';
import { numberMotions } from '../src/signs/numbers';
import type { Unit } from '../src/text/types';
import { isCompound, LIBRARY } from '../src/signs/library';

interface Pose { shape: ShapeName; f: SignVec; n: SignVec; at: Anchor; off?: SignVec; point?: HandPoint; swivel?: number }
interface Cell { label: string; R?: Pose; L?: Pose; view?: Partial<Stage['view']>; face?: Record<string, number>; head?: number[] }

const canvas = document.createElement('canvas');
const stage = new Stage(canvas, { preserve: true });
const avatar = await loadAvatar(new URLSearchParams(location.search).get('avatar') === 'simple' ? 'simple' : 'woman'); stage.add(avatar);
const rig = new Rig(avatar);

function put(side: Side, p: Pose) {
  const quat = handQuat(toWorld(p.f), toWorld(p.n), new Quaternion()); const shape = rig.shapes[p.shape];
  const pos = rig.anchor(p.at, new Vector3()).add(toWorld(p.off ?? [0, 0, 0], 0.01)).sub(rig.handPoint(side, shape, p.point ?? 'palm').applyQuaternion(quat));
  rig.applyArm(side, { pos, quat, shape, swivel: p.swivel ?? 20 });
}
function snap(label: string, w: number, h: number, draw: () => void, view?: Partial<Stage['view']>) {
  draw(); stage.setView({ y: 1.375, height: 0.98, width: 0.9, turn: 0, ...view }); stage.resize(w * 2, h * 2); stage.render();
  const img = document.createElement('canvas'); img.width = w * 2; img.height = h * 2; img.getContext('2d')!.drawImage(canvas, 0, 0);
  const f = document.createElement('figure'), t = document.createElement('figcaption'); t.textContent = label; f.append(img, t); document.getElementById('g')!.append(f);
}
const grid = (cols: number, w: number) => { const g = document.getElementById('g')!; g.style.gridTemplateColumns = `repeat(${cols}, ${w}px)`; g.replaceChildren(); };
/** 동작 하나를 자세마다 한 장씩 */
function motionSheet(list: { label: string; motion: SignMotion }[], cols: number, w: number, h: number, view?: Partial<Stage['view']>) {
  grid(cols, w);
  for (const { label, motion } of list) {
    const tl = sequence(rig, [{ clip: compile(rig, motion) }]); const { start } = tl.spans[0]; const c = compile(rig, motion); const seen = new Set<string>();
    c.frames.forEach((f, i) => { const key = f.t.toFixed(3); if (seen.has(key)) return; seen.add(key); if (i && c.frames[i - 1].R === f.R && c.frames[i - 1].L === f.L) return; snap(`${label} ${f.t.toFixed(2)}s`, w, h, () => applyAt(rig, tl, start + f.t), view); });
  }
}
/** 수어마다 시간 간격을 고르게 n장씩 */
function signSheet(list: number[], n = 6, cols = 12, w = 155, h = 170, view?: Partial<Stage['view']>) {
  grid(cols, w); const todo = list.length ? list : Object.keys(LIBRARY).map(Number);
  for (const no of todo) {
    const m = LIBRARY[no]; if (!m || isCompound(m)) continue; const clip = compile(rig, m); const tl = sequence(rig, [{ clip }]); const { start, end } = tl.spans[0];
    for (let i = 0; i < n; i++) snap(`${no} ${((i / (n - 1)) * clip.duration).toFixed(2)}`, w, h, () => applyAt(rig, tl, start + ((end - start) * i) / (n - 1)), view);
  }
}
Object.assign(window, {
  compile, LIBRARY, sequence, applyAt,
  strains(no: number, frame = 0, side: Side = 'R') {
    const c = compile(rig, LIBRARY[no] as SignMotion), t = c.frames[frame][side]!, S = rig.hands[side].shoulderPos; const out: string[] = [`선택 ${t.swivel} 손목 ${t.pos.toArray().map((v) => v.toFixed(2))} 어깨 ${S.toArray().map((v) => v.toFixed(2))}`];
    for (let a = -10; a <= 112; a += 8) { const E = new Vector3(), H = new Vector3(); rig.elbow(side, S, t.pos, a, E, H); out.push(`${a}: ${JSON.stringify((rig as unknown as { strainParts: (...x: unknown[]) => unknown }).strainParts(side, S, t, a))} 팔꿈치 ${E.toArray().map((v) => v.toFixed(2))}`); }
    return out.join('\n');
  },
  rig, stage, motionSheet, signSheet,
  /** 수와 단위: [['3','시'], …] */
  numberSheet(list: [string, Unit?][], n = 4, cols = 12, w = 155, h = 170) {
    grid(cols, w);
    for (const [num, unit] of list) {
      const items = numberMotions(num, unit).map((m) => ({ clip: compile(rig, m) })), tl = sequence(rig, items), a = tl.spans[0].start, b = tl.spans[tl.spans.length - 1].end;
      for (let i = 0; i < n; i++) snap(`${num}${unit ?? ''} ${((i / (n - 1)) * (b - a)).toFixed(2)}`, w, h, () => applyAt(rig, tl, a + ((b - a) * i) / (n - 1)));
    }
  },
  jamoSheet: (list: string[], cols = 8, w = 200, h = 200) => motionSheet(list.map((c) => ({ label: c, motion: jamoMotion(c) })), cols, w, h, { y: 1.40, height: 0.5, width: 0.5 }),
  sheet(cells: Cell[], cols = 4, w = 300, h = 300) {
    const g = document.getElementById('g')!; g.style.gridTemplateColumns = `repeat(${cols}, ${w}px)`; g.replaceChildren();
    for (const c of cells) {
      rig.reset(); rig.setFace(c.face ?? {}); rig.setTorso(c.head ?? [0, 0, 0], [0, 0, 0]);
      for (const s of ['L', 'R'] as const) if (c[s]) put(s, c[s]!);
      stage.setView({ y: 1.375, height: 0.98, width: 0.9, turn: 0, ...c.view }); stage.resize(w * 2, h * 2); stage.render();
      const img = document.createElement('canvas'); img.width = w * 2; img.height = h * 2; img.getContext('2d')!.drawImage(canvas, 0, 0);
      const f = document.createElement('figure'), t = document.createElement('figcaption'); t.textContent = c.label; f.append(img, t); g.append(f);
    }
  },
  ready: true,
});
