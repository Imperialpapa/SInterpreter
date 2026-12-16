import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3, type Bone } from 'three';
import { applyAt, compile, sequence, type Clip } from '../src/engine/clip';
import type { Rig } from '../src/engine/rig';
import { compose, spanAt } from '../src/signs/compose';
import { JAMO, jamoMotion } from '../src/signs/fingerspell';
import { isCompound, LIBRARY, motionsOf } from '../src/signs/library';
import { numberMotions, numberSigns } from '../src/signs/numbers';
import { BY_CONTEXT, G, PHRASES, ASK, WORDS, type Sense } from '../src/text/rules';
import { UNITS } from '../src/text/types';
import { loadLexicon, loadRig } from './helpers';

let rig: Rig; const lex = loadLexicon();
beforeAll(async () => { rig = await loadRig(); });

/** 값이 멀쩡하고, 손이 팔 길이 안에 있고, 몸 뒤나 화면 밖으로 크게 벗어나지 않는가 */
function check(rig: Rig, name: string, clip: Clip) {
  expect(clip.frames.length, name).toBeGreaterThan(0); expect(clip.duration, name).toBeGreaterThan(0.05); expect(clip.duration, name).toBeLessThan(4);
  for (const f of clip.frames) for (const s of ['R', 'L'] as const) {
    const h = f[s]; if (!h) continue;
    expect([...h.pos.toArray(), ...h.quat.toArray(), ...h.shape, h.swivel].every(Number.isFinite), `${name} 값`).toBe(true);
    const r = rig.hands[s], d = h.pos.distanceTo(rig.shoulderPosition(s)); expect(d, `${name} ${s}손이 닿는 거리`).toBeLessThan((r.upperLen + r.foreLen) * 1.06);
    expect(h.pos.y, `${name} 높이`).toBeLessThan(1.95); expect(h.pos.y, `${name} 높이`).toBeGreaterThan(0.85);
  }
}

describe.each(['woman', 'simple'] as const)('수어 동작 (아바타 %s)', (who) => {
  let rig: Rig; beforeAll(async () => { rig = await loadRig(who); });
  it('적어 둔 동작이 모두 계산된다', () => { for (const [no, m] of Object.entries(LIBRARY)) if (!isCompound(m)) check(rig, no, compile(rig, m)); });
  it('손이 들고 날 때까지 몸이나 얼굴을 뚫지 않는다', { timeout: 90_000 }, () => {
    const joints: Bone[] = [], at = new Vector3(), bad: string[] = []; rig.root.traverse((o) => { if (/Hand/.test(o.name)) joints.push(o as Bone); });
    for (const [no, m] of Object.entries(LIBRARY)) {
      if (isCompound(m)) continue; const tl = sequence(rig, [{ clip: compile(rig, m) }]); let deep = 0;
      for (let t = 0; t <= tl.duration; t += 1 / 12) { applyAt(rig, tl, t); for (const j of joints) deep = Math.max(deep, rig.wayOut(j.getWorldPosition(at))?.length() ?? 0); } // 마디의 한가운데가 들어간 깊이
      if (deep > 0.025) bad.push(`${no} ${Math.round(deep * 1000)}mm`);
    }
    expect(bad.length, bad.join(', ')).toBeLessThanOrEqual(3);
  });
  it('합성어의 조각이 모두 있다', () => { for (const [no, m] of Object.entries(LIBRARY)) if (isCompound(m)) { expect(m.length, no).toBeGreaterThan(0); for (const p of m) expect(LIBRARY[p], `${no}의 조각 ${p}`).toBeDefined(); expect(motionsOf(Number(no))!.length).toBeGreaterThan(0); } });
  it('지문자가 모두 계산된다', () => { for (const c of JAMO) check(rig, c, compile(rig, jamoMotion(c))); });
  it('수와 단위가 모두 계산된다', () => {
    for (const u of [undefined, ...UNITS]) for (const n of ['0', '1', '5', '9', '10', '11', '12', '24', '30', '59', '105', '2026', '15000', '3.5', '010-1234-5678']) {
      const list = numberMotions(n, u); expect(list.length, `${n}${u ?? ''}`).toBeGreaterThan(0); for (const m of list) check(rig, `${n}${u ?? ''}`, compile(rig, m));
    }
  });
  it('수를 읽는 차례가 맞다', () => {
    expect(numberSigns(2026)).toEqual([11057, 11983, 7249, 12841]); expect(numberSigns(10000)).toEqual([5426]); expect(numberSigns(35000)).toEqual([11311, 5426, 11055, 11983]); expect(numberSigns(0)).toEqual([1214]);
  });
});

