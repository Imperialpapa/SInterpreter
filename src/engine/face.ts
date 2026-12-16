/** 표정 = 얼굴 근육 이름(ARKit 52종)과 세기(0~1). 수어에서 표정은 문법이기도 하다. */
export type FaceWeights = Readonly<Record<string, number>>;

const both = (o: Record<string, number>) => { const r: Record<string, number> = {}; for (const [k, v] of Object.entries(o)) if (k.endsWith('*')) { r[k.slice(0, -1) + 'Left'] = v; r[k.slice(0, -1) + 'Right'] = v; } else r[k] = v; return r; };

export const FACES = {
  /** 평소 얼굴: 무표정이 굳어 보이지 않도록 아주 옅은 미소 */
  calm: both({ 'mouthSmile*': 0.16, browInnerUp: 0.08, 'browOuterUp*': 0.06, 'eyeWide*': 0.05 }),
  smile: both({ 'mouthSmile*': 0.62, 'cheekSquint*': 0.4, 'eyeSquint*': 0.22, browInnerUp: 0.12, jawOpen: 0.05 }),
  bright: both({ 'mouthSmile*': 0.78, 'cheekSquint*': 0.5, 'eyeSquint*': 0.2, 'browOuterUp*': 0.35, jawOpen: 0.12 }),
  sad: both({ browInnerUp: 0.85, 'mouthFrown*': 0.6, mouthShrugLower: 0.35, 'eyeSquint*': 0.15, 'eyeLookDown*': 0.25 }),
  strain: both({ 'browDown*': 0.75, 'eyeSquint*': 0.6, 'mouthPress*': 0.45, 'mouthFrown*': 0.35, 'cheekSquint*': 0.35, 'noseSneer*': 0.25 }),
  moved: both({ browInnerUp: 0.7, 'browOuterUp*': 0.2, jawOpen: 0.2, mouthFunnel: 0.16, 'mouthSmile*': 0.2, 'eyeWide*': 0.2 }),
  /** 예/아니요로 답하는 물음: 눈썹을 올린다 */
  askYesNo: both({ 'browOuterUp*': 0.85, browInnerUp: 0.75, 'eyeWide*': 0.5 }),
  /** 무엇·어디·왜를 묻는 물음: 눈썹을 모은다 */
  askWhat: both({ 'browDown*': 0.55, browInnerUp: 0.35, 'eyeSquint*': 0.25, 'mouthPucker': 0.12 }),
  firm: both({ 'browDown*': 0.35, 'mouthPress*': 0.3, 'eyeWide*': 0.15 }),
  no: both({ 'browDown*': 0.45, 'mouthFrown*': 0.4, 'mouthPress*': 0.25 }),
  think: both({ 'browDown*': 0.2, browInnerUp: 0.2, 'eyeLookUp*': 0.35, 'mouthPress*': 0.2 }),
  sorry: both({ browInnerUp: 0.75, 'mouthFrown*': 0.3, 'mouthPress*': 0.25, 'eyeSquint*': 0.1 }),
  pain: both({ 'browDown*': 0.8, browInnerUp: 0.4, 'eyeSquint*': 0.75, 'mouthStretch*': 0.5, 'mouthFrown*': 0.4, 'noseSneer*': 0.4, jawOpen: 0.08 }),
  /** 입으로 '파' 하고 내는 모양 */
  pa: both({ jawOpen: 0.42, 'mouthStretch*': 0.15, 'mouthUpperUp*': 0.2, 'mouthLowerDown*': 0.25, browInnerUp: 0.15 }),
  asleep: both({ 'eyeBlink*': 1, 'mouthSmile*': 0.08, browInnerUp: 0.1 }),
} satisfies Record<string, FaceWeights>;
export type FaceName = keyof typeof FACES;
