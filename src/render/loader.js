import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

// assets_web/ は Vite の publicDir なので、dist/ 直下へそのままコピーされる。
// ページのURLからの相対で解決し、GitHub Pages のサブフォルダでも動くようにする。
const asset = (path) => new URL(path, document.baseURI).href;

/** キャラのGLBをまとめて読み込む。戻り値: { 名前: Root } */
export async function loadCharacters(names) {
  const draco = new DRACOLoader().setDecoderPath(asset('draco/'));
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    const roots = await Promise.all(
      names.map(async (name) => {
        const gltf = await loader.loadAsync(asset(`chars/${name}.glb`));
        const root = gltf.scene.getObjectByName('Root');
        if (!root) throw new Error(`${name}.glb に Root がありません`);
        root.removeFromParent();
        return [name, root];
      }),
    );
    return Object.fromEntries(roots);
  } finally {
    draco.dispose(); // デコード用ワーカーを止める
  }
}
