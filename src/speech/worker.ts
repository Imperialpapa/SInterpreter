import { env, pipeline, WhisperTextStreamer, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { keepLocal } from '../local-only';
import type { FromWorker, ToWorker } from './messages';

// 말을 글로 바꾸는 일꾼. Whisper(base, 8비트)를 기기 안에서 돌린다. 목소리는 어디로도 보내지 않는다.
keepLocal();
const say = (m: FromWorker) => postMessage(m);

env.allowRemoteModels = false; env.allowLocalModels = true;
/**
 * 라이브러리는 파일이 있는지만 볼 때도 통째로 받기 시작한다. 큰 인식기를 두 번 받다가 서로 엉켜 끊기기도 한다.
 * 그래서 먼저 머리글만 보고, 내용은 읽기 시작할 때 한 번만 받는다.
 */
env.fetch = async (url: RequestInfo | URL) => {
  const head = await fetch(url, { method: 'HEAD' }); if (!head.ok) return new Response(null, { status: head.status });
  let from: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const body = new ReadableStream<Uint8Array>({
    async pull(to) { if (!from) { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok || !r.body) throw new TypeError(`${r.status}`); from = r.body.getReader(); } const { done, value } = await from.read(); if (done) to.close(); else to.enqueue(value); },
    cancel: (why) => from?.cancel(why),
  }, { highWaterMark: 0 });
  return new Response(body, { headers: head.headers });
};
env.useWasmCache = false; // 엔진 파일은 브라우저가 알아서 보관한다
const wasm = env.backends.onnx.wasm!; wasm.wasmPaths = { wasm: new URL(wasmUrl, location.href).href };
// 여러 코어는 cross-origin isolation이 켜진 곳에서만 쓸 수 있다
wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;

wasm.initTimeout = 90_000; // 여는 중에 멈추어 버리면 실패로 보고 다른 방법으로 다시 연다
/**
 * 엔진은 나누어 쓰는 메모리의 끝을 4GB로 적는데, 아이폰은 그만큼의 자리를 미리 잡으려다 실패할 때가 있다.
 * 이 인식기는 3분짜리 소리에도 384MB면 되므로 512MB까지만 적는다. (한 쪽은 64KB)
 */
const PAGES = 8192, Memory = WebAssembly.Memory;
WebAssembly.Memory = class extends Memory { constructor(d: WebAssembly.MemoryDescriptor) { super(d.shared && d.maximum ? { ...d, maximum: Math.min(d.maximum, PAGES) } : d); } };

let ready: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
function load(models: string, small: boolean) {
  if (!ready && small) wasm.numThreads = 1;
  env.localModelPath = models; // 전체 주소(https://…)로 적으면 파일이 있는지 확인하지 못해서 길만 적는다
  const files = new Map<string, { loaded: number; total: number }>();
  return (ready ??= pipeline('automatic-speech-recognition', 'whisper-base', {
    dtype: { encoder_model: 'int8', decoder_model_merged: 'int8' }, device: 'wasm',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file || !p.total) return; files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
      let loaded = 0, total = 0; for (const f of files.values()) { loaded += f.loaded; total += f.total; } say({ type: 'progress', loaded, total: Math.max(total, 79_700_000) });
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>).catch((e) => { ready = null; throw e; });
}

async function hear({ data }: MessageEvent<ToWorker>) {
  const { id } = data;
  try {
    const run = await load(data.models, data.small); say({ type: 'ready' });
    let text = ''; const streamer = new WhisperTextStreamer(run.tokenizer as ConstructorParameters<typeof WhisperTextStreamer>[0], { callback_function: (t: string) => { text += t; say({ type: 'partial', id: data.id, text: text.trim() }); } });
    const out = await run(data.audio, { language: 'korean', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5, streamer } as Parameters<AutomaticSpeechRecognitionPipeline>[1]);
    say({ type: 'done', id: data.id, text: tidy((Array.isArray(out) ? out[0] : out).text) });
  } catch (e) { say({ type: 'error', id, message: e instanceof Error ? e.message : String(e) }); }
}
// 여러 코어를 쓸 때 엔진은 이 파일을 'em-pthread'라는 이름의 도우미로 또 연다. 도우미의 귀를 가로채면 인식이 멈춘다
if (!(globalThis as { name?: string }).name?.startsWith('em-pthread')) onmessage = hear;

/** 받아 적은 글 다듬기: 소리가 없을 때 같은 말을 되풀이하는 잘못, '-는 것'을 물음으로 들은 잘못 */
function tidy(s: string) { return s.trim().replace(/(.{2,30}?)(?:\s*\1){4,}/g, '$1').replace(/(는|은|을) 것\?/g, '$1 것.'); }
