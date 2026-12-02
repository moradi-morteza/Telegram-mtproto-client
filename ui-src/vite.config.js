import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const generatedAssets = fileURLToPath(new URL('../public/assets', import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    react(),
    {
      name: 'clean-generated-ui-assets',
      apply: 'build',
      buildStart() {
        // Only clear Vite's generated directory before writing new
        // content-hashed bundles.
        rmSync(generatedAssets, { recursive: true, force: true });
      },
    },
  ],
  build: {
    outDir: fileURLToPath(new URL('../public', import.meta.url)),
    emptyOutDir: false,
    sourcemap: false,
  },
});
