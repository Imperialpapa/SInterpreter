import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Garu } from 'garu-ko';
import { Rig } from '../src/engine/rig';
import type { AvatarName } from '../src/engine/stage';
import { Lexicon } from '../src/text/lexicon';
import { Translator } from '../src/text/translate';

const file = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url));
export const readText = (p: string) => file(p).toString('utf8');
export const loadLexicon = () => new Lexicon(JSON.parse(readText('src/assets/words/words.json')));
export const loadTranslator = async (lex = loadLexicon()) => new Translator(await Garu.load(), lex);

/** 아바타 파일에서 그림을 떼고 뼈와 살만 읽는다 (그림은 브라우저에서만 풀린다) */
export async function loadRig(who: AvatarName = 'woman'): Promise<Rig> {
  const glb = file(`src/assets/avatar/${{ woman: 'woman', simple: 'signer' }[who]}.glb`), size = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + size).toString('utf8')), bin = glb.subarray(20 + size);
  delete json.images; delete json.textures; delete json.samplers; json.materials = json.materials?.map((m: { name?: string }) => ({ name: m.name }));
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (json[k]) json[k] = json[k].filter((x: string) => !/texture|KHR_materials/i.test(x));
  let head = Buffer.from(JSON.stringify(json)); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  const out = Buffer.alloc(20); out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(20 + head.length + bin.length, 8); out.writeUInt32LE(head.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  const all = Buffer.concat([out, head, bin]); await MeshoptDecoder.ready;
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer, '');
  return new Rig(gltf.scene);
}
