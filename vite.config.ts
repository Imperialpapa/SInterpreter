import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// 음성 인식을 여러 코어로 돌리려면 이 두 헤더가 필요하다 (public/_headers, vercel.json, src/sw.js에도 같은 설정)
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

/** 만들어진 앱은 자기 주소 말고는 어디와도 주고받지 못한다. 글·목소리·영상이 밖으로 나가지 않게 브라우저가 막아 준다 */
const POLICY = [
  "default-src 'self'", "connect-src 'self' blob: data:", "script-src 'self' 'wasm-unsafe-eval' blob:", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "media-src 'self' blob:", "font-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ');
const policy = (): Plugin => ({ name: 'policy', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY } }] });

/** 인터넷 없이도 열리게 하는 sw.js를 파일 목록과 함께 만든다. 큰 인식기는 처음 쓸 때 받아서 모아 둔다 */
const LATER = /ort-wasm|worker-|vision_|desc-terms|signer-|\.map$/;
const offline = (): Plugin => ({
  name: 'offline', apply: 'build', enforce: 'post',
  generateBundle: { order: 'post', handler(_, bundle) {
    const made = Object.keys(bundle).filter((f) => !LATER.test(f)).sort(), still = readdirSync('public').filter((f) => /\.(svg|png|webmanifest)$/.test(f)).sort(), hash = createHash('sha256');
    if (!bundle['index.html']) this.error('index.html이 목록에 없습니다');
    for (const f of made) { const b = bundle[f]; hash.update(f).update(b.type === 'chunk' ? b.code : b.source); } for (const f of still) hash.update(f).update(readFileSync(`public/${f}`));
    const code = readFileSync('src/sw.js', 'utf8'); hash.update(code);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: code.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace("['__FILES__']", JSON.stringify([...made, ...still])) });
  } },
});

export default defineConfig({
  base: './', // 어느 주소, 어느 폴더에 올려도 열리게
  appType: 'mpa', // 없는 파일을 찾으면 첫 화면 대신 404를 준다
  plugins: [react(), policy(), offline()],
  // 그래픽 카드용(26MB) 대신 작은 엔진(14MB)을 쓴다. 휴대폰에서 가장 고르게 돌아간다
  resolve: { alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } },
  optimizeDeps: { exclude: ['garu-ko', '@huggingface/transformers', 'onnxruntime-web'] },
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
