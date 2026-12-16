// 처음에 나오는 아바타(src/assets/avatar/woman.glb)를 만듭니다. 그림 같은 아바타는 build-avatar-simple.mjs
//  - 얼굴·머리·목과 옷: Microsoft Rocketbox(MIT). 그림이 사진처럼 자세해서 사람 같다
//  - 뼈대와 팔·손: MakeHuman MPFB(CC0). 손의 면이 촘촘해서 수어가 또렷하다
// 두 사람 모형을 눈높이에 맞춰 겹치고, 옷 색과 피부색을 맞춘 뒤 휴대폰에서 쓸 수 있게 줄입니다.
// 사용법: npm i && npm run avatar
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { prune, weld, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(here, 'src'), OUT = process.env.OUT ?? path.join(here, '../src/assets/avatar');

/**
 * 만들 사람. wear: 옷을 빌려 오는 모형, scale: 뼈대의 얼굴 크기에 맞추는 배율
 * trunk: 몸통을 뼈대의 몸에 맞추는 표 [높이, 앞뒤 두께의 배율, 뒤로 당기는 거리]. 손이 옷에 묻히지 않게 한다
 * rest: 아무 표정도 짓지 않을 때의 얼굴(굳어 보이지 않게 옅은 미소), gain: 멀리서도 읽히도록 키우는 표정
 */
const PEOPLE = {
  woman: { face: ['Professions/Sports_Female_02', 'f013'], wear: ['Adults/Female_Adult_01', 'f001'], scale: 1.09, trunk: [[1.46, 1, 0], [1.38, 0.96, 0.007], [1.3, 0.92, 0.013], [1.2, 0.93, 0.021], [1.1, 0.87, 0.029], [1, 0.86, 0.037], [0.9, 0.84, 0.043], [0, 0.84, 0.043]], rest: { mouthSmile: 0.2, cheekSquint: 0.12, browOuterUp: 0.06 }, gain: { mouthSmile: 1.9, cheekSquint: 1.3, mouthFrown: 1.25, browDown: 1.35, noseSneer: 1.2 }, shirt: [27, 36, 55], shirtGrey: 0.5, trousers: [27, 30, 37], inner: [23, 27, 36] },
};

// ── 원본 받기 ───────────────────────────────────────────────────
const MPFB = 'https://raw.githubusercontent.com/met4citizen/TalkingHead/main/avatars/mpfb.glb';
const ZIP = 'https://github.com/ch-bas/rocketbox-threejs/releases/download/v0.1.4/rocketbox-threejs-mid.zip';
const TEXTURES = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars/';
async function need(name, get) { const f = path.join(SRC, name); if (!fs.existsSync(f)) { console.log('받는 중:', name); const data = await get(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); } return f; }
const download = async (url, range) => { const r = await fetch(url, range && { headers: { range: `bytes=${range[0]}-${range[1]}` } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return Buffer.from(await r.arrayBuffer()); };
/** 큰 묶음(107MB)에서 파일 하나만 받는다 */
async function fromZip(url, name) {
  const size = +(await fetch(url, { method: 'HEAD' })).headers.get('content-length'), tail = await download(url, [size - 65557, size - 1]), end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), at = tail.readUInt32LE(end + 16), list = await download(url, [at, at + tail.readUInt32LE(end + 12) - 1]);
  for (let p = 0; p < list.length;) {
    const n = list.readUInt16LE(p + 28), skip = n + list.readUInt16LE(p + 30) + list.readUInt16LE(p + 32), file = list.toString('utf8', p + 46, p + 46 + n);
    if (path.posix.basename(file) === name) { const len = list.readUInt32LE(p + 20), from = list.readUInt32LE(p + 42), b = await download(url, [from, from + len + 4096]), head = 30 + b.readUInt16LE(26) + b.readUInt16LE(28), body = b.subarray(head, head + len); return list.readUInt16LE(p + 10) ? zlib.inflateRawSync(body) : body; }
    p += 46 + skip;
  }
  throw new Error(`${name} 없음`);
}
/** 줄이지 않은 TGA 그림을 [RGB 또는 RGBA, 너비, 높이]로 */
function tga(b) {
  const w = b.readUInt16LE(12), h = b.readUInt16LE(14), c = b[16] / 8, flip = !(b[17] & 0x20), from = 18 + b[0], out = Buffer.alloc(w * h * c); if (b[2] !== 2) throw new Error('압축한 TGA는 읽지 못합니다');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = from + ((flip ? h - 1 - y : y) * w + x) * c, o = (y * w + x) * c; out[o] = b[i + 2]; out[o + 1] = b[i + 1]; out[o + 2] = b[i]; if (c === 4) out[o + 3] = b[i + 3]; }
  return { data: out, w, h, c };
}
const picture = async ([dir], name) => tga(fs.readFileSync(await need(`${name}.tga`, () => download(`${TEXTURES}${dir}/Textures/${name}.tga`))));
const raw = ({ data, w, h, c }) => sharp(data, { raw: { width: w, height: h, channels: c } });

// ── 계산 도구 ───────────────────────────────────────────────────
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v)), smooth = (v) => { const u = clamp(v); return u * u * (3 - 2 * u); };
const V = (a, i, n = 3) => Array.from(a.subarray(i * n, i * n + n));
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
/** 방향 a를 b로 돌리는 회전 */
function turner(a, b) { const u = unit(a), t = unit(b), k = cross(u, t), c = dot(u, t); return (v) => add(add(v.map((x) => x * c), cross(k, v)), k, dot(k, v) / (1 + c)); }
function closest(p, a, b, c) { // 세모 위의 가장 가까운 점 (Ericson 5.1.5). 세 꼭짓점의 몫
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [0, 1 - w, w]; }
  const n = 1 / (va + vb + vc); return [va * n, vb * n, vc * n];
}

