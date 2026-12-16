// 설정에서 고르는 그림 같은 아바타(src/assets/avatar/signer.glb)를 만듭니다.
// 원본 아바타(CC0)를 휴대폰에서 쓸 수 있게 줄이고, 수어가 잘 보이도록 고칩니다.
//  - 옷: 로고와 무늬를 없애고 어두운 단색으로 (손이 또렷하게 보이도록)
//  - 눈썹·속눈썹: 무거운 입체 가닥을 얼굴 그림에 구워 넣음 (눈썹은 수어 문법에 쓰임)
//  - 머리: 검은색, 이마선을 부드럽게
//  - 보이지 않는 발과 쓰지 않는 입 모양을 빼고 압축
// 사용법: npm i && npm run avatar-simple
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { prune, dedup, weld, simplifyPrimitive, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, 'src/mpfb.glb');
const OUT = path.join(here, '../src/assets/avatar/signer.glb');
const SRC_URL = 'https://raw.githubusercontent.com/met4citizen/TalkingHead/main/avatars/mpfb.glb';

if (!fs.existsSync(SRC)) {
  console.log('원본을 내려받습니다:', SRC_URL);
  fs.mkdirSync(path.dirname(SRC), { recursive: true });
  fs.writeFileSync(SRC, Buffer.from(await (await fetch(SRC_URL)).arrayBuffer()));
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(SRC);
const root = doc.getRoot();
const mesh = Object.fromEntries(root.listMeshes().map((m) => [m.getName(), m]));
const prim = (n) => mesh[n].listPrimitives()[0];
const tex = Object.fromEntries(root.listTextures().map((t) => [t.getName(), t]));
const joints = root.listSkins()[0].listJoints().map((j) => j.getName());

// ── 1. 발 삼각형 제거 ───────────────────────────────────────────
{
  const p = prim('base');
  const J = p.getAttribute('JOINTS_0').getArray(), W = p.getAttribute('WEIGHTS_0').getArray();
  const main = (v) => { let b = 0; for (let k = 1; k < 4; k++) if (W[v * 4 + k] > W[v * 4 + b]) b = k; return joints[J[v * 4 + b]]; };
  const I = p.getIndices().getArray(); const keep = [];
  for (let i = 0; i < I.length; i += 3) if (![I[i], I[i + 1], I[i + 2]].some((v) => /Foot|Toe|LeftLeg|RightLeg/.test(main(v)))) keep.push(I[i], I[i + 1], I[i + 2]);
  console.log('몸 삼각형', I.length / 3, '->', keep.length / 3);
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(root.listBuffers()[0]));
}

// ── 1-2. 옷 밑에 숨은 피부 제거 (팔을 들 때 옷을 뚫고 나오지 않게) ──
{
  const p = prim('base'), c = prim('female_casualsuit01');
  const Pb = p.getAttribute('POSITION').getArray(), Nb = p.getAttribute('NORMAL').getArray(), I = p.getIndices().getArray();
  const Pc = c.getAttribute('POSITION').getArray(), Ic = c.getIndices().getArray(); const at = (A, i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];
  const tri = []; for (let i = 0; i < Ic.length; i += 3) tri.push([at(Pc, Ic[i]), at(Pc, Ic[i + 1]), at(Pc, Ic[i + 2])]);
  const hit = (o, d, max) => { // Möller–Trumbore
    for (const [a, b, e] of tri) {
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
      const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(det) < 1e-12) continue;
      const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det; if (u < 0 || u > 1) continue;
      const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) continue;
      const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; if (t > -0.004 && t < max) return true;
    } return false;
  };
  const n = Pb.length / 3, hid = new Uint8Array(n); for (let i = 0; i < n; i++) { const o = at(Pb, i); if (o[1] > 1.0 && o[1] < 1.52) hid[i] = hit(o, at(Nb, i), 0.06) ? 1 : 0; }
  // 옷 가장자리에서 한 칸은 남겨 틈이 보이지 않게 하고, 남긴 피부는 옷에 닿지 않게 안으로 살짝 들인다
  const same = new Map(), rep = new Int32Array(n); for (let i = 0; i < n; i++) { const k = at(Pb, i).map((v) => Math.round(v * 1e5)).join(); if (!same.has(k)) same.set(k, i); rep[i] = same.get(k); }
  const near = Array.from({ length: n }, () => new Set()); for (let i = 0; i < I.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { near[rep[I[i + a]]].add(rep[I[i + b]]); near[rep[I[i + b]]].add(rep[I[i + a]]); }
  const ring = new Uint8Array(n).fill(9); for (let i = 0; i < n; i++) if (!hid[i]) ring[rep[i]] = 0;
  for (let r = 1; r <= 3; r++) for (let i = 0; i < n; i++) if (rep[i] === i && ring[i] === 9 && [...near[i]].some((j) => ring[j] === r - 1)) ring[i] = r;
  const keep = []; let cut = 0; for (let i = 0; i < I.length; i += 3) if (ring[rep[I[i]]] > 1 && ring[rep[I[i + 1]]] > 1 && ring[rep[I[i + 2]]] > 1) cut++; else keep.push(I[i], I[i + 1], I[i + 2]);
  const P = p.getAttribute('POSITION'); for (let i = 0; i < n; i++) { const r = ring[rep[i]]; if (!r) continue; const q = at(Pb, i), m = at(Nb, rep[i]), d = r === 1 ? 0.003 : 0.009; P.setElement(i, q.map((v, k) => v - m[k] * d)); }
  console.log('옷 밑 삼각형 제거', cut); p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(root.listBuffers()[0]));
}