describe('규칙표의 번호', () => {
  it('모두 사전에 있는 번호다', () => {
    const bad: string[] = [], look = (w: string, s: Sense) => { if (typeof s !== 'number') { s.forEach(([a, n]) => look(a, n)); return; } if (s < 0 ? !(s in LIBRARY) : !lex.entries.has(s)) bad.push(`${w} ${s}`); };
    for (const [w, s] of [...Object.entries(WORDS), ...Object.entries(ASK), ...Object.entries(BY_CONTEXT).flatMap(([w, l]) => l.map(([, s]) => [w, s] as [string, Sense]))]) look(w, s);
    for (const [, s] of PHRASES) look('굳은 말', s); for (const [w, n] of Object.values(G)) look(w, n);
    expect(bad).toEqual([]);
  });
  it('모두 동작이 있다', () => {
    const bad: string[] = [], look = (w: string, s: Sense) => { if (typeof s !== 'number') s.forEach(([a, n]) => look(a, n)); else if (s > 0 && !lex.hasMotion(s)) bad.push(`${w} ${s}`); };
    for (const [w, s] of [...Object.entries(WORDS), ...Object.entries(ASK), ...Object.entries(BY_CONTEXT).flatMap(([w, l]) => l.map(([, s]) => [w, s] as [string, Sense]))]) look(w, s);
    for (const [, s] of PHRASES) look('굳은 말', s); for (const [w, n] of Object.values(G)) look(w, n);
    expect(bad).toEqual([]);
  });
});

describe('이어 붙이기', () => {
  const at = (line: number, gloss: number) => ({ line, gloss });
  it('시간이 거꾸로 가지 않고, 낱말마다 자기 구간이 있다', () => {
    const lines = [
      { text: '', mood: 'say' as const, by: 'rule' as const, glosses: [{ word: '시인', no: 7107 }, { word: '김민수', spell: '김민수' }, { word: '행복', no: 10223, rest: true }, { word: '3시', num: '3', unit: '시' as const }] },
      { text: '', mood: 'askWhat' as const, by: 'rule' as const, glosses: [{ word: '이름', no: 7059 }, { word: '무엇', no: 7224 }] },
    ];
    const p = compose(rig, lines, lex); const t = p.timeline.frames.map((f) => f.t); expect(t.every((v, i) => !i || v >= t[i - 1] - 1e-9)).toBe(true);
    expect(p.spans.map(({ line, gloss }) => at(line, gloss))).toEqual([at(0, 0), at(0, 1), at(0, 2), at(0, 3), at(1, 0), at(1, 1)]);
    expect(p.spans.every((s, i) => s.end > s.start && (!i || s.start >= p.spans[i - 1].end))).toBe(true);
    expect(spanAt(p.spans, 0)).toBe(0); expect(spanAt(p.spans, p.timeline.duration)).toBe(5); expect(spanAt(p.spans, (p.spans[2].start + p.spans[2].end) / 2)).toBe(2);
    for (let x = 0; x <= p.timeline.duration; x += 1 / 30) applyAt(rig, p.timeline, x, { alive: true });
  });
  it('빈 글이면 쉬는 자세만 남는다', () => { const p = compose(rig, [], lex); expect(p.spans).toEqual([]); expect(p.timeline.duration).toBeGreaterThan(0); });
  it('긴 글도 금방 이어진다', () => {
    const word = { word: '사람', no: 8239 }, lines = Array.from({ length: 40 }, () => ({ text: '', mood: 'say' as const, by: 'rule' as const, glosses: Array.from({ length: 10 }, () => word) })); const t0 = performance.now(); compose(rig, lines, lex); expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('동작 하나만 이어도 앞뒤에 쉬는 자세가 붙는다', () => { const c = compile(rig, motionsOf(10223)![0]), tl = sequence(rig, [{ clip: c }]); expect(tl.duration).toBeGreaterThan(c.duration + 0.8); });
});
