import { Quaternion, Vector3 } from 'three';
import type { Clip, Frame } from '../engine/clip';
import { SHAPE_SIZE } from '../engine/handshape';
import type { HandTarget, Side } from '../engine/rig';

/** 녹화한 동작을 숫자 한 줄로 눌러 담은 것. 한 장면 = [때, 머리 3, 몸 3, 표정 k, 오른손 33, 왼손 33] */
export interface Packed { sides: '' | 'R' | 'L' | 'RL'; face: string[]; frames: number; data: Float32Array }
const HAND = 3 + 4 + 1 + SHAPE_SIZE;
const width = (p: Pick<Packed, 'sides' | 'face'>) => 7 + p.face.length + p.sides.length * HAND;

export function pack(clip: Clip): Packed {
  const sides = (['R', 'L'] as const).filter((s) => clip.frames.some((f) => f[s])).join('') as Packed['sides'], face = [...new Set(clip.frames.flatMap((f) => Object.keys(f.face)))].sort(), p: Packed = { sides, face, frames: clip.frames.length, data: new Float32Array(0) }, w = width(p);
  p.data = new Float32Array(w * clip.frames.length);
  clip.frames.forEach((f, i) => {
    const row = [f.t, ...f.head, ...f.body, ...face.map((k) => f.face[k] ?? 0)]; for (const s of sides as Iterable<Side>) { const h = f[s]!; row.push(h.pos.x, h.pos.y, h.pos.z, h.quat.x, h.quat.y, h.quat.z, h.quat.w, h.swivel, ...h.shape); }
    p.data.set(row, i * w);
  });
  return p;
}
export function unpack(p: Packed): Clip {
  const w = width(p), k = p.face.length, frames: Frame[] = [];
  for (let i = 0; i < p.frames; i++) {
    const r = p.data.subarray(i * w, (i + 1) * w), hand = (s: Side): HandTarget | null => { const j = p.sides.indexOf(s); if (j < 0) return null; const a = r.subarray(7 + k + j * HAND, 7 + k + (j + 1) * HAND); return { pos: new Vector3(a[0], a[1], a[2]), quat: new Quaternion(a[3], a[4], a[5], a[6]).normalize(), swivel: a[7], shape: a.slice(8) }; };
    frames.push({ t: r[0], head: [r[1], r[2], r[3]], body: [r[4], r[5], r[6]], face: Object.fromEntries(p.face.map((n, j) => [n, r[7 + j]])), R: hand('R'), L: hand('L') });
  }
  return { frames, duration: frames.length ? frames[frames.length - 1].t : 0, dense: true };
}

// ── 파일로 주고받기 ─────────────────────────────────────────────
export interface Sign {
  /** 낱말 열쇠 (compose.ts의 clipKey) */ key: string; word: string; no?: number;
  /** 녹화한 때 */ made: string; seconds: number;
  /** 농인이 맞다고 확인했나 */ checked: boolean; clip: Packed;
}
const FORMAT = 'sueoro-signs-1';
const to64 = (a: Float32Array) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const from64 = (s: string) => { const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); return new Float32Array(b.buffer, 0, b.byteLength >> 2); };
export const toFile = (signs: readonly Sign[]) => JSON.stringify({ format: FORMAT, signs: signs.map((s) => ({ ...s, clip: { ...s.clip, data: to64(s.clip.data) } })) });

/** 받은 파일을 하나씩 따져 보고 온전한 동작만 읽는다 */
export function fromFile(text: string): Sign[] {
  let file: { format?: unknown; signs?: unknown }; try { file = JSON.parse(text); } catch { throw new Error('동작 파일이 아닙니다.'); }
  if (file?.format !== FORMAT || !Array.isArray(file.signs)) throw new Error('동작 파일이 아닙니다.');
  const good = file.signs.flatMap((s): Sign[] => {
    try {
      const c = s.clip, clip: Packed = { sides: c.sides, face: c.face, frames: c.frames, data: from64(c.data) };
      const ok = typeof s.key === 'string' && s.key.length < 80 && typeof s.word === 'string' && s.word.length < 60 && ['R', 'L', 'RL'].includes(clip.sides) && Array.isArray(clip.face) && clip.face.length <= 60 && clip.face.every((n) => typeof n === 'string' && /^\w{1,40}$/.test(n))
        && Number.isInteger(clip.frames) && clip.frames > 1 && clip.frames <= 900 && clip.data.length === width(clip) * clip.frames && clip.data.every((v) => Number.isFinite(v) && Math.abs(v) < 1000);
      if (!ok) return []; return [{ key: s.key, word: s.word, no: Number.isInteger(s.no) ? s.no : undefined, made: String(s.made).slice(0, 30), seconds: clip.data[width(clip) * (clip.frames - 1)], checked: s.checked === true, clip }];
    } catch { return []; }
  });
  if (!good.length) throw new Error('이 파일에는 읽을 수 있는 동작이 없습니다.'); return good;
}
