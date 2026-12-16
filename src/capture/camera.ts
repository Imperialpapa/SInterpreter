/** 카메라를 연다. 앞 카메라가 먼저 */
export const openCamera = () => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
export const closeCamera = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
export const canUseCamera = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

/** 지금부터 담기 시작한다. 부르면 멈추고 영상을 준다 */
export function film(stream: MediaStream): () => Promise<Blob> {
  const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 6_000_000 }), parts: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; rec.start(500);
  return () => new Promise((ok) => { rec.onstop = () => ok(new Blob(parts, { type: rec.mimeType })); rec.stop(); });
}
