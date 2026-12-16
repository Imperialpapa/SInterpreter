import { beforeAll, describe, expect, it } from 'vitest';
import { readNumber, toJamo } from '../src/text/hangul';
import { lineKey, splitText, type Translator } from '../src/text/translate';
import type { Line } from '../src/text/types';
import { loadLexicon, loadTranslator } from './helpers';

const lex = loadLexicon(); let tr: Translator;
beforeAll(async () => { tr = await loadTranslator(lex); });
const words = (l: Line) => l.glosses.map((g) => (g.num !== undefined ? `#${g.num}${g.unit ?? ''}` : g.spell ? `〔${g.spell}〕` : g.word));
const one = (s: string) => words(tr.line(s)).join(' ');

describe('한글', () => {
  it('글자를 자모로 푼다', () => { expect(toJamo('김민수')).toEqual([['ㄱ', 'ㅣ', 'ㅁ'], ['ㅁ', 'ㅣ', 'ㄴ'], ['ㅅ', 'ㅜ']]); expect(toJamo('값')).toEqual([['ㄱ', 'ㅏ', 'ㅂ', 'ㅅ']]); expect(toJamo('A1')).toEqual([['ㅇ', 'ㅔ'], ['ㅇ', 'ㅣ'], ['1']]); });
  it('수를 읽는다', () => { expect(readNumber('스물다섯')).toBe(25); expect(readNumber('이천이십육')).toBe(2026); expect(readNumber('3만')).toBe(30000); expect(readNumber('사과')).toBeNull(); });
});

describe('줄 나누기', () => {
  it('줄바꿈과 문장 부호로 나누고 소수점은 나누지 않는다', () => { expect(splitText('안녕.\n저녁때\n3.5도예요. 좋아요😀!')).toEqual(['안녕.', '저녁때', '3.5도예요.', '좋아요 !']); expect(splitText('  \n ')).toEqual([]); });
  it('띄어쓰기만 다른 문장은 같은 문장으로 본다', () => { expect(lineKey('저녁 때.')).toBe(lineKey('저녁때')); expect(lineKey('가요?')).not.toBe(lineKey('가요.')); });
});

describe('문장 바꾸기', () => {
  it.each([
    ['안녕하세요.', '안녕하세요'], ['제 이름은 김민수입니다.', '저 이름 〔김민수〕'], ['이름이 뭐예요?', '이름 뭐'], ['몇 시에 만날까요?', '만나다 시간 몇'], ['아직 안 먹었어요.', '아직 먹다 않다'],
    ['오후 3시 30분에 학교 앞에서 만나요.', '오후 #3시 #30분 학교 앞 만나다'], ['저는 스물다섯 살이에요.', '저 #25살'], ['커피 두 잔 주세요.', '커피 #2 주다 부탁'], ['저는 소리를 못 들어요.', '저 소리 못하다'],
    ['수어를 배우고 싶어요.', '수어 배우다 싶다'], ['감기에 걸려서 약을 먹어야 해요.', '감기 걸리다 때문 약 먹다 꼭'], ['들어가면 안 돼요.', '들어가다 안 됨'], ['여기 앉아도 돼요?', '여기 앉다 괜찮다'], ['수어를 할 수 있어요?', '수어 할 수 있다'],
    ['비가 오면 우산을 쓰세요.', '비 -면 우산'], ['내일은 회사에 가지 않아요.', '내일 회사 가다 않다'], ['119에 신고해 주세요.', '#1-1-9 신고하다 부탁'], ['장애인의 날은 4월 20일입니다.', '장애인 날 #4월 #20일'], ['나 보기가 역겨워', '나 보다 역겹다'],
    ['눈이 아파요.', '눈 아프다'], ['봄비라는 시를 읽었어요.', '시 이름 〔봄비〕 읽다 끝'], ['봄이란 노래를 듣습니다.', '노래 이름 봄 듣다'],
    ['국이 짜요.', '국 짜다'], ['화가 났어요.', '화'], ['무서운 꿈을 꿨어요.', '무섭다 꿈'], ['휠체어가 필요해요.', '휠체어 필요'], ['서류를 떼러 왔어요.', '서류 떼다 오다 끝'], ['분리수거는 어떻게 해요?', '나누다 버리다 하다 어떻다'], ['내일 오전 9시까지 오세요.', '내일 오전 #9시 까지 오다'], ['날이 추우니까 따뜻하게 입으세요.', '날 춥다 때문 따뜻하다 입다'], ['저 사람은 누구예요?', '저것 사람 누구'], ['시간이 없어서 못 갔어요.', '시간 없다 때문 가다 못하다'],
  ])('%s', (text, want) => { expect(one(text)).toBe(want); });
  it('같은 글자라도 앞뒤 말로 뜻을 고른다', () => {
    const no = (s: string, w: string) => tr.line(s).glosses.find((g) => g.word === w)?.no;
    expect(no('눈이 와요', '눈')).toBe(5398); expect(no('눈이 아파요', '눈')).toBe(5397); expect(no('배를 타고 가요', '배')).toBe(7846); expect(no('배가 아파요', '배')).toBe(7847); expect(no('친구에게 사과를 했어요', '사과')).toBe(9917); expect(no('사과를 먹어요', '사과')).toBe(11864);
    expect(no('값이 싸요', '싸다')).toBe(9245); expect(no('짐을 싸요', '싸다')).toBe(3747);
  });
  it('묻는 말의 표정을 가린다', () => { const m = (s: string) => tr.line(s).mood; expect(m('밥 먹었어요?')).toBe('askYesNo'); expect(m('어디예요?')).toBe('askWhat'); expect(m('추우니까')).toBe('say'); expect(m('어디로 가십니까')).toBe('askWhat'); expect(m('학교에서 만나요.')).toBe('say'); });
  it('원문에서의 자리를 알려 준다', () => { const text = '저는 어제 학교에 갔어요.', l = tr.line(text); for (const g of l.glosses) { expect(g.at, g.word).toBeDefined(); expect(text.slice(...g.at!).length).toBeGreaterThan(0); } expect(text.slice(...l.glosses.find((g) => g.word === '학교')!.at!)).toBe('학교에'); });
  it('전에 고쳐 둔 문장은 그대로 쓴다', async () => { const { Translator: T } = await import('../src/text/translate'); const { Garu } = await import('garu-ko'); const mine = [{ word: '손', no: 12255 }]; const t = new T(await Garu.load(), lex, (k) => (k === lineKey('안녕하세요') ? mine : undefined)); expect(t.line('안녕하세요.')).toMatchObject({ by: 'saved', glosses: mine }); });
  it('이상한 글에도 멈추지 않는다', () => { for (const s of ['ㅋㅋㅋ', '???', '12:99', 'https://a.b/c?d=1', '가'.repeat(400), '...', 'ㅏ', '①②', '１２３', '3 4 5 6', '안 안 못 못', '요 요', '까 까까', '의의의의']) expect(() => tr.text(s)).not.toThrow(); });
});
