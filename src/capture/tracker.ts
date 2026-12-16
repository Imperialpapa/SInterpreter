import type { HolisticLandmarker, HolisticLandmarkerResult, Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision';
import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

// 영상에서 몸·손·얼굴의 점을 찾는다. 영상은 이 기기 안에서만 읽고, 점을 찾은 뒤에는 남기지 않는다.

/** 손 하나의 점 21개: 화면 위의 자리(0~1)와 실제 크기(m) */
export interface HandMarks { img: Float32Array; world: Float32Array }
export interface RawFrame {
  t: number;
  /** 몸의 점 33개 [x, y, z, 보이는 정도] */ pose: Float32Array | null;
  /** 몸의 점 33개, m 단위 */ body: Float32Array | null;
  /** 얼굴에서 쓰는 점들 [x, y, z] (FACE_MARKS 순서) */ face: Float32Array | null;
  blend: Record<string, number> | null;
  R: HandMarks | null; L: HandMarks | null;
}
export interface Track { width: number; height: number; fps: number; frames: RawFrame[] }

/** 정수리 쪽, 턱 끝, 오른눈 바깥, 왼눈 바깥, 오른눈 안, 왼눈 안, 윗입술, 아랫입술, 코끝 */
export const FACE_MARKS = [10, 152, 33, 263, 133, 362, 13, 14, 1] as const;
export const TRACK_FPS = 30;
/** 동작 하나의 가장 긴 길이(초) */
export const MAX_SIGN_SECONDS = 12;

type Way = 'GPU' | 'CPU';
let marker: Promise<HolisticLandmarker> | null = null, way: Way = 'GPU', clock = 0;
/** 손동작 인식기(약 28MB)를 준비한다. 한 번 받으면 계속 쓴다 */
export function prepare(): Promise<HolisticLandmarker> {
  return (marker ??= (async () => {
    const { HolisticLandmarker } = await import('@mediapipe/tasks-vision'), files = { wasmLoaderPath: loaderUrl, wasmBinaryPath: wasmUrl };
    const open = (delegate: Way) => HolisticLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${import.meta.env.BASE_URL}models/holistic_landmarker.task`, delegate }, runningMode: 'VIDEO', outputFaceBlendshapes: true, minHandLandmarksConfidence: 0.4 });
    return way === 'CPU' ? open('CPU') : open('GPU').catch(() => open((way = 'CPU')));
  })().catch((e) => { marker = null; throw e; }));
}
async function turnTo(next: Way) { const old = marker; marker = null; way = next; try { (await old)?.close(); } catch { /* 이미 멈춘 인식기 */ } }

const points = (list: readonly (Landmark | NormalizedLandmark)[] | undefined) => { if (!list?.length) return null; const a = new Float32Array(list.length * 3); list.forEach((p, i) => a.set([p.x, p.y, p.z], i * 3)); return a; };
const hand = (img?: NormalizedLandmark[], world?: Landmark[]): HandMarks | null => { const a = points(img), b = points(world); return a && b ? { img: a, world: b } : null; };
export function pickFrame(t: number, r: HolisticLandmarkerResult): RawFrame {
  const p = r.poseLandmarks[0], pose = p?.length ? new Float32Array(p.flatMap((q) => [q.x, q.y, q.z, q.visibility ?? 1])) : null, f = r.faceLandmarks[0];
  return {
    t, pose, body: points(r.poseWorldLandmarks[0]), face: f?.length ? points(FACE_MARKS.map((i) => f[i])) : null,
    blend: r.faceBlendshapes[0] ? Object.fromEntries(r.faceBlendshapes[0].categories.map((c) => [c.categoryName, c.score])) : null,
    R: hand(r.rightHandLandmarks[0], r.rightHandWorldLandmarks[0]), L: hand(r.leftHandLandmarks[0], r.leftHandWorldLandmarks[0]),
  };
}

// ── 영상에서 그림 뜨기 ───────────────────────────────────────────
interface Film { width: number; height: number; seconds: number; shots: (times: readonly number[], width: number, height: number) => AsyncGenerator<HTMLCanvasElement | OffscreenCanvas | null>; close: () => void }
const UNREADABLE = '읽을 수 없는 영상입니다. 다른 영상을 골라 주세요.';

/** 브라우저의 해독기로 빠르게 읽는다 (https 주소) */
async function decode(video: Blob): Promise<Film | null> {
  if (typeof VideoDecoder === 'undefined') return null;
  const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS }), main = await input.getPrimaryVideoTrack().catch(() => null);
  if (!main || !(await main.canDecode().catch(() => false))) { input.dispose(); return null; }
  const [width, height, first, end] = await Promise.all([main.getDisplayWidth(), main.getDisplayHeight(), main.getFirstTimestamp(), main.computeDuration()]);
  return { width, height, seconds: end - first, close: () => input.dispose(), async *shots(times, w, h) { for await (const s of new CanvasSink(main, { width: w, height: h, fit: 'fill', poolSize: 3 }).canvasesAtTimestamps(times.map((t) => first + t))) yield s?.canvas ?? null; } };
}
/** 해독기가 없는 곳(http 주소, 오래된 브라우저)에서는 영상을 조금씩 넘기며 한 장씩 뜬다 */
async function seek(video: Blob): Promise<Film> {
  const el = document.createElement('video'), url = URL.createObjectURL(video), close = () => { el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); };
  const until = (type: string, start: () => void) => new Promise<void>((ok, no) => { const a = new AbortController(), end = (f: () => void) => { a.abort(); clearTimeout(late); f(); }, late = setTimeout(() => end(() => no(new Error(UNREADABLE))), 8000); el.addEventListener(type, () => end(ok), { signal: a.signal }); el.addEventListener('error', () => end(() => no(new Error(UNREADABLE))), { signal: a.signal }); start(); });
  const to = (t: number) => until('seeked', () => { el.currentTime = t; });
  try {
    await until('loadedmetadata', () => { el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url; el.load(); });
    if (!Number.isFinite(el.duration)) await to(1e7); // 길이가 적혀 있지 않은 영상은 끝까지 넘겨 보아야 안다
    const { videoWidth: width, videoHeight: height, duration } = el; if (!width || !Number.isFinite(duration)) throw new Error(UNREADABLE);
    return { width, height, seconds: duration, close, async *shots(times, w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { alpha: false })!; for (const t of times) { await to(Math.min(t, duration - 0.001)); g.drawImage(el, 0, 0, w, h); yield c; } } };
  } catch (e) { close(); throw e; }
}

/** 녹화했거나 고른 영상에서 점을 찾는다 */
export async function track(video: Blob, { onProgress, signal }: { onProgress?: (ratio: number) => void; signal?: AbortSignal } = {}): Promise<Track> {
  const halt = () => { if (signal?.aborted) throw new DOMException('그만둠', 'AbortError'); };
  const film = (await decode(video)) ?? (await seek(video));
  try {
    const { seconds } = film; if (seconds > MAX_SIGN_SECONDS + 0.5) throw new Error(`동작 하나는 ${MAX_SIGN_SECONDS}초까지입니다. 이 영상은 ${Math.round(seconds)}초입니다. 잘라서 다시 골라 주세요.`);
    const k = Math.min(1, 960 / Math.max(film.width, film.height)), width = Math.round(film.width * k), height = Math.round(film.height * k), all = Array.from({ length: Math.max(1, Math.floor(seconds * TRACK_FPS)) }, (_, j) => j); let broke = false;
    const look = async (list: readonly number[], tell?: (ratio: number) => void) => {
      const model = await prepare(), base = (clock += 1000), found: RawFrame[] = []; let i = 0; halt();
      for await (const shot of film.shots(list.map((j) => j / TRACK_FPS + 0.001), width, height)) {
        halt(); const t = list[i] / TRACK_FPS; clock = base + Math.round(t * 1000);
        if (shot) try { found.push(pickFrame(t, model.detectForVideo(shot, clock))); } catch (e) { if (way === 'CPU') throw e; broke = true; break; }
        i++; tell?.(i / list.length); await new Promise((r) => setTimeout(r));
      }
      return found;
    };
    const hands = (f: RawFrame) => f.pose && (f.R || f.L); let frames = await look(all, onProgress);
    if (way === 'GPU' && (broke || !frames.some(hands))) {
      // 그래픽 장치가 도중에 멈추거나 계산을 틀리는 휴대폰이 있다. CPU로 몇 장만 다시 보고, 손이 보이면 처음부터 CPU로 읽는다
      await turnTo('CPU'); if (broke || (await look(all.filter((j) => j % 15 === 7))).some(hands)) frames = await look(all, onProgress); else await turnTo('GPU');
    }
    return { width, height, fps: TRACK_FPS, frames };
  } finally { film.close(); }
}
