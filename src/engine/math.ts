import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * 좌표 약속
 *  - 세계 좌표: 아바타는 +Z(보는 사람 쪽)를 본다. 아바타의 오른쪽은 -X.
 *  - 수어 좌표(동작을 적을 때): [오른쪽, 위, 밖] 순서. 사전 설명의 '오른쪽·위·밖'과 같다.
 */
export type SignVec = readonly [right: number, up: number, out: number];

export const toWorld = (v: SignVec, scale = 1, out = new Vector3()) => out.set(-v[0] * scale, v[1] * scale, v[2] * scale);

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const DEG = Math.PI / 180;

/** 사람 팔처럼 부드럽게 출발하고 멈추는 곡선 (minimum jerk) */
export const minJerk = (t: number) => { const u = clamp(t, 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
export const smooth = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

const _m = new Matrix4(), _x = new Vector3(), _z = new Vector3(), _d = new Vector3(), _h = new Vector3();

/** 방향 d와 회전축 h로 만든 오른손 좌표계의 회전 */
export function frame(d: Vector3, h: Vector3, out = new Quaternion()) {
  _d.copy(d).normalize();
  _h.copy(h).addScaledVector(_d, -h.dot(_d)).normalize();
  _z.crossVectors(_h, _d);
  return out.setFromRotationMatrix(_m.makeBasis(_h, _d, _z));
}

/** 손끝 방향 f, 손바닥이 향하는 방향 n으로 손의 자세를 만든다. y=손끝, z=손바닥 */
export function handQuat(f: Vector3, n: Vector3, out = new Quaternion()) {
  _d.copy(f).normalize();
  _z.copy(n).addScaledVector(_d, -n.dot(_d));
  if (_z.lengthSq() < 1e-8) _z.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _z.normalize();
  _x.crossVectors(_d, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _d, _z));
}

/** 축 u를 중심으로 한 비틀림 각 (-PI..PI) */
export function twistAngle(q: Quaternion, u: Vector3) {
  const a = 2 * Math.atan2(q.x * u.x + q.y * u.y + q.z * u.z, q.w);
  return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a;
}
