import { BackSide, BufferAttribute, Color, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene, ShaderChunk, SphereGeometry, type MeshStandardMaterial, type Object3D, type Texture, type WebGLRenderer } from 'three';

// 아바타가 사람처럼 보이게 하는 빛과 살결. 그림 파일만으로는 플라스틱 인형처럼 보인다.

/** 크고 부드러운 조명을 둔 방. 눈동자와 살, 머리카락에 은은하게 비친다 */
export function roomLight(renderer: WebGLRenderer): Texture {
  const room = new Scene(), wall = new SphereGeometry(8, 24, 16), p = wall.getAttribute('position'), tint = new Float32Array(p.count * 3), c = new Color(), floor = new Color(0.34, 0.31, 0.29), middle = new Color(0.62, 0.63, 0.65), ceiling = new Color(1.25, 1.27, 1.3);
  for (let i = 0; i < p.count; i++) { const h = p.getY(i) / 8; c.copy(middle).lerp(h > 0 ? ceiling : floor, Math.min(1, Math.abs(h) * 1.4)).toArray(tint, i * 3); }
  wall.setAttribute('color', new BufferAttribute(tint, 3)); room.add(new Mesh(wall, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const lamp = (w: number, h: number, x: number, y: number, z: number, power: number) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(1, 0.97, 0.93).multiplyScalar(power) })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  lamp(3.2, 3.2, -3.2, 3.6, 4.4, 7); lamp(2, 4, 5.2, 1, 3, 2.2);
  const made = new PMREMGenerator(renderer), light = made.fromScene(room, 0.03, 0.1, 100, { size: 64 }).texture; made.dispose();
  room.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as MeshBasicMaterial).dispose(); } }); return light;
}

/** 빛이 살 속에서 번지면 그늘의 가장자리가 붉고 부드러워진다 */
const FLESH = ShaderChunk.lights_physical_pars_fragment
  .replace('vec3 irradiance = dotNL * directLight.color;', `vec3 irradiance = dotNL * directLight.color;
	vec3 around = vec3( 0.34, 0.15, 0.09 ), soft = saturate( ( dot( geometryNormal, directLight.direction ) + around ) / ( 1.0 + around ) ) * directLight.color;`)
  .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF', 'reflectedLight.directDiffuse += soft * diffuseBRDF');

/** 재질의 이름을 보고 살, 머리카락, 눈에 맞게 손본다 */
export function dress(avatar: Object3D) {
  avatar.traverse((o) => {
    const mesh = o as Mesh; if (!mesh.isMesh) return; const m = mesh.material as MeshStandardMaterial; mesh.castShadow = !m.transparent; mesh.receiveShadow = true;
    if (/skin|body/.test(m.name)) { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', FLESH); }; m.customProgramCacheKey = () => 'flesh'; if (m.map) m.map.anisotropy = 4; }
  });
}