// 면을 다루기 쉬운 꼴: { n, pos, nor, uv, bones: [[뼈 이름, 무게]…], morph: {표정: 움직임}, idx }
/** 피부가 입혀진 덩어리들을 쉬는 자세의 세계 좌표로 푼다 */
function unpack(doc) {
  return doc.getRoot().listNodes().filter((n) => n.getMesh() && n.getSkin()).flatMap((node) => {
    const joints = node.getSkin().listJoints(), bind = node.getSkin().getInverseBindMatrices(), M = joints.map((j, i) => mul(j.getWorldMatrix(), bind.getElement(i, []))), names = node.getMesh().getExtras().targetNames ?? [];
    return node.getMesh().listPrimitives().map((p) => {
      const A = (k) => p.getAttribute(k), n = A('POSITION').getCount(), m = { name: p.getMaterial().getName(), n, pos: new Float64Array(n * 3), nor: new Float64Array(n * 3), uv: new Float64Array(n * 2), bones: [], morph: {}, idx: Array.from(p.getIndices().getArray()) }, e = [], j = [], w = [], T = p.listTargets(); T.forEach((_, k) => { m.morph[names[k]] = new Float64Array(n * 3); });
      for (let i = 0; i < n; i++) {
        A('JOINTS_0').getElement(i, j); A('WEIGHTS_0').getElement(i, w); const s = w[0] + w[1] + w[2] + w[3] || 1, q = new Array(16).fill(0); for (let k = 0; k < 4; k++) if (w[k]) for (let c = 0; c < 16; c++) q[c] += (M[j[k]][c] * w[k]) / s;
        const to = (v, t) => [0, 1, 2].map((r) => q[r] * v[0] + q[4 + r] * v[1] + q[8 + r] * v[2] + t * q[12 + r]);
        m.pos.set(to(A('POSITION').getElement(i, e), 1), i * 3); m.nor.set(unit(to(A('NORMAL').getElement(i, e), 0)), i * 3); m.uv.set(A('TEXCOORD_0').getElement(i, e).slice(0, 2), i * 2); T.forEach((t, k) => m.morph[names[k]].set(to(t.getAttribute('POSITION').getElement(i, e), 0), i * 3));
        m.bones.push([0, 1, 2, 3].filter((k) => w[k]).map((k) => [joints[j[k]].getName(), w[k] / s]));
      }
      return m;
    });
  });
}
const place = (m, i) => V(m.pos, i).map((v) => Math.round(v * 2e4)).join();
/** 자리가 같은 점은 같은 번호로 */
function welded(m) { const key = new Map(), id = new Int32Array(m.n); for (let i = 0; i < m.n; i++) { const k = place(m, i); if (!key.has(k)) key.set(k, key.size); id[i] = key.get(k); } return { id, count: key.size }; }
/** 이어진 덩어리마다 점 번호. 큰 것부터 */
function pieces(m) {
  const { id, count } = welded(m), up = Array.from({ length: count }, (_, i) => i), f = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; }; for (let i = 0; i < m.idx.length; i += 3) { const a = f(id[m.idx[i]]); up[f(id[m.idx[i + 1]])] = a; up[f(id[m.idx[i + 2]])] = f(a); }
  const g = new Map(); for (let i = 0; i < m.n; i++) { const r = f(id[i]); if (!g.has(r)) g.set(r, new Set()); g.get(r).add(i); } return [...g.values()].sort((a, b) => b.size - a.size);
}
/** 고른 세모만 남긴 새 덩어리 */
function only(m, ok) {
  const re = new Map(), order = [], idx = []; for (let i = 0; i < m.idx.length; i += 3) { const t = m.idx.slice(i, i + 3); if (ok(...t)) for (const v of t) { if (!re.has(v)) { re.set(v, order.length); order.push(v); } idx.push(re.get(v)); } }
  const pick = (a, k) => Float64Array.from(order.flatMap((v) => V(a, v, k))); return { name: m.name, n: order.length, pos: pick(m.pos, 3), nor: pick(m.nor, 3), uv: pick(m.uv, 2), bones: order.map((v) => m.bones[v]), morph: Object.fromEntries(Object.entries(m.morph).map(([k, a]) => [k, pick(a, 3)])), idx };
}
function join(a, b) { const cat = (x, y) => { const o = new Float64Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; }; return { name: a.name, n: a.n + b.n, pos: cat(a.pos, b.pos), nor: cat(a.nor, b.nor), uv: cat(a.uv, b.uv), bones: [...a.bones, ...b.bones], morph: Object.fromEntries(Object.entries(a.morph).map(([k, v]) => [k, cat(v, b.morph[k] ?? new Float64Array(b.n * 3))])), idx: [...a.idx, ...b.idx.map((v) => v + a.n)] }; }
/** 살의 끝을 옷 밑으로 늘린다. 윤곽이 파인 자리로 옷 안쪽이 보이지 않게 */
function tucked(m, ok, far = 0.024, deep = 0.01) {
  const { id, count } = welded(m), edges = new Map(), out = Array.from({ length: count }, () => [0, 0, 0]), at = new Map(), face = (t) => unit(cross(sub(V(m.pos, t[1]), V(m.pos, t[0])), sub(V(m.pos, t[2]), V(m.pos, t[0]))));
  for (let i = 0; i < m.idx.length; i += 3) { const t = m.idx.slice(i, i + 3); for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], key = [id[a], id[b]].sort((x, y) => x - y).join(); if (id[a] !== id[b]) edges.set(key, edges.has(key) ? null : [a, b, t]); } }
  const open = [...edges.values()].filter((e) => e && [e[0], e[1]].every((v) => ok(V(m.pos, v)))); for (const [a, b, t] of open) { const d = unit(cross(sub(V(m.pos, b), V(m.pos, a)), face(t))); for (const v of [a, b]) out[id[v]] = add(out[id[v]], d); }
  const pos = [...m.pos], nor = [...m.nor], uv = [...m.uv], bones = [...m.bones], idx = [...m.idx], from = []; let n = m.n;
  const edge = (v) => { if (!at.has(id[v])) { pos.push(...add(add(V(m.pos, v), unit(out[id[v]]), far), V(m.nor, v), -deep)); nor.push(...V(m.nor, v)); uv.push(...V(m.uv, v, 2)); bones.push(m.bones[v]); from.push(v); at.set(id[v], n++); } return at.get(id[v]); };
  for (const [a, b] of open) { const x = edge(a), y = edge(b); idx.push(b, a, x, b, x, y); }
  return { ...m, n, pos: Float64Array.from(pos), nor: Float64Array.from(nor), uv: Float64Array.from(uv), bones, idx, morph: Object.fromEntries(Object.entries(m.morph).map(([k, a]) => [k, Float64Array.from([...a, ...from.flatMap((v) => V(a, v))])])) };
}
/** 세모 하나를 넷으로 나누며 둥글린다 (Phong tessellation). 각진 모서리는 그대로 둔다 */
function rounded(m, strength = 0.75) {
  const { id, count } = welded(m), sum = Array.from({ length: count }, () => [0, 0, 0]), hard = new Uint8Array(count), N = (i) => V(m.nor, i); for (let i = 0; i < m.n; i++) sum[id[i]] = add(sum[id[i]], N(i)); const mean = sum.map(unit); for (let i = 0; i < m.n; i++) if (dot(mean[id[i]], N(i)) < 0.86) hard[id[i]] = 1;
  const pos = [], nor = [], uv = [], bones = [], morph = Object.keys(m.morph), moved = morph.map(() => []), made = new Map(); let n = m.n;
  const half = (a, b) => {
    const key = a < b ? a * 1e6 + b : b * 1e6 + a; if (made.has(key)) return made.get(key);
    const A = V(m.pos, a), B = V(m.pos, b), mid = add(A, B).map((v) => v / 2), on = (p, i) => (hard[id[i]] ? mid : add(mid, mean[id[i]], -dot(sub(mid, p), mean[id[i]]))), c = add(on(A, a), on(B, b)).map((v) => v / 2), w = new Map(); for (const v of [a, b]) for (const [k, x] of m.bones[v]) w.set(k, (w.get(k) ?? 0) + x / 2);
    pos.push(...add(mid.map((v) => v * (1 - strength)), c, strength)); nor.push(...unit(add(N(a), N(b)))); uv.push((m.uv[a * 2] + m.uv[b * 2]) / 2, (m.uv[a * 2 + 1] + m.uv[b * 2 + 1]) / 2); bones.push([...w]); morph.forEach((k, i) => moved[i].push(...add(V(m.morph[k], a), V(m.morph[k], b)).map((v) => v / 2))); made.set(key, n); return n++;
  };
  const idx = []; for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = m.idx.slice(i, i + 3), x = half(a, b), y = half(b, c), z = half(c, a); idx.push(a, x, z, x, b, y, z, y, c, x, y, z); }
  const cat = (x, y) => { const o = new Float64Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; }; return { ...m, n, pos: cat(m.pos, pos), nor: cat(m.nor, nor), uv: cat(m.uv, uv), bones: [...m.bones, ...bones], morph: Object.fromEntries(morph.map((k, i) => [k, cat(m.morph[k], moved[i])])), idx };
}
/** 면에서 가장 가까운 곳: 거리, 자리, 그림 좌표 */
function nearest(m, p) { let best = { d: Infinity }; for (let i = 0; i < m.idx.length; i += 3) { const t = m.idx.slice(i, i + 3), q = t.map((v) => V(m.pos, v)), w = closest(p, ...q), at = [0, 1, 2].map((k) => w[0] * q[0][k] + w[1] * q[1][k] + w[2] * q[2][k]), d = len(sub(at, p)); if (d < best.d) best = { d, at, uv: [0, 1].map((k) => w[0] * m.uv[t[0] * 2 + k] + w[1] * m.uv[t[1] * 2 + k] + w[2] * m.uv[t[2] * 2 + k]) }; } return best; }

