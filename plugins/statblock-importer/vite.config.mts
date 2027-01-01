import react from '@vitejs/plugin-react';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { bundleChecks } from './vite/bundleChecks.mts';
import { figureModelBundle } from './vite/figureModel.mts';
import { mupdfBundle } from './vite/mupdfBundle.mts';
import { reactDomScripts } from './vite/reactDomScripts.mts';
import { tesseractBundle } from './vite/tesseractBundle.mts';

const root = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
// These modules only compute their exports, through calls Rollup cannot see into (Atlas's statblock model, the readers'
// tables); free of side effects, one that no part of a build uses is left out of it, as is an inline worker none uses.
const PURE_SOURCES = ['src/atlasModel', 'src/detect', 'src/scan', 'src/textReader'].map((dir) => path.join(root, dir) + path.sep);
const treeshake = { moduleSideEffects: (id: string): boolean => !(PURE_SOURCES.some((dir) => id.startsWith(dir)) || /[?&]worker&inline$/.test(id)) };
// Whether the build extracts statblocks (`src/plugin/extracts.ts`): `ASI_EXTRACTS=off` builds the plugin that reads books
// and makes tokens, the release, whose manifest ships as it is; any other value, or none, the whole plugin, whose manifest
// says it reads statblocks. The directory reads the repository's manifest.json, so that file describes the release.
const extracts = process.env.ASI_EXTRACTS !== 'off';
const EXTRACTS_DESCRIPTION = 'Reads the statblocks of a PDF you own into Atlas VTT statblock notes, offline and without any network access.';
const BANNER = extracts
  ? `/*! Atlas Books — Copyright (C) 2026 Fabian Urbanek
 * SPDX-License-Identifier: AGPL-3.0-only
 * Contains MuPDF (AGPL-3.0-or-later, Artifex Software, Inc.): the unmodified wasm of the npm
 * package mupdf, gzipped and base64-encoded.
 * Contains the weights of MobileSAM and HQ-SAM light (Apache-2.0), rounded, gzipped and base64-encoded.
 * Contains Tesseract OCR with Leptonica (Apache-2.0 and BSD-2-Clause): the unmodified wasm of the
 * npm package tesseract.js-core, and the LSTM part of Tesseract's English language data
 * (Apache-2.0) from the npm package @tesseract.js-data/eng, both gzipped and base64-encoded.
 */`
  : `/*! Atlas Books — Copyright (C) 2026 Fabian Urbanek
 * SPDX-License-Identifier: AGPL-3.0-only
 * Contains MuPDF (AGPL-3.0-or-later, Artifex Software, Inc.): the unmodified wasm of the npm
 * package mupdf, gzipped and base64-encoded.
 * Contains the weights of MobileSAM and HQ-SAM light (Apache-2.0), rounded, gzipped and base64-encoded.
 */`;

export default defineConfig({
  root,
  plugins: [mupdfBundle(), tesseractBundle(), reactDomScripts(), react(), bundleChecks(path.join(root, 'manifest.json'), extracts ? EXTRACTS_DESCRIPTION : null, !extracts)],
  // The workers are ES module workers: MuPDF's module awaits its wasm at the top level.
  worker: { format: 'es', plugins: () => [mupdfBundle(), figureModelBundle(), tesseractBundle()], rollupOptions: { treeshake, output: { inlineDynamicImports: true } } },
  define: {
    'process.env.NODE_ENV': JSON.stringify(isProduction ? 'production' : 'development'),
    __ASI_EXTRACTS__: JSON.stringify(extracts),
  },
  css: {
    // Inline, so Vite looks for no PostCSS config in the folders above (Atlas's, in its repository).
    postcss: {},
    preprocessorOptions: {
      scss: { quietDeps: true, silenceDeprecations: ['import', 'legacy-js-api'] },
    },
  },
  build: {
    outDir: path.join(root, 'dist'),
    // Obsidian's Electron; MuPDF's module needs top-level await.
    target: 'es2022',
    emptyOutDir: true,
    sourcemap: false,
    minify: isProduction,
    lib: { entry: path.join(root, 'main.ts'), formats: ['cjs'], fileName: () => 'main.js' },
    rollupOptions: {
      treeshake,
      external: ['obsidian', 'electron', ...builtinModules],
      output: {
        banner: BANNER,
        exports: 'named',
        inlineDynamicImports: true,
        entryFileNames: 'main.js',
        assetFileNames: (asset) => (asset.names.some((name) => name.endsWith('.css')) ? 'styles.css' : '[name][extname]'),
      },
    },
  },
});
