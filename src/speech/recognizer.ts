import type { FromWorker, ToWorker } from './messages';

export interface Listening { onProgress?: (ratio: number) => void; onReady?: () => void; onPartial?: (text: string) => void }

let worker: Worker | null = null, seq = 0;
const drop = () => { worker?.terminate(); worker = null; };
/** 여러 코어로 열지 못한 기기인가. 한 번 겪으면 다음부터는 바로 작게 연다 */
const SMALL = 'sueoro.small-engine'; let small = false; try { small = localStorage.getItem(SMALL) === '1'; } catch { /* 기억할 수 없으면 그때마다 해 본다 */ }

/** 16kHz 한 채널 소리를 글로 바꾼다. 처음에는 인식기(약 80MB)를 받는다 */
export async function recognize(audio: Float32Array, on: Listening = {}, signal?: AbortSignal): Promise<string> {
  if (small) return run(audio, on, signal);
  const spare = audio.slice(); // 일꾼에게 넘긴 소리는 사라지므로 한 벌 남긴다
  try { return await run(audio, on, signal); } catch (e) {
    if (signal?.aborted) throw e;
    // 여러 코어용 메모리를 잡지 못하는 휴대폰일 수 있다. 코어 하나로 처음부터 다시 한다
    drop(); small = true;
    try { const text = await run(spare, on, signal); try { localStorage.setItem(SMALL, '1'); } catch { /* 이번에만 */ } return text; } catch (again) { small = false; drop(); throw again; }
  }
}
function run(audio: Float32Array, on: Listening, signal?: AbortSignal): Promise<string> {
  const w = (worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })), id = ++seq;
  return new Promise<string>((resolve, reject) => {
    const end = () => { w.removeEventListener('message', hear); w.removeEventListener('error', fail); signal?.removeEventListener('abort', stop); };
    const stop = () => { end(); w.terminate(); if (worker === w) worker = null; reject(new DOMException('그만둠', 'AbortError')); };
    const fail = () => { end(); if (worker === w) worker = null; reject(new Error('음성 인식기를 열지 못했습니다.')); };
    const hear = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'progress') on.onProgress?.(data.loaded / data.total); else if (data.type === 'ready') on.onReady?.();
      else if (data.type === 'error') { if (data.id === undefined || data.id === id) { end(); reject(new Error(data.message)); } }
      else if (data.id === id) { if (data.type === 'partial') on.onPartial?.(data.text); else { end(); resolve(data.text); } }
    };
    w.addEventListener('message', hear); w.addEventListener('error', fail); signal?.addEventListener('abort', stop, { once: true });
    const m: ToWorker = { type: 'run', id, audio, models: new URL('models/', document.baseURI).pathname, small }; w.postMessage(m, [audio.buffer]);
  });
}