// ── 색 ──────────────────────────────────────────────────────────
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const toLab = (r, g, b) => { const [R, G, B] = [r, g, b].map((v) => lin(v / 255)), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
const fromLab = (L, a, b) => { const y = (L + 16) / 116, f = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787), X = f(y + a / 500) * 0.95047, Y = f(y), Z = f(y - b / 200) * 1.08883; return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) => Math.round(clamp(gam(clamp(v))) * 255)); };
/** 사진의 살색은 조명 때문에 붉고 어둡다. 낮빛 아래의 살색으로 */
const daylight = ([L, a, b]) => [L + 7 * smooth(L / 45) * (1 - smooth((L - 70) / 30)), a * 0.87 - 0.6, b * 0.82 - 1];
const isSkin = (r, g, b) => r > 95 && r > g * 1.1 && g > b * 1.04 && r - b > 34;
/** 흐리게. 8비트로 하면 계단이 져서 주름 대신 줄무늬가 생긴다 */
function blurred(a, size, sigma) {
  const r = Math.ceil(sigma * 2.5), g = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), all = g.reduce((x, y) => x + y, 0), pass = (from, dx, dy) => { const o = new Float32Array(from.length); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let v = 0; for (let k = -r; k <= r; k++) v += g[k + r] * from[clamp(y + k * dy, 0, size - 1) * size + clamp(x + k * dx, 0, size - 1)]; o[y * size + x] = v / all; } return o; }; return pass(pass(a, 1, 0), 0, 1);
}
/** 면 위의 자리마다 그림에서 해당하는 점을 찾아 준다. 조각의 가장자리에 옆 색이 배어 나오지 않게 over점만큼 넓게 */
function onPicture(m, size, ok, paint, over = 14) {
  for (let i = 0; i < m.idx.length; i += 3) {
    const t = m.idx.slice(i, i + 3); if (!t.some((v) => ok(V(m.pos, v)))) continue; const [a, b, c] = t.map((v) => V(m.uv, v, 2).map((x) => x * size)), P = t.map((v) => V(m.pos, v)), den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-6) continue;
    const lo = [0, 1].map((k) => Math.max(0, Math.floor(Math.min(a[k], b[k], c[k])) - over)), hi = [0, 1].map((k) => Math.min(size - 1, Math.ceil(Math.max(a[k], b[k], c[k])) + over)), pad = Math.min(1, over / Math.sqrt(Math.abs(den)));
    for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) { const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den, w = 1 - u - v; if (u > -pad && v > -pad && w > -pad) paint(y * size + x, [0, 1, 2].map((k) => u * P[0][k] + v * P[1][k] + w * P[2][k])); }
  }
}
const webp = (image, q) => image.webp({ quality: q, effort: 6 }).toBuffer();

