import { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } from 'mediabunny';
import type { Timeline } from '../engine/clip';
import { Rig } from '../engine/rig';
import { loadAvatar, Stage } from '../engine/stage';
import type { Cue } from '../signs/compose';
import { dims, FONT, FramePainter, type Look } from './frame';

export interface Made { blob: Blob; type: string; ext: 'mp4' | 'webm'; seconds: number; width: number; height: number }
export interface Making { onProgress?: (ratio: number) => void; signal?: AbortSignal }
const FPS = 30, rest = () => new Promise<void>((r) => setTimeout(r));
const stopIf = (s?: AbortSignal) => { if (s?.aborted) throw new DOMException('그만둠', 'AbortError'); };

/** 수어 동작을 영상 파일로 만든다. 모두 이 기기 안에서 그리고 압축한다 */
export async function makeVideo(tl: Timeline, cues: readonly Cue[], look: Look, { onProgress, signal }: Making = {}): Promise<Made> {
  const [width, height] = dims(look), canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!, stage = new Stage(document.createElement('canvas'));
  // 화면이 꺼지면 만들기가 멈추므로 켜 둔다
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    const avatar = await loadAvatar(look.avatar); stage.add(avatar); const rig = new Rig(avatar); await Promise.allSettled([document.fonts.load(`700 40px ${FONT}`, '수어'), document.fonts.ready]); stopIf(signal);
    const painter = new FramePainter(ctx, stage, rig, look), draw = (t: number) => painter.draw(tl, cues, t), bitrate = look.size === 1080 ? 5_000_000 : 2_600_000;
    const codec = typeof VideoEncoder === 'undefined' ? null : await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate }); stopIf(signal);
    const file = codec ? await encode(canvas, codec, bitrate, tl.duration, draw, onProgress, signal) : await replay(canvas, bitrate, tl.duration, draw, onProgress, signal);
    onProgress?.(1); return { ...file, seconds: tl.duration, width, height };
  } finally { stage.dispose(); void awake?.release(); }
}

async function encode(canvas: HTMLCanvasElement, codec: NonNullable<Awaited<ReturnType<typeof getFirstEncodableVideoCodec>>>, bitrate: number, seconds: number, draw: (t: number) => void, onProgress?: (r: number) => void, signal?: AbortSignal) {
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() }), source = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: FPS }); await output.start();
  try {
    const n = Math.ceil(seconds * FPS); let last = performance.now();
    for (let i = 0; i < n; i++) {
      stopIf(signal); draw(i / FPS); await source.add(i / FPS, 1 / FPS);
      if (performance.now() - last > 40) { onProgress?.((i + 1) / n); await rest(); last = performance.now(); } // 화면이 얼지 않게 틈을 준다
    }
    await output.finalize();
  } catch (e) { await output.cancel().catch(() => undefined); throw e; }
  return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), type: 'video/mp4', ext: 'mp4' as const };
}

/** 영상 압축기가 없는 브라우저: 실제 빠르기로 틀면서 녹화한다 (영상 길이만큼 걸린다) */
async function replay(canvas: HTMLCanvasElement, bitrate: number, seconds: number, draw: (t: number) => void, onProgress?: (r: number) => void, signal?: AbortSignal) {
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => globalThis.MediaRecorder?.isTypeSupported(t)); if (!type || !canvas.captureStream) throw new Error('이 브라우저에서는 영상을 저장할 수 없습니다. 크롬이나 사파리 최신 버전에서 열어 주세요.');
  draw(0); const rec = new MediaRecorder(canvas.captureStream(FPS), { mimeType: type, videoBitsPerSecond: bitrate }), parts: Blob[] = []; rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise<void>((r) => (rec.onstop = () => r())); rec.start(1000); const began = performance.now();
  try { for (;;) { stopIf(signal); const t = (performance.now() - began) / 1000; if (t >= seconds) break; draw(t); onProgress?.(t / seconds); await new Promise((r) => setTimeout(r, 1000 / FPS / 2)); } } finally { rec.stop(); await done; }
  const ext = type.startsWith('video/mp4') ? ('mp4' as const) : ('webm' as const); return { blob: new Blob(parts, { type: `video/${ext}` }), type: `video/${ext}`, ext };
}
