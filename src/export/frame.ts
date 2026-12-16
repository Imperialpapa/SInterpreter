import type { Timeline } from '../engine/clip';
import { applyAt } from '../engine/clip';
import type { Rig } from '../engine/rig';
import { SIGNING_VIEW, type AvatarName, type Stage } from '../engine/stage';
import type { Cue } from '../signs/compose';

export type Shape = 'tall' | 'wide';
export interface Look {
  /** 동작을 이은 아바타와 같아야 한다 */ avatar: AvatarName; shape: Shape; /** 짧은 쪽 길이(px) */ size: 720 | 1080;
  background: string; /** 원문 자막 */ captions: boolean; /** 왼손으로 하는 모습(좌우 바꿈) */ mirror: boolean; /** 왼쪽 위 작은 글 */ label: string | null;
}

export const FONT = "'KoddiUD OnGothic', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";
export const dims = ({ shape, size }: Pick<Look, 'shape' | 'size'>): [number, number] => { const long = (size * 16) / 9; return shape === 'tall' ? [size, long] : [long, size]; };

/** 낱말이 잘리지 않게 줄을 나눈다. 한 낱말이 폭보다 길면 글자에서 나눈다 */
export function wrap(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, width: number): string[] {
  const rows: string[] = []; let row = '';
  for (const word of text.split(/\s+/)) {
    let w = word; const next = row ? `${row} ${w}` : w; if (ctx.measureText(next).width <= width) { row = next; continue; }
    if (row) rows.push(row); while (ctx.measureText(w).width > width && w.length > 1) { let n = w.length - 1; while (n > 1 && ctx.measureText(w.slice(0, n)).width > width) n--; rows.push(w.slice(0, n)); w = w.slice(n); } row = w;
  }
  if (row) rows.push(row); return rows;
}

/** 영상 한 장을 그린다: 아바타 + 자막 + 작은 표시 */
export class FramePainter {
  readonly width: number; readonly height: number;
  private readonly box: { x: number; y: number; w: number; h: number; band: number };
  private cue: Cue | null = null; private rows: string[] = []; private px = 0;

  constructor(private readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, private readonly stage: Stage, private readonly rig: Rig, private readonly look: Look) {
    [this.width, this.height] = dims(look); const unit = look.size / 1080, band = !look.captions ? 0 : look.shape === 'tall' ? Math.round(560 * unit) : Math.round(232 * unit);
    this.box = { x: 0, y: 0, w: this.width, h: this.height - band, band };
    stage.setBackground(look.background); stage.setView({ ...SIGNING_VIEW, ...(look.shape === 'tall' ? { y: 1.37, height: 1.0, width: 0.92 } : {}) }); stage.resize(this.box.w, this.box.h, 1);
  }

  draw(tl: Timeline, cues: readonly Cue[], t: number) {
    const { ctx, look, box } = this, unit = look.size / 1080; applyAt(this.rig, tl, t, { alive: true }); this.stage.render();
    ctx.fillStyle = look.background; ctx.fillRect(0, 0, this.width, this.height);
    ctx.save(); if (look.mirror) { ctx.translate(this.width, 0); ctx.scale(-1, 1); } ctx.drawImage(this.stage.renderer.domElement, box.x, box.y, box.w, box.h); ctx.restore();
    if (box.band) this.caption(cues.find((c) => t >= c.start && t < c.end) ?? null, unit);
    if (look.label) {
      ctx.font = `700 ${Math.round(30 * unit)}px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const w = ctx.measureText(look.label).width, h = 56 * unit, x = 32 * unit, y = 32 * unit;
      ctx.fillStyle = 'rgba(11,35,80,.8)'; ctx.beginPath(); ctx.roundRect(x, y, w + 40 * unit, h, h / 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(look.label, x + 20 * unit, y + h / 2 + unit);
    }
  }

  private caption(cue: Cue | null, unit: number) {
    const { ctx, box } = this, top = box.h; ctx.fillStyle = '#0b2350'; ctx.fillRect(0, top, this.width, box.band); if (!cue) return;
    const width = this.width - 112 * unit, limit = this.look.shape === 'tall' ? 4 : 2;
    if (cue !== this.cue) { // 줄이 바뀔 때만 글자 크기를 다시 잰다
      this.cue = cue; for (this.px = Math.round((this.look.shape === 'tall' ? 92 : 74) * unit); ; this.px -= 2) { ctx.font = `700 ${this.px}px ${FONT}`; this.rows = wrap(ctx, cue.text, width); if (this.rows.length <= limit && this.rows.length * this.px * 1.38 <= box.band - 40 * unit) break; if (this.px <= 30 * unit) { this.rows = this.rows.slice(0, limit); break; } }
    }
    ctx.font = `700 ${this.px}px ${FONT}`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const lh = this.px * 1.38, y0 = top + box.band / 2 - ((this.rows.length - 1) * lh) / 2;
    this.rows.forEach((r, i) => ctx.fillText(r, this.width / 2, y0 + i * lh));
  }
}