// ── 2. 눈썹, 속눈썹, 이마선을 얼굴 그림에 굽기 ─────────────────
const body = prim('base');
const P = body.getAttribute('POSITION').getArray(), UV = body.getAttribute('TEXCOORD_0').getArray(), BI = body.getIndices().getArray();
const faceTex = tex['young_lightskinned_female_diffuse2'];
const { data: skin, info } = await sharp(Buffer.from(faceTex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const TW = info.width, TH = info.height;

function closestOnTri(px, py, pz, a, b, c) { // Ericson, Real-Time Collision Detection 5.1.5
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz; if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz; if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [0, 1 - w, w]; }
  const dn = 1 / (va + vb + vc); return [va * dn, 1 - (va + vc) * dn, vc * dn];
}
const V = (A, i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];
function trisNear(lo, hi) {
  const r = [];
  for (let i = 0; i < BI.length; i += 3) {
    const a = V(P, BI[i]), b = V(P, BI[i + 1]), c = V(P, BI[i + 2]);
    let ok = true; for (let k = 0; k < 3; k++) if (Math.max(a[k], b[k], c[k]) < lo[k] || Math.min(a[k], b[k], c[k]) > hi[k]) { ok = false; break; }
    if (ok) r.push([BI[i], BI[i + 1], BI[i + 2], a, b, c]);
  }
  return r;
}
function project(tris, x, y, z) { // 가장 가까운 피부 위치의 그림 좌표와 거리
  let best = 1e9, uv = null;
  for (const [i, j, k, a, b, c] of tris) {
    const w = closestOnTri(x, y, z, a, b, c);
    const dx = w[0] * a[0] + w[1] * b[0] + w[2] * c[0] - x, dy = w[0] * a[1] + w[1] * b[1] + w[2] * c[1] - y, dz = w[0] * a[2] + w[1] * b[2] + w[2] * c[2] - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) { best = d; uv = [w[0] * UV[i * 2] + w[1] * UV[j * 2] + w[2] * UV[k * 2], w[0] * UV[i * 2 + 1] + w[1] * UV[j * 2 + 1] + w[2] * UV[k * 2 + 1]]; }
  }
  return { uv, d: Math.sqrt(best) };
}
function parts(p) { // 가닥별로 나누기
  const Q = p.getAttribute('POSITION').getArray(), I = p.getIndices().getArray(), n = Q.length / 3;
  const key = new Map(), id = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = V(Q, i).map((v) => Math.round(v * 1e5)).join(); if (!key.has(k)) key.set(k, key.size); id[i] = key.get(k); }
  const par = Array.from({ length: key.size }, (_, i) => i); const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let i = 0; i < I.length; i += 3) { const a = f(id[I[i]]); par[f(id[I[i + 1]])] = a; par[f(id[I[i + 2]])] = f(a); }
  const g = new Map(); for (let i = 0; i < n; i++) { const r = f(id[i]); if (!g.has(r)) g.set(r, []); g.get(r).push(V(Q, i)); }
  return [...g.values()];
}
const layer = () => new Float32Array(TW * TH);
function dab(L, u, v, r, s) { // 부드러운 붓 자국
  const cx = u * TW, cy = v * TH, R = Math.ceil(r * 2);
  for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(TH - 1, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(TW - 1, cx + R); x++) {
    const d2 = ((x + .5 - cx) ** 2 + (y + .5 - cy) ** 2) / (r * r); if (d2 < 4) { const i = y * TW + x; L[i] = 1 - (1 - L[i]) * (1 - s * Math.exp(-d2 * 1.6)); }
  }
}
function tint(L, rgb, max) { for (let i = 0; i < L.length; i++) if (L[i] > 0.003) { const a = Math.min(max, L[i]); for (let k = 0; k < 3; k++) skin[i * 3 + k] = Math.round(skin[i * 3 + k] * (1 - a) + rgb[k] * a); } }

