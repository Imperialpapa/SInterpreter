const RATE = 16_000;
/** 한 번에 받는 가장 긴 소리(초) */
export const MAX_SECONDS = 180;

/** 녹음이나 파일을 인식기가 듣는 꼴(16kHz, 한 채널)로 */
export async function toSamples(data: Blob): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 1, RATE); let buf: AudioBuffer;
  try { buf = await ctx.decodeAudioData(await data.arrayBuffer()); } catch { throw new Error('소리를 읽을 수 없는 파일입니다. mp3, m4a, wav 파일을 골라 주세요.'); }
  if (buf.duration > MAX_SECONDS + 1) throw new Error(`소리가 너무 깁니다(${Math.round(buf.duration / 60)}분). ${MAX_SECONDS / 60}분까지 넣을 수 있습니다.`);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const ch = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += ch[i] / buf.numberOfChannels; }
  if (buf.sampleRate !== RATE) { // 사파리 일부는 원래 빠르기 그대로 준다
    const n = Math.round(buf.duration * RATE), r = new OfflineAudioContext(1, n, RATE), src = r.createBufferSource(); src.buffer = buf; src.connect(r.destination); src.start(); return (await r.startRendering()).getChannelData(0).slice();
  }
  return out;
}
/** 말소리가 거의 없는가 */
export function isSilent(x: Float32Array) { let peak = 0; const step = 1600; for (let i = 0; i + step <= x.length; i += step) { let e = 0; for (let j = 0; j < step; j++) e += x[i + j] ** 2; peak = Math.max(peak, Math.sqrt(e / step)); } return peak < 0.004; }

export interface Recording { /** 0~1, 화면에 소리 크기를 보여 준다 */ level(): number; seconds(): number; stop(): Promise<Blob>; cancel(): void }

/** 마이크로 녹음을 시작한다 */
export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), parts: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const ctx = new AudioContext(), meter = ctx.createAnalyser(); meter.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(meter); const wave = new Float32Array(meter.fftSize);
  const began = performance.now(), close = () => { stream.getTracks().forEach((t) => t.stop()); void ctx.close(); };
  rec.start(1000);
  return {
    level() { meter.getFloatTimeDomainData(wave); let e = 0; for (const v of wave) e += v * v; return Math.min(1, Math.sqrt(e / wave.length) * 7); },
    seconds: () => (performance.now() - began) / 1000,
    stop: () => new Promise((ok) => { rec.onstop = () => { close(); ok(new Blob(parts, { type: rec.mimeType })); }; rec.stop(); }),
    cancel() { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); close(); },
  };
}
