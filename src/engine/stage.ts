import { Color, DirectionalLight, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer, type Material, type Mesh, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import simpleUrl from '../assets/avatar/signer.glb?url';
import womanUrl from '../assets/avatar/woman.glb?url';
import { dress, roomLight } from './look';

/** 고를 수 있는 아바타: 사람처럼 만든 여성, 그림처럼 단순한 모습 */
const AVATARS = { woman: womanUrl, simple: simpleUrl };
export type AvatarName = keyof typeof AVATARS;

export interface View { /** 화면 가운데 높이(m) */ y: number; /** 세로로 보이는 범위(m) */ height: number; /** 가로로 꼭 보여야 하는 범위(m) */ width: number; /** 옆으로 돌려 보기(도) */ turn: number; /** 아래쪽에서 글 창이 덮는 높이(픽셀). 손은 늘 그 위에 보이게 한다 */ pad: number }
/** 머리부터 허리 아래까지, 양팔을 벌려도 잘리지 않는 크기 */
export const SIGNING_VIEW: View = { y: 1.375, height: 0.98, width: 0.9, turn: 0, pad: 0 };
/** 글 창 위에 남겨야 하는 범위. 모은 동작을 모두 재어 보면 손은 0.98m(배)와 1.84m(머리 위) 사이에 있다 */
export const ABOVE_TEXT = { y: 1.425, height: 0.88 };

const FOV = 20;

export async function loadAvatar(name: AvatarName, onProgress?: (ratio: number) => void): Promise<Object3D> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(AVATARS[name], (e) => e.total && onProgress?.(e.loaded / e.total));
  dress(gltf.scene); return gltf.scene;
}

export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 20);
  readonly renderer: WebGLRenderer;
  private readonly key: DirectionalLight;
  view: View = { ...SIGNING_VIEW }; private avatar: Object3D | null = null;
  private w = 1; private h = 1;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: { preserve?: boolean; shadows?: boolean; antialias?: boolean } = {}) {
    this.renderer = new WebGLRenderer({ canvas, antialias: opts.antialias ?? true, alpha: false, preserveDrawingBuffer: opts.preserve ?? false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = opts.shadows ?? true; this.renderer.shadowMap.type = PCFShadowMap;
    // 손과 몸 사이의 거리가 그림자로 보이도록 위쪽 앞에서 비춘다
    const room = () => { this.scene.environment = roomLight(this.renderer); }; room(); this.scene.environmentIntensity = 0.6;
    canvas.addEventListener('webglcontextrestored', room); // 휴대폰이 그래픽 기억 장치를 비웠다가 돌려주면 이 빛만 사라져 얼굴이 어두워진다
    const key = this.key = new DirectionalLight(0xfff3e6, 2.45); key.position.set(-1.4, 2.5, 2.7); key.target.position.set(0, 1.25, 0);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012; key.shadow.radius = 5;
    const c = key.shadow.camera; c.left = -0.75; c.right = 0.75; c.top = 0.75; c.bottom = -0.75; c.near = 1; c.far = 6;
    const fill = new DirectionalLight(0xeaf2ff, 0.45); fill.position.set(2, 1.6, 2.2);
    const rim = new DirectionalLight(0xffffff, 1.1); rim.position.set(1.4, 2.8, -2.2); // 머리와 어깨가 배경에서 떨어져 보이게
    this.scene.add(key, key.target, fill, rim);
    this.setBackground('#dfe7e5');
  }

  /** 아바타를 세운다. 먼저 있던 아바타는 치운다 */
  add(avatar: Object3D) {
    this.avatar?.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; m.geometry.dispose(); const mat = m.material as Material; for (const t of Object.values(mat) as (Texture | null)[]) if (t?.isTexture) { t.dispose(); (t.image as Partial<ImageBitmap>).close?.(); } mat.dispose(); });
    this.avatar?.removeFromParent(); this.avatar = avatar; this.scene.add(avatar);
  }
  setBackground(color: string) { this.scene.background = new Color(color); }
  setShadows(on: boolean) { this.key.castShadow = on; }

  resize(width: number, height: number, pixelRatio = 1) {
    this.w = width; this.h = height;
    this.renderer.setPixelRatio(pixelRatio); this.renderer.setSize(width, height, false); this.frameCamera();
  }
  setView(v: Partial<View>) { Object.assign(this.view, v); this.frameCamera(); }

  private frameCamera() {
    const { y, height, width, turn, pad } = this.view, aspect = this.w / this.h, free = Math.max(0.4, 1 - pad / this.h);
    const visible = Math.max(height / free, width / aspect); // 좁은 화면에서는 가로 폭을 먼저 지킨다
    const dist = visible / 2 / Math.tan((FOV / 2) * Math.PI / 180); const a = turn * Math.PI / 180;
    // 세로로 긴 화면에서 남는 공간은 아래로 보낸다(머리 위 여백을 일정하게)
    const top = y + height / 2, cy = top - visible / 2;
    this.camera.aspect = aspect; this.camera.position.set(Math.sin(a) * dist, cy + 0.03, Math.cos(a) * dist);
    this.camera.lookAt(new Vector3(0, cy, 0)); this.camera.updateProjectionMatrix();
  }
  render() { this.renderer.render(this.scene, this.camera); }
  /** 그래픽 기억 장치를 바로 돌려준다. 휴대폰은 넉넉하지 않다 */
  dispose() { this.renderer.dispose(); this.renderer.forceContextLoss(); }
}
