// 휴대폰에서 열기: npm run phone
// 앱을 만들어 이 컴퓨터에서 https로 보여 주고, 휴대폰 카메라로 비추면 열리는 네모(QR)를 띄운다.
// 카메라와 마이크는 https 주소에서만 켜지므로 이 컴퓨터가 스스로 만든 인증서를 쓴다.
import dgram from 'node:dgram';
import os from 'node:os';
import ssl from '@vitejs/plugin-basic-ssl';
import { encode } from 'uqr';
import { build, preview } from 'vite';

/** 인터넷으로 나갈 때 쓰는 이 컴퓨터의 주소. 주소만 알아볼 뿐 아무것도 보내지 않는다 */
const outward = () => new Promise((ok) => { const s = dgram.createSocket('udp4'); s.on('error', () => ok(null)); s.connect(53, '198.51.100.1', () => { const { address } = s.address(); s.close(); ok(address); }); });
const inward = () => Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address;

/** 흰 바탕에 검은 네모. 위아래 두 칸을 글자 하나로 그린다 */
function qr(text) {
  const { data, size } = encode(text, { border: 2 }), dark = (y, x) => Boolean(data[y]?.[x]); let out = '';
  for (let y = 0; y < size; y += 2) { out += '   \x1b[30;107m'; for (let x = 0; x < size; x++) out += dark(y, x) ? (dark(y + 1, x) ? '█' : '▀') : dark(y + 1, x) ? '▄' : ' '; out += '\x1b[0m\n'; } return out;
}

console.log('\n앱을 만드는 중입니다.'); await build({ logLevel: 'error' });
const server = await preview({ plugins: [ssl()], logLevel: 'error', preview: { host: true, port: Number(process.env.PORT) || 5180 } });
const { port } = server.httpServer.address();
const tell = (address) => console.log(`
휴대폰을 이 컴퓨터와 같은 와이파이에 잇고, 휴대폰 카메라로 아래 네모를 비추세요.

${qr(`https://${address}:${port}/`)}
   https://${address}:${port}/

처음 열면 '연결이 비공개로 설정되어 있지 않습니다'라고 나옵니다. 이 컴퓨터가 스스로 만든 인증서라서 그렇습니다.
   안드로이드(크롬): 고급 > ${address}(안전하지 않음)(으)로 이동
   아이폰(사파리):   세부사항 보기 > 이 웹 사이트 방문

휴대폰에서 열리지 않으면 Windows 방화벽에서 Node.js를 '개인 네트워크'에 허용해 주세요.
끝내려면 이 창에서 Ctrl+C를 누르세요.
`);

// 다른 와이파이로 옮기면 주소가 바뀌므로, 바뀔 때마다 새 네모를 띄운다
let shown;
async function watch() {
  const address = (await outward()) ?? inward() ?? null; if (address === shown) return;
  if (!address) console.log('\n컴퓨터가 와이파이나 유선 인터넷에 이어져 있지 않습니다. 이으면 네모가 나옵니다.'); else { if (shown) console.log('\n컴퓨터의 주소가 바뀌었습니다. 아래 네모를 다시 비추세요.'); tell(address); }
  shown = address;
}
await watch(); setInterval(watch, 5000);
