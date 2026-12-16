/** models: 인식기가 있는 길(/…/models/). 일꾼은 다른 폴더에 있어서 스스로 알 수 없다 */
export type ToWorker = { type: 'run'; id: number; audio: Float32Array; models: string };
export type FromWorker =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'partial'; id: number; text: string }
  | { type: 'done'; id: number; text: string }
  | { type: 'error'; id?: number; message: string };
