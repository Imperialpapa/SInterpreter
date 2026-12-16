import { useState } from 'react';
import { convert, lexicon, MAX_TEXT, SAMPLE, say, setText, useApp } from './state';
import { Btn, PickFile } from './bits';
import { Voice } from './Voice';

/** 첫 화면: 글을 쓰거나, 말하거나, 파일을 넣는다 */
export function Write() {
  const { text, busy } = useApp(), [voice, setVoice] = useState<{ file?: File } | null>(null), over = text.trim().length > MAX_TEXT;
  const pick = async (f: File) => {
    if (/^(audio|video)\//.test(f.type) || /\.(mp3|m4a|wav|ogg|webm|mp4|aac|flac|amr|3gp)$/i.test(f.name)) return setVoice({ file: f });
    if (f.size > 200_000 || !/\.(txt|md|csv)$/i.test(f.name) && !f.type.startsWith('text/')) return say('글(txt)이나 소리(mp3, m4a, wav) 파일을 골라 주세요.');
    const raw = await f.arrayBuffer(); let t = new TextDecoder('utf-8').decode(raw); if (t.includes('\ufffd')) t = new TextDecoder('euc-kr').decode(raw); setText(t.trim()); say('파일의 글을 넣었습니다.');
  };
  return (
    <>
      <div className="body">
        <div className="write">
          <label htmlFor="text">수어로 바꿀 글</label>
          <textarea id="text" value={text} placeholder="여기에 글을 쓰세요" aria-describedby="count" aria-invalid={over} lang="ko" autoCapitalize="off" onFocus={() => void lexicon().catch(() => undefined)} onChange={(e) => setText(e.target.value)} />
          <p id="count" className={`count ${over ? 'over' : ''}`}><span>{over ? `${MAX_TEXT}자까지 됩니다. 나누어 넣어 주세요.` : ''}</span><span>{text.trim().length} / {MAX_TEXT}자</span></p>
        </div>
        <div className="three">
          <Btn icon="mic" onClick={() => setVoice({})}>말하기</Btn>
          <PickFile icon="file" accept=".txt,text/plain,audio/*,video/*,.m4a,.mp3,.wav" onPick={pick}>파일 넣기</PickFile>
          {text.trim() ? <Btn icon="trash" onClick={() => { setText(''); document.getElementById('text')?.focus(); }}>모두 지우기</Btn> : <Btn icon="pen" onClick={() => setText(SAMPLE)}>예문 넣기</Btn>}
        </div>
      </div>
      <div className="bar"><Btn kind="main" aria-disabled={!text.trim() || over} disabled={busy} onClick={() => (text.trim() ? !over && void convert() : say('먼저 글을 넣어 주세요.'))}>{busy ? '수어로 바꾸는 중입니다' : '수어로 바꾸기'}</Btn></div>
      {voice && <Voice file={voice.file} onClose={() => setVoice(null)} onText={(t) => { const before = voice.file ? '' : text.trim(); setText(before ? `${before}\n${t}` : t); setVoice(null); say('글을 확인해 주세요. 틀린 곳은 고칠 수 있습니다.'); }} />}
    </>
  );
}
