import { defineConfig } from 'vite';

/**
 * DRACOLoader が既定値として参照するデコーダの複製（約1.3MB）を dist/assets から除く。
 * 実際に使うのは assets_web/draco/ → dist/draco/ のほう。
 */
const dropBundledDraco = () => ({
  name: 'drop-bundled-draco',
  generateBundle(_, bundle) {
    for (const file of Object.keys(bundle)) if (/draco_(decoder|wasm_wrapper)/.test(file)) delete bundle[file];
  },
});

export default defineConfig({
  base: './',
  publicDir: 'assets_web',
  plugins: [dropBundledDraco()],
  build: { chunkSizeWarningLimit: 800 },
});
