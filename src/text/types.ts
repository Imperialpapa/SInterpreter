/** 수어 한 조각. 화면의 낱말 카드 하나이자, 아바타 동작 하나 */
export interface Gloss {
  /** 화면에 보이는 말 */ word: string;
  /** 한국수어사전 표제어 번호 */ no?: number;
  /** 지문자로 쓸 글 */ spell?: string;
  /** 수. '30', '010-1234' */ num?: string;
  /** 수에 붙는 단위 */ unit?: Unit;
  /** 같은 말의 다른 뜻(표제어 번호) */ senses?: number[];
  /** 원문에서의 위치 [시작, 끝) */ at?: [number, number];
  /** 이 말 뒤에서 잠깐 쉰다 (절이 끝나는 곳) */ rest?: boolean;
}
export const UNITS = ['시', '분', '월', '일', '년', '명', '살', '번', '층', '원', '개월', '시간', '주', '개'] as const;
export type Unit = (typeof UNITS)[number];

/** 문장의 표정: 보통, 예/아니요를 묻는 말, 무엇·언제·어디를 묻는 말 */
export type Mood = 'say' | 'askYesNo' | 'askWhat';
export interface Line {
  text: string; glosses: Gloss[]; mood: Mood;
  /** 옮기지 못하고 뺀 말 */ skipped?: string[];
  /** 누가 옮겼나: 규칙 초안, 전에 고쳐 둔 것, 지금 직접 고친 것 */ by: 'rule' | 'saved' | 'person';
}
