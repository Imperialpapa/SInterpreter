import { useState } from 'react';
import { allSigns, clearAll, savedLines } from '../store/mine';
import { BACKGROUNDS, setPrefs, usePrefs } from '../store/prefs';
import { say, useApp, useMine } from './state';
import { Btn, Choice, Sheet, Switch } from './bits';

const SOURCES: readonly (readonly [what: string, from: string, terms: string, url: string])[] = [
  ['수어 낱말과 손 모양 설명', '국립국어원 한국수어사전 (공공데이터포털 15135637)', '이용허락범위 제한 없음', 'https://www.data.go.kr/data/15135637/fileData.do'],
  ['글꼴 온고딕', '한국장애인개발원 KoddiUD', '자유롭게 사용, 글꼴 파일을 고치거나 파는 것은 금지', 'https://www.koddi.or.kr/ud/sub1_2'],
  ['사람 같은 아바타의 얼굴과 옷', 'Microsoft Rocketbox', 'MIT', 'https://github.com/microsoft/Microsoft-Rocketbox'],
  ['아바타의 손과 뼈대, 그림 같은 아바타', 'MakeHuman MPFB, met4citizen TalkingHead', 'CC0', 'https://github.com/met4citizen/TalkingHead'],
  ['음성 인식', 'OpenAI Whisper base, Transformers.js, ONNX Runtime', 'MIT, Apache 2.0', 'https://github.com/openai/whisper'],
  ['손동작 인식', 'Google MediaPipe', 'Apache 2.0', 'https://github.com/google-ai-edge/mediapipe'],
  ['한국어 분석', 'garu-ko', 'Apache 2.0, 사전 자료 CC BY-SA 2.0 KR', 'https://www.npmjs.com/package/garu-ko'],
  ['3차원 그림과 영상', 'three.js, Mediabunny, React', 'MIT, MPL 2.0', 'https://threejs.org'],
];

/** 보기 편하게 맞추기, 그리고 이 앱에 대하여 */
export function Settings() {
  const p = usePrefs(), { lex } = useApp(), [wipe, setWipe] = useState(false); useMine(); const signs = allSigns().length, lines = savedLines();
  return (
    <div className="body" style={{ gap: '1.6rem' }}>
      <section className="group" aria-labelledby="see"><h2 id="see">보기 편하게</h2>
        <Choice title="글자 크기" options={[['보통', 1], ['크게', 1.2], ['아주 크게', 1.45]] as const} value={p.size} onChange={(size) => setPrefs({ size })} />
        <Choice title="화면 색" options={[['기기와 같게', 'auto'], ['밝게', 'light'], ['어둡게', 'dark']] as const} value={p.theme} onChange={(theme) => setPrefs({ theme })} />
        <Choice title="아바타" options={[['사람 같은 여성', 'woman'], ['그림 같은 모습', 'simple']] as const} value={p.avatar} onChange={(avatar) => setPrefs({ avatar })} />
        <Choice title="아바타 뒤 배경색" options={BACKGROUNDS.map(([n, c]) => [n, c, c] as const)} value={p.background} onChange={(background) => setPrefs({ background })} />
        <Switch title="왼손으로 하는 모습" help="좌우를 바꾸어 보여 줍니다." value={p.left} onChange={(left) => setPrefs({ left })} />
        <Switch title="글 창 보이기" help="지금 보여 주는 문장을 작은 창에 띄웁니다." value={p.captions} onChange={(captions) => setPrefs({ captions })} />
      </section>
      <section aria-labelledby="about"><h2 id="about">이 앱에 대하여</h2>
        <details><summary>꼭 알아 둘 것</summary><div><ul>
          <li>이 수어는 컴퓨터가 만든 초안입니다. 한국수어의 문법과 표정을 다 담지 못합니다.</li><li>점선으로 두른 낱말은 농인이 아직 확인하지 않은 동작입니다.</li><li>병원, 경찰, 법원처럼 틀리면 안 되는 일에는 수어통역사를 부르세요. 손말이음센터는 국번 없이 107입니다.</li></ul></div></details>
        <details><summary>내 글과 영상은 어디로 가나요</summary><div><p>아무 데도 가지 않습니다. 글, 목소리, 얼굴과 손 영상은 모두 이 기기 안에서 처리합니다. 앱이 바깥과 주고받는 길은 막아 두었습니다.</p><p>카메라 영상은 동작을 읽은 뒤 지우고, 손과 몸의 움직임만 이 기기에 남깁니다.</p></div></details>
        <details><summary>컴퓨터에서 쓰는 글쇠</summary><div><ul><li>스페이스: 보기, 멈추기</li><li>왼쪽·오른쪽 화살표: 앞 낱말, 뒤 낱말</li></ul></div></details>
        <details><summary>자료를 만든 곳과 쓰는 조건</summary><div><ul>{SOURCES.map(([what, from, terms, url]) => <li key={what}><b>{what}</b><br /><a href={url} target="_blank" rel="noreferrer">{from}</a> ({terms})</li>)}</ul><p className="note">수어 자료 기준일: {lex?.date ?? '2026년'}. <a href="./licenses/README.txt" target="_blank" rel="noreferrer">사용 조건 원문</a></p></div></details>
      </section>
      <section className="group" aria-labelledby="mine"><h2 id="mine">이 기기에 저장한 것</h2><p>녹화한 동작 {signs}개, 고쳐 둔 문장 {lines}개</p><Btn kind="warn" icon="trash" disabled={!signs && !lines} onClick={() => setWipe(true)}>모두 지우기</Btn></section>
      {wipe && <Sheet title="저장한 것을 모두 지울까요?" onClose={() => setWipe(false)}><p>녹화한 동작 {signs}개와 고쳐 둔 문장 {lines}개를 지웁니다. 되돌릴 수 없습니다. 남기고 싶은 동작은 단어장에서 먼저 파일로 내보내세요.</p><div className="row"><Btn onClick={() => setWipe(false)}>그대로 두기</Btn><Btn kind="warn" icon="trash" onClick={() => { void clearAll().then(() => say('모두 지웠습니다.'), () => say('지우지 못했습니다.')); setWipe(false); }}>모두 지우기</Btn></div></Sheet>}
    </div>
  );
}
