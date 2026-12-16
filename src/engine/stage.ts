import {
  AmbientLight, Color, DirectionalLight, HemisphereLight, Mesh, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import avatarUrl from '../assets/avatar/signer.glb?url';

export interface View { /** 화면 가운데 높이(m) */ y: number; /** 세로로 보이는 범위(m) */ height: number; /** 가로로 꼭 보여야 하는 범위(m) */ width: number; /** 옆으로 돌려 보기(도) */ turn: number; /** 아래쪽에서 글 창이 덮는 높이(픽셀). 손은 늘 그 위에 보이게 한다 */ pad: number }
/** 머리부터 허리 아래까지, 양팔을 벌려도 잘리지 않는 크기 */
export const SIGNING_VIEW: View = { y: 1.375, height: 0.98, width: 0.9, turn: 0, pad: 0 };
/** 글 창 위에 남겨야 하는 범위. 모은 동작을 모두 재어 보면 손은 0.98m(배)와 1.84m(머리 위) 사이에 있다 */
export const ABOVE_TEXT = { y: 1.425, height: 0.88 };

const FOV = 20;

export async function loadAvatar(onProgress?: (ratio: number) => void): Promise<Object3D> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(avatarUrl, (e) => e.total && onProgress?.(e.loaded / e.total));
  return gltf.scene;
}

export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 20);
  readonly renderer: WebGLRenderer;
  private readonly key: DirectionalLight;
  view: View = { ...SIGNING_VIEW };
  private w = 1; private h = 1;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: { preserve?: boolean; shadows?: boolean; antialias?: boolean } = {}) {
    this.renderer = new WebGLRenderer({ canvas, antialias: opts.antialias ?? true, alpha: false, preserveDrawingBuffer: opts.preserve ?? false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = opts.shadows ?? true; this.renderer.shadowMap.type = PCFShadowMap;
    // 손과 몸 사이의 거리가 그림자로 보이도록 위쪽 앞에서 비춘다
    this.scene.add(new HemisphereLight(0xffffff, 0xb9c4c8, 1.55), new AmbientLight(0xffffff, 0.35));
    const key = this.key = new DirectionalLight(0xfffaf2, 2.1); key.position.set(-0.9, 3.0, 2.4); key.target.position.set(0, 1.25, 0);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012; key.shadow.radius = 5;
    const c = key.shadow.camera; c.left = -0.75; c.right = 0.75; c.top = 0.75; c.bottom = -0.75; c.near = 1; c.far = 6;
    const fill = new DirectionalLight(0xf2f7ff, 0.7); fill.position.set(2, 1.6, 2.2);
    this.scene.add(key, key.target, fill);
    this.setBackground('#dfe7e5');
  }

  add(avatar: Object3D) {
    avatar.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    this.scene.add(avatar);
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
  dispose() { this.renderer.dispose(); }
}