// ── 만들기 ──────────────────────────────────────────────────────
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const mpfb = await need('mpfb.glb', () => download(MPFB)), model = async ([dir]) => { const f = `${path.basename(dir)}.mid.glb`; return io.read(await need(f, () => fromZip(ZIP, f))); };
const LR = ['Left', 'Right'], where = (doc, n) => { const m = doc.getRoot().listNodes().find((x) => x.getName() === n).getWorldMatrix(); return [m[12], m[13], m[14]]; };

async function build(name, who) {
  const doc = await io.read(mpfb), root = doc.getRoot(), buffer = root.listBuffers()[0], skin = root.listSkins()[0], bones = skin.listJoints().map((j) => j.getName()), own = unpack(doc).find((m) => /body/.test(m.name));
  const [faceDoc, wearDoc] = [await model(who.face), await model(who.wear)], F = unpack(faceDoc), W = unpack(wearDoc), head = F.find((m) => /_head$/.test(m.name)), strands = F.find((m) => /opacity/.test(m.name)), wearHead = W.find((m) => /_head$/.test(m.name)), wear = W.find((m) => /_body$/.test(m.name));

  // 눈높이에 맞춰 겹친다. 뼈대의 두 눈은 높이 1.6515m
  const eye = where(faceDoc, 'Bip01 LEye'), k = who.scale, fit = (p) => [p[0] * k, (p[1] - eye[1]) * k + 1.6515, (p[2] - eye[2] - 0.0156) * k + 0.1445];
  const side = (b) => (/ L /.test(b) ? 'Left' : 'Right'), BONE = (b) => (/ Neck$/.test(b) ? 'Neck' : / Spine2$/.test(b) ? 'Spine2' : / Spine1$/.test(b) ? 'Spine1' : / Spine$/.test(b) ? 'Spine' : / Pelvis$/.test(b) ? 'Hips' : /Clavicle/.test(b) ? `${side(b)}Shoulder` : /UpperArm|Forearm|Hand|Finger/.test(b) ? `${side(b)}Arm` : /Thigh|Calf|Foot|Toe/.test(b) ? `${side(b)}UpLeg` : 'Head');
  for (const m of [head, strands, wearHead, wear]) { for (let i = 0; i < m.n; i++) { m.pos.set(fit(V(m.pos, i)), i * 3); const w = new Map(); for (const [b, x] of m.bones[i]) w.set(BONE(b), (w.get(BONE(b)) ?? 0) + x); m.bones[i] = [...w]; } for (const a of Object.values(m.morph)) for (let i = 0; i < a.length; i++) a[i] *= k; m.morph = Object.fromEntries(Object.entries(m.morph).flatMap(([n, a]) => { const r = /^AK_\d+_(.)(.+)$/.exec(n); return r ? [[r[1].toLowerCase() + r[2], a]] : []; })); for (const [n, a] of Object.entries(m.morph)) { const kind = n.replace(/(Left|Right)$/, ''), g = who.gain[kind] ?? 1, w = who.rest[kind] ?? 0; for (let i = 0; i < a.length; i++) { a[i] *= g; m.pos[i] += a[i] * w; } } }

  for (const m of [head, strands, wearHead, wear]) for (let i = 0; i < m.n; i++) {
    const [x, y, z] = V(m.pos, i), j = who.trunk.findIndex((t) => y >= t[0]), b = who.trunk[j < 0 ? who.trunk.length - 1 : j], a = who.trunk[Math.max(0, j - 1)], u = j > 0 ? (a[0] - y) / (a[0] - b[0]) : 1, [size, back] = [1, 2].map((q) => a[q] + (b[q] - a[q]) * u); if (!j) continue;
    const free = 1 - m.bones[i].reduce((s, [n, w]) => s + (/Arm$/.test(n) ? w : 0), 0); m.pos.set([x, y, z + (0.05 + (z - 0.05) * size - back - z) * free], i * 3);
  }
  for (let i = 0; i < wear.n; i++) { // 들린 옷깃을 가슴에 눕힌다. 목과 가슴에서 하는 동작이 옷깃에 묻히지 않게
    const [x, y, z] = V(wear.pos, i), chest = 0.114 - 0.6 * (Math.min(1.45, y) - 1.4) - 1.5 * x * x, free = 1 - wear.bones[i].reduce((s, [n, w]) => s + (/Arm$/.test(n) ? w : 0), 0); if (z > chest && y > 1.34) wear.pos[i * 3 + 2] = chest + (z - chest) * (1 - 0.62 * smooth((y - 1.34) / 0.05) * free);
  }

  // ── 소매: 팔 뼈의 방향에 맞춰 돌린다 ──
  const along = (p, s = p[0] > 0 ? 'Left' : 'Right') => dot(sub(p, arm[s].to), arm[s].axis) / arm[s].len, isSleeve = (i, s) => (wear.bones[i].find(([b]) => b === `${s}Arm`)?.[1] ?? 0) > 0.9 && !isSkin(...pixel(...V(wear.uv, i, 2)));
  const wearColor = await picture(who.wear, `${who.wear[1]}_body_color`), pixel = (u, v) => { const { data, w, h, c } = wearColor, i = (clamp(Math.round(v * h), 0, h - 1) * w + clamp(Math.round(u * w), 0, w - 1)) * c; return [data[i], data[i + 1], data[i + 2]]; };
  const arm = Object.fromEntries(LR.map((s) => { const a = fit(where(wearDoc, `Bip01 ${s[0]} UpperArm`)), b = fit(where(wearDoc, `Bip01 ${s[0]} Forearm`)), c = where(doc, `${s}Arm`), d = where(doc, `${s}ForeArm`); return [s, { from: a, to: c, axis: unit(sub(d, c)), len: len(sub(d, c)), turn: turner(sub(b, a), sub(d, c)) }]; }));
  for (let i = 0; i < wear.n; i++) { const p = V(wear.pos, i), n = V(wear.nor, i), w = Object.fromEntries(LR.map((s) => [s, wear.bones[i].find(([b]) => b === `${s}Arm`)?.[1] ?? 0])), rest = 1 - w.Left - w.Right; let q = p.map((v) => v * rest), m = n.map((v) => v * rest); for (const s of LR) if (w[s]) { q = add(q, add(arm[s].turn(sub(p, arm[s].from)), arm[s].to), w[s]); m = add(m, arm[s].turn(n), w[s]); } wear.pos.set(q, i * 3); wear.nor.set(unit(m), i * 3); }

  for (let i = 0; i < wear.n; i++) for (const s of LR) if (isSleeve(i, s)) { const p = V(wear.pos, i), t = along(p, s), on = add(arm[s].to, arm[s].axis, t * arm[s].len); wear.pos.set(add(on, sub(p, on), 1 - 0.13 * smooth((t - 0.05) / 0.35)), i * 3); } // 부푼 소매를 줄인다
  { // 걷은 소매가 팔꿈치를 덮으면 팔을 굽힐 때 파고든다. 팔꿈치 위에서 끝나게 줄인다
    const reach = Math.max(...LR.map((s) => { let far = 0; for (let i = 0; i < wear.n; i++) if (isSleeve(i, s)) far = Math.max(far, along(V(wear.pos, i), s)); return far; })), from = 0.3, f = Math.min(1, (0.86 - from) / (reach - from));
    for (const s of LR) for (let i = 0; i < wear.n; i++) { const p = V(wear.pos, i), t = along(p, s); if (Math.abs(p[0]) > 0.2 && Math.sign(p[0]) === Math.sign(arm[s].to[0]) && t > from && t < reach + 0.01) wear.pos.set(add(p, arm[s].axis, (from + (t - from) * f - t) * arm[s].len), i * 3); }
  }

  // ── 옷과 살 나누기 ──
  const skinTri = (a, b, c) => { const t = [a, b, c].map((v) => V(wear.uv, v, 2)), m = [0, 1].map((q) => (t[0][q] + t[1][q] + t[2][q]) / 3); return [m, ...t.map((p) => p.map((v, q) => (v + m[q] * 2) / 3))].filter((p) => isSkin(...pixel(...p))).length >= 3; };
  const armless = (...t) => t.every((v) => Math.abs(wear.pos[v * 3]) < 0.2 || along(V(wear.pos, v)) < 0.9);
  const cloth = only(wear, (...t) => armless(...t) && !skinTri(...t)), patch = only(wear, (...t) => skinTri(...t) && t.every((v) => Math.abs(wear.pos[v * 3]) < 0.12 && wear.pos[v * 3 + 1] > 1.2));
  const cuff = Math.max(...LR.map((s) => { let far = 0; for (let i = 0; i < cloth.n; i++) if ((cloth.bones[i].find(([b]) => b === `${s}Arm`)?.[1] ?? 0) > 0.9) far = Math.max(far, along(V(cloth.pos, i), s)); return far; }));

  // ── 얼굴: 옷깃 밖으로 나가는 살은 옷깃 선까지 당기고, 옷 사진에 있던 가슴 살을 잇는다 ──
  const groups = pieces(head), body = groups[0], balls = groups.slice(1), neck = only(wearHead, (...t) => t.every((v) => wearHead.pos[v * 3 + 1] < 1.56)), out = new Uint8Array(head.n);
  for (const i of body) { const p = V(head.pos, i); if (p[1] > 1.535) continue; const q = nearest(neck, p); if (q.d > 0.0015 && q.d < 0.09) { if (p[1] < 1.5) { head.pos.set(q.at, i * 3); head.uv.set(q.uv, i * 2); } out[i] = q.d > 0.004 ? 1 : 0; } }
  const face = only(head, (...t) => body.has(t[0]) && !(t.every((v) => out[v] && head.pos[v * 3 + 1] < 1.5))), eyes = only(head, (a) => balls.some((b) => b.has(a)));
  const lashSet = pieces(strands).filter((g) => [...g].some((v) => Math.abs(strands.pos[v * 3 + 1] - 1.6515) < 0.016 && strands.pos[v * 3 + 2] > 0.11)), height = (g) => [...g].reduce((s, v) => s + strands.pos[v * 3 + 1], 0) / g.size, upper = lashSet.filter((g) => height(g) > 1.6515), lashes = only(strands, (a) => upper.some((g) => g.has(a))) /* 아래 속눈썹은 작은 화면에서 얼룩처럼 보여 뺀다 */, hair = only(strands, (a) => !lashSet.some((g) => g.has(a)));

  // ── 팔과 손: 소매 속에 숨는 부분은 빼고, 소매에 닿지 않게 가늘게 ──
  const onArm = (v) => /Arm|Hand/.test(own.bones[v].reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
  const arms = only(own, (...t) => t.every((v) => onArm(v) && Math.abs(own.pos[v * 3]) > 0.2 && along(V(own.pos, v)) > cuff - 0.3)); arms.morph = {};
  for (let i = 0; i < arms.n; i++) { const p = V(arms.pos, i), s = p[0] > 0 ? 'Left' : 'Right', t = along(p), on = add(arm[s].to, arm[s].axis, t * arm[s].len); arms.pos.set(add(on, sub(p, on), 1 - 0.22 * smooth((cuff - 0.02 - t) / 0.08)), i * 3); }
  console.log(`${name}: 소매 끝 ${(cuff * 100).toFixed(0)}%, 얼굴 세모 ${face.idx.length / 3}, 옷 ${cloth.idx.length / 3}, 가슴 살 ${patch.idx.length / 3}, 팔과 손 ${arms.idx.length / 3}`);

  // ── 그림: 얼굴 ──
  const faceColor = await picture(who.face, `${who.face[1]}_head_color`), ownBody = await picture(who.face, `${who.face[1]}_body_color`), size = faceColor.w; let tone = [0, 0, 0], count = 0;
  for (let y = 0.33; y < 0.5; y += 0.004) for (let x = 0.04; x < 0.3; x += 0.004) { const i = (Math.round(y * size) * size + Math.round(x * size)) * 3, c = [0, 1, 2].map((q) => ownBody.data[i + q]); if (isSkin(...c)) { tone = add(tone, toLab(...c)); count++; } } tone = tone.map((v) => v / count);
  // 가슴 살 조각은 얼굴 그림의 빈 자리(왼쪽 위 구석)로 옮겨 그린다
  const box = [0, 1].map((q) => { const v = Array.from({ length: patch.n }, (_, i) => patch.uv[i * 2 + q]); return [Math.min(...v) - 0.012, Math.max(...v) + 0.012]; }), free = [0.004, 0.004], shrink = 0.62; for (let y = 0; y < (box[1][1] - box[1][0]) * shrink * size; y++) for (let x = 0; x < (box[0][1] - box[0][0]) * shrink * size; x++) { const i = (Math.round(box[1][0] * size + y / shrink) * size + Math.round(box[0][0] * size + x / shrink)) * 3, o = ((Math.round(free[1] * size) + y) * size + Math.round(free[0] * size) + x) * 3; for (let q = 0; q < 3; q++) faceColor.data[o + q] = ownBody.data[i + q]; }
  for (let i = 0; i < patch.n; i++) for (let q = 0; q < 2; q++) patch.uv[i * 2 + q] = free[q] + (patch.uv[i * 2 + q] - box[q][0]) * shrink;
  { // 사진에 박힌 그늘을 덜어 낸다. 그늘은 화면에서 빛이 다시 만든다
    const d = faceColor.data, n = size * size, l = new Float32Array(n), on = new Float32Array(n), lab = []; let mean = 0, count = 0;
    for (let i = 0; i < n; i++) if (isSkin(d[i * 3], d[i * 3 + 1], d[i * 3 + 2])) { const c = (lab[i] = toLab(d[i * 3], d[i * 3 + 1], d[i * 3 + 2])); l[i] = c[0]; on[i] = 1; mean += c[0]; count++; } mean /= count;
    const wide = blurred(l, size, 34), part = blurred(on, size, 34); for (let i = 0; i < n; i++) if (on[i]) { const [L, a, b] = lab[i]; d.set(fromLab(...daylight([L + (mean - wide[i] / part[i]) * 0.35, a, b])), i * 3); }
  }
  const n2 = size * size, gloss = await picture(who.face, `${who.face[1]}_head_specular`), shine = Buffer.alloc(gloss.data.length); for (let i = 0; i < shine.length; i += 3) { const p = i / 3, mouth = p % size < size * 0.2 && p > n2 * 0.615, hairy = Math.max(faceColor.data[i], faceColor.data[i + 1], faceColor.data[i + 2]) < 64; shine[i] = mouth ? 50 : hairy ? 190 : 255; shine[i + 1] = mouth || hairy ? 205 : Math.round(255 * clamp(0.74 - 1.05 * (gloss.data[i + 1] / 255), 0.34, 0.74)); } // 빨강: 빛이 덜 드는 입안과 머리카락, 초록: 거칠기

  // 가슴에는 어두운 옷을 받쳐 입은 것으로 그린다. 손이 지나갈 때 살색과 섞이지 않는다
  const done = new Float32Array(size * size), low = ([, y]) => y < 1.47; onPicture(join(face, patch), size, low, (i, [x, y]) => {
    const d = 1.421 + 0.03 * Math.min(1, (x / 0.07) ** 2) - y, a = smooth(d / 0.0016); if (a <= done[i]) return; const rest = (a - done[i]) / (1 - done[i]), hem = 1 + 0.3 * smooth((0.011 - d) / 0.001) - 0.45 * Math.max(0, 1 - Math.abs(d - 0.0115) / 0.0012); done[i] = a;
    for (let q = 0; q < 3; q++) faceColor.data[i * 3 + q] = Math.round(faceColor.data[i * 3 + q] * (1 - rest) + who.inner[q] * hem * rest); shine[i * 3 + 1] = Math.round(shine[i * 3 + 1] * (1 - rest) + 235 * rest);
  });

  // ── 그림: 팔과 손만 오려 모으고 얼굴과 같은 살색으로 ──
  const sheet = root.listTextures().find((t) => /female_diffuse2/.test(t.getName())), S = 1024, cut = [[0, 0.098, 0.2, 0.155], [0.56, 0.098, 0.2, 0.155], [0.355, 0.79, 0.205, 0.205], [0.563, 0.79, 0.205, 0.205]], spot = [[0, 0], [0.5, 0], [0, 0.42], [0.5, 0.42]], grow = [2.45, 2.45, 2.42, 2.42], full = 2048, atlas = Buffer.alloc(S * S * 3);
  const flat = await sharp(Buffer.from(sheet.getImage())).removeAlpha().resize(full, full).raw().toBuffer(); const layers = []; for (const [i, [x, y, w, h]] of cut.entries()) { const px = [x, y, w, h].map((v) => Math.round(v * full)); layers.push({ input: await sharp(flat, { raw: { width: full, height: full, channels: 3 } }).extract({ left: px[0], top: px[1], width: px[2], height: px[3] }).resize(Math.round(px[2] * grow[i] * S / full), Math.round(px[3] * grow[i] * S / full), { kernel: 'lanczos3' }).png().toBuffer(), left: Math.round(spot[i][0] * S), top: Math.round(spot[i][1] * S) }); }
  (await sharp(await sharp({ create: { width: S, height: S, channels: 3, background: '#c79a80' } }).composite(layers).png().toBuffer()).removeAlpha().raw().toBuffer()).copy(atlas);
  for (let i = 0; i < arms.n; i++) { const [u, v] = V(arms.uv, i, 2), c = cut.findIndex(([x, y, w, h]) => u >= x - 1e-3 && u <= x + w + 1e-3 && v >= y - 1e-3 && v <= y + h + 1e-3); if (c < 0) throw new Error(`팔 그림 밖의 점 ${u} ${v}`); arms.uv.set([spot[c][0] + (u - cut[c][0]) * grow[c], spot[c][1] + (v - cut[c][1]) * grow[c]], i * 2); }
  const L = new Float32Array(S * S), ab = new Float32Array(S * S * 2); let mean = [0, 0, 0]; for (let i = 0; i < S * S; i++) { const c = toLab(atlas[i * 3], atlas[i * 3 + 1], atlas[i * 3 + 2]); L[i] = c[0]; ab.set([c[1], c[2]], i * 2); } let used = 0; const step = (t) => { const p = V(arms.uv, t, 2); return Math.min(S - 1, Math.floor(p[1] * S)) * S + Math.min(S - 1, Math.floor(p[0] * S)); }; for (let i = 0; i < arms.n; i++) { const q = step(i); mean = add(mean, [L[q], ab[q * 2], ab[q * 2 + 1]]); used++; } mean = mean.map((v) => v / used);
  const wide = blurred(L, S, 60), fine = blurred(L, S, 1.3), mid = blurred(L, S, 7), normal = Buffer.alloc(S * S * 3); // 넓게 얼룩진 명암은 줄이고 주름과 손톱은 살린다
  for (let i = 0; i < S * S; i++) { const l = tone[0] + clamp((L[i] - wide[i]) * 1.12, -13, 12) + (wide[i] - mean[0]) * 0.45, c = daylight([l, tone[1] + clamp((ab[i * 2] - mean[1]) * 0.8, -4, 9), tone[2] + clamp((ab[i * 2 + 1] - mean[2]) * 0.75, -8, 6)]); /* 손톱에 묻은 얼룩은 덜어 낸다 */ atlas.set(fromLab(...c), i * 3); }
  const hgt = (x, y) => { const i = clamp(y, 0, S - 1) * S + clamp(x, 0, S - 1); return clamp(fine[i] - mid[i], -5, 5) + clamp(mid[i] - wide[i], -8, 8) * 0.35; }; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const n = unit([-(hgt(x + 1, y) - hgt(x - 1, y)) * 0.065, (hgt(x, y + 1) - hgt(x, y - 1)) * 0.065, 1]); normal.set(n.map((v) => Math.round(127.5 + v * 127.5)), (y * S + x) * 3); }

  // ── 그림: 옷은 무늬 없는 어두운 색으로. 사진의 주름만 남긴다 ──
  const dark = Buffer.alloc(wearColor.data.length); for (let i = 0; i < dark.length; i += 3) { const [r, g, b] = [0, 1, 2].map((q) => wearColor.data[i + q]), l = (r * 0.3 + g * 0.59 + b * 0.11) / 255, denim = b > r * 1.02, c = denim ? who.trousers : who.shirt, m = denim ? 0.55 + l * 1.1 : clamp((l / who.shirtGrey) ** 1.2, 0.12, 1.9); for (let q = 0; q < 3; q++) dark[i + q] = clamp(Math.round(c[q] * m), 0, 255); }

  // ── 새 파일에 담기 ──
  for (const n of root.listNodes()) if (n.getMesh()) { n.getMesh().dispose(); n.dispose(); } for (const m of root.listMaterials()) m.dispose(); for (const t of root.listTextures()) t.dispose(); for (const a of root.listAnimations()) a.dispose();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const tex = async (n, image, q) => doc.createTexture(n).setImage(await webp(image, q)).setMimeType('image/webp'), material = (n, o = {}) => { const m = doc.createMaterial(n).setMetallicFactor(0).setRoughnessFactor(o.rough ?? 1); if (o.color) m.setBaseColorTexture(o.color); if (o.normal) m.setNormalTexture(o.normal); if (o.shine) m.setMetallicRoughnessTexture(o.shine).setOcclusionTexture(o.shine); if (o.both) m.setDoubleSided(true); if (o.blend) m.setAlphaMode(o.blend); return m; };
  const faceTex = await tex('face', raw(faceColor), 86), strandTex = await tex('hair', raw(await picture(who.face, `${who.face[1]}_opacity_color`)).resize(1024, 1024), 84);
  const M = {
    face: material('skin_face', { color: faceTex, normal: await tex('face_normal', raw(await picture(who.face, `${who.face[1]}_head_normal`)).resize(1024, 1024), 88), shine: await tex('face_shine', raw({ ...gloss, data: shine }).resize(512, 512), 80) }),
    eyes: material('eye', { color: faceTex, rough: 0.16 }), lashes: material('hair_lash', { color: strandTex, rough: 0.9, both: true, blend: 'BLEND' }), hair: material('hair', { color: strandTex, rough: 0.8, both: true, blend: 'BLEND' }),
    cloth: material('cloth', { color: await tex('cloth', raw({ ...wearColor, data: dark }).resize(1536, 1536), 82), normal: await tex('cloth_normal', raw(await picture(who.wear, `${who.wear[1]}_body_normal`)).resize(1024, 1024), 84), rough: 0.88, both: true }),
    hands: material('skin_hands', { color: await tex('hands', sharp(atlas, { raw: { width: S, height: S, channels: 3 } }), 88), normal: await tex('hands_normal', sharp(normal, { raw: { width: S, height: S, channels: 3 } }), 86), rough: 0.52 }),
  };
  const holder = root.listNodes().find((n) => n.getName() === 'Armature') ?? root.listScenes()[0], acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer);
  const put = (n, m, mat) => {
    const J = new Uint8Array(m.n * 4), B = new Float32Array(m.n * 4); m.bones.forEach((b, i) => { const l = [...b].sort((x, y) => y[1] - x[1]).slice(0, 4), s = l.reduce((x, y) => x + y[1], 0); l.forEach(([j, x], q) => { J[i * 4 + q] = bones.indexOf(j); B[i * 4 + q] = x / s; }); });
    const p = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(m.idx))).setAttribute('POSITION', acc('VEC3', Float32Array.from(m.pos))).setAttribute('NORMAL', acc('VEC3', Float32Array.from(m.nor))).setAttribute('TEXCOORD_0', acc('VEC2', Float32Array.from(m.uv))).setAttribute('JOINTS_0', acc('VEC4', J)).setAttribute('WEIGHTS_0', acc('VEC4', B)), names = Object.keys(m.morph).filter((x) => m.morph[x].some((v) => Math.abs(v) > 2e-5));
    for (const x of names) p.addTarget(doc.createPrimitiveTarget(x).setAttribute('POSITION', acc('VEC3', Float32Array.from(m.morph[x], (v) => (Math.abs(v) < 2e-5 ? 0 : v))))); const mesh = doc.createMesh(n).addPrimitive(p); if (names.length) mesh.setExtras({ targetNames: names }).setWeights(names.map(() => 0)); holder.addChild(doc.createNode(n).setMesh(mesh).setSkin(skin));
  };
  patch.morph = {}; put('face', rounded(tucked(join(face, patch), ([, y, z]) => y > 1.355 && y < 1.45 && z > 0.06)), M.face); put('eyes', rounded(eyes), M.eyes); put('lashes', lashes, M.lashes); hair.morph = {}; put('hair', hair, M.hair); cloth.morph = {}; put('cloth', rounded(cloth), M.cloth); put('hands', arms, M.hands);

  await doc.transform(weld(), prune({ keepExtras: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 15, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 10 }));
  root.getAsset().extras = { source: 'Face, hair and clothes: Microsoft Rocketbox (MIT, (c) Microsoft Corporation). Skeleton, arms and hands: MakeHuman MPFB avatar from met4citizen/TalkingHead (CC0). Combined and modified for sign language.' };
  fs.mkdirSync(OUT, { recursive: true }); const file = path.join(OUT, `${name}.glb`); await io.write(file, doc);
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) console.log('  ', m.getName(), '세모', p.getIndices().getCount() / 3, '표정', p.listTargets().length); for (const t of root.listTextures()) console.log('  ', t.getName(), t.getSize().join('x'), (t.getImage().length / 1000).toFixed(0) + 'KB');
  console.log('  완료', (fs.statSync(file).size / 1e6).toFixed(2) + 'MB');
}
for (const [name, who] of Object.entries(PEOPLE)) if (!process.argv[2] || process.argv[2] === name) await build(name, who);