{ // 눈썹: 가닥을 따라 짧은 붓질
  const near = trisNear([-.075, 1.645, .1], [.075, 1.69, .2]); const L = layer();
  for (const s of parts(prim('mind_eyebrows_02'))) {
    const pts = s.filter((_, i) => i % 2 === 0).map((v) => project(near, ...v).uv);
    for (const [u, v] of pts) dab(L, u, v, 1.7, .2);
    for (let i = 1; i < pts.length; i++) dab(L, (pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2, 1.7, .15);
  }
  tint(L, [44, 33, 29], .86);
}
{ // 속눈썹: 뿌리만 찍어 눈매 선으로
  const near = trisNear([-.07, 1.625, .09], [.07, 1.675, .2]); const L = layer();
  for (const s of parts(prim('mind_eyelashes_02'))) {
    const pr = s.map((v) => ({ ...project(near, ...v), v })).sort((a, b) => a.d - b.d).slice(0, 4);
    const lower = pr[0].v[1] < 1.6495; // 아래 속눈썹은 옅게
    for (const q of pr) if (q.d < .0022) dab(L, q.uv[0], q.uv[1], lower ? 1.5 : 1.9, lower ? .07 : .34);
  }
  tint(L, [30, 22, 22], .9);
}
{ // 이마선: 머리카락과 가까운 두피를 검게
  const hp = prim('ponytail01'); const H = hp.getAttribute('POSITION').getArray(), HI = hp.getIndices().getArray();
  const cell = .008, grid = new Map(); const gk = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const put = (v) => { const k = gk(...v); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(v); };
  for (let i = 0; i < HI.length; i += 3) { const a = V(H, HI[i]), b = V(H, HI[i + 1]), c = V(H, HI[i + 2]); for (let s = 0; s <= 4; s++) for (let t = 0; t <= 4 - s; t++) { const u = s / 4, v = t / 4; put([0, 1, 2].map((k) => a[k] * (1 - u - v) + b[k] * u + c[k] * v)); } }
  const dist = (x, y, z) => { let m = 1; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) for (const v of grid.get(`${cx + i},${cy + j},${cz + k}`) || []) m = Math.min(m, (v[0] - x) ** 2 + (v[1] - y) ** 2 + (v[2] - z) ** 2); return Math.sqrt(m); };
  const n = P.length / 3, hd = new Float32Array(n).fill(1); for (let i = 0; i < n; i++) if (P[i * 3 + 1] > 1.55) hd[i] = dist(...V(P, i));
  const L = layer();
  for (let i = 0; i < BI.length; i += 3) {
    const q = [BI[i], BI[i + 1], BI[i + 2]]; if (Math.min(...q.map((v) => hd[v])) > .02 || q.some((v) => P[v * 3 + 1] < 1.56)) continue;
    const u = q.map((v) => [UV[v * 2] * TW, UV[v * 2 + 1] * TH]); const x0 = Math.floor(Math.min(...u.map((t) => t[0]))) - 1, x1 = Math.ceil(Math.max(...u.map((t) => t[0]))) + 1, y0 = Math.floor(Math.min(...u.map((t) => t[1]))) - 1, y1 = Math.ceil(Math.max(...u.map((t) => t[1]))) + 1;
    const den = (u[1][1] - u[2][1]) * (u[0][0] - u[2][0]) + (u[2][0] - u[1][0]) * (u[0][1] - u[2][1]); if (!den || x1 - x0 > 200) continue;
    for (let y = Math.max(0, y0); y <= Math.min(TH - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(TW - 1, x1); x++) {
      const a = ((u[1][1] - u[2][1]) * (x + .5 - u[2][0]) + (u[2][0] - u[1][0]) * (y + .5 - u[2][1])) / den, b = ((u[2][1] - u[0][1]) * (x + .5 - u[2][0]) + (u[0][0] - u[2][0]) * (y + .5 - u[2][1])) / den, c = 1 - a - b;
      if (a < -.08 || b < -.08 || c < -.08) continue; const d = a * hd[q[0]] + b * hd[q[1]] + c * hd[q[2]];
      const s = Math.max(0, Math.min(1, (.0125 - d) / .0085)); const k = y * TW + x; L[k] = Math.max(L[k], s * s * (3 - 2 * s));
    }
  }
  tint(L, [30, 25, 25], .94);
}
const webp = (b, q) => b.webp({ quality: q, effort: 6 }).toBuffer();
faceTex.setImage(await webp(sharp(skin, { raw: { width: TW, height: TH, channels: 3 } }), 86)).setMimeType('image/webp');

// ── 3. 옷과 머리 색 ─────────────────────────────────────────────
{
  const t = tex['female_casualsuit01_diffuse']; const S = 512;
  const { data } = await sharp(Buffer.from(t.getImage())).removeAlpha().resize(S, S).raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 3, u = x / S, v = y / S; const top = v < .43 || (u > .725 && v > .56);
    const lum = (data[i] * .3 + data[i + 1] * .59 + data[i + 2] * .11) / 255; const c = top ? [37, 45, 58] : [26, 29, 36]; const g = top ? 1 : .86 + lum * .3;
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(c[k] * g);
  }
  t.setImage(await webp(sharp(data, { raw: { width: S, height: S, channels: 3 } }), 90)).setMimeType('image/webp');
  const n = tex['female_casualsuit01_normal']; n.setImage(await webp(sharp(Buffer.from(n.getImage())).removeAlpha().resize(1024, 1024), 82)).setMimeType('image/webp');
  const h = tex['ponytail01_diffuse'];
  const { data: hd, info: hi } = await sharp(Buffer.from(h.getImage())).ensureAlpha().resize(1024, 1024).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < hd.length; i += 4) { const lum = (hd[i] * .3 + hd[i + 1] * .59 + hd[i + 2] * .11) / 255; hd[i] = 20 + lum * 62; hd[i + 1] = 17 + lum * 54; hd[i + 2] = 18 + lum * 54; }
  h.setImage(await webp(sharp(hd, { raw: { width: hi.width, height: hi.height, channels: 4 } }), 84)).setMimeType('image/webp');
  const e = tex['brown_eye']; // 눈동자: 짙은 갈색
  const { data: ed, info: ei } = await sharp(Buffer.from(e.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < ed.length; i += 4) { const mx = Math.max(ed[i], ed[i + 1], ed[i + 2]), mn = Math.min(ed[i], ed[i + 1], ed[i + 2]); const sat = mx ? (mx - mn) / mx : 0; const a = Math.max(0, Math.min(1, (sat - .28) / .2)); const lum = ed[i] * .3 + ed[i + 1] * .59 + ed[i + 2] * .11; const c = [14 + lum * .74, 9 + lum * .47, 7 + lum * .33]; for (let k = 0; k < 3; k++) ed[i + k] = Math.round(ed[i + k] * (1 - a) + c[k] * a); }
  e.setImage(await sharp(ed, { raw: { width: ei.width, height: ei.height, channels: 4 } }).png().toBuffer()).setMimeType('image/png');
  for (const [k, s] of [['brown_eye', 512], ['teeth', 512], ['tongue01_diffuse', 256]]) tex[k].setImage(await webp(sharp(Buffer.from(tex[k].getImage())).resize(s, s), 84)).setMimeType('image/webp');
  doc.createExtension(EXTTextureWebP).setRequired(true);
}

// ── 4. 눈썹·속눈썹 메시 제거, 표정 정리 ─────────────────────────
for (const n of ['mind_eyebrows_02', 'mind_eyelashes_02']) { for (const node of root.listNodes()) if (node.getMesh() === mesh[n]) node.dispose(); mesh[n].dispose(); }
for (const m of root.listMeshes()) {
  const names = m.getExtras().targetNames || []; const keep = names.map((n) => !/^viseme_/.test(n)); const w = m.getWeights();
  for (const p of m.listPrimitives()) { p.listTargets().forEach((t, i) => { if (!keep[i]) p.removeTarget(t); else t.setAttribute('NORMAL', null); }); }
  if (names.length) { m.setExtras({ ...m.getExtras(), targetNames: names.filter((_, i) => keep[i]) }); if (w.length) m.setWeights(w.filter((_, i) => keep[i])); for (const node of root.listNodes()) if (node.getMesh() === m && node.getWeights().length) node.setWeights([]); }
}
for (const mat of root.listMaterials()) {
  const n = mat.getName(); if (/body/.test(n)) mat.setRoughnessFactor(.62).setDoubleSided(false); if (/casualsuit/.test(n)) mat.setRoughnessFactor(.95).setNormalScale(.55); if (/ponytail/.test(n)) mat.setRoughnessFactor(.78);
}

// ── 5. 정리와 압축 ──────────────────────────────────────────────
await doc.transform(dedup(), weld());
simplifyPrimitive(prim2('teeth_base'), { simplifier: MeshoptSimplifier, ratio: .3, error: .01 });
function prim2(n) { return root.listMeshes().find((m) => m.getName() === n).listPrimitives()[0]; }
await doc.transform(prune({ keepExtras: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 15, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 10 }));
root.getAsset().extras = { source: 'MakeHuman/MPFB avatar from met4citizen/TalkingHead (CC0). Modified for sign language: plain clothes, baked eyebrows, black hair, compressed.' };
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) console.log(m.getName(), '삼각형', p.getIndices().getCount() / 3, '표정', p.listTargets().length);
console.log('완료', OUT, (fs.statSync(OUT).size / 1e6).toFixed(2) + 'MB', '(원본', (fs.statSync(SRC).size / 1e6).toFixed(1) + 'MB)');
