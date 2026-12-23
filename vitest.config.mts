import { createHash } from 'node:crypto';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { fileURLToPath } from 'node:url';
import { lazyInlineWorkers } from './vite/lazy-inline-workers.mts';
import { importerProjects } from './plugins/statblock-importer/vitest.config.mts';

const alias = {
  '@': '/src',
  src: '/src',
  obsidian: '/tests/mocks/obsidian.ts',
  // Its `main` is a UMD bundle that Node loads with a second, CommonJS copy of pixi.js; the ESM build shares the app's.
  // A path on disk: the browser project's dependency optimizer reads it as one, and finds no `/node_modules` at the disk's root.
  'pixi-viewport': fileURLToPath(new URL('./node_modules/pixi-viewport/dist/pixi_viewport.js', import.meta.url)),
};

/**
 * Test files that take a CI runner ten seconds or more each (the dungeon generator's invariants over
 * hundreds of seeded dungeons, the Spectral Engine on drawn maps, visibility sweeps, wall sealing on
 * hostile inputs, property and fuzz tests): the `slow` project, run only by hand (`npm run test:slow`)
 * when the code they cover changes. Never in CI: they held the unit shards at their 15 minute limit.
 */
const SLOW_TEST_FILES = [
  'tests/unit/dungeons/**/*.test.{ts,tsx}',
  'tests/unit/dungeonWizard.test.tsx',
  'tests/unit/spectralEngine/{drawnGrids,irregularGrids,askewMaps,detectGridInImage,printedMaps}.test.ts',
  'tests/unit/visibility{Culling,CullingLarge,CullingControls,Timing,Rules}.test.ts',
  'tests/unit/sceneModelControls.test.ts',
  'tests/unit/mapTokenReadsLint.test.ts',
  'tests/unit/dependencyBoundaryEnforcement.test.ts',
  'tests/unit/historyParityFixtures.test.ts',
  'tests/unit/levels/artRaster.test.ts',
  'tests/unit/online/movement/wallCollision.test.ts',
  'tests/unit/resourceReadingsRandomLong.test.ts',
  'tests/unit/measuredDistanceAcrossMap.test.ts',
  'tests/unit/statblocks/notes/frontmatterPatch.{property,corpus}.test.ts',
  'src/app/lighting/__tests__/sealWalls{Rays,Hostile,Crowded}.test.ts',
];

/**
 * Wall-clock budgets (the generator's percentiles, a cave outline's trace): the `perf` project, run
 * alone on one worker (`npm run test:perf`). Beside the parallel load of a whole suite they tripped
 * while passing alone, so no other project holds a timing assertion.
 */
const PERF_TEST_FILES = ['tests/perf/**/*.perf.test.ts'];

export default defineConfig({
  // Dev tooling (e.g. disk-backed template loading) is enabled under test so
  // the maintainer-facing code paths are exercised. Mirrors the Vite `define`.
  define: {
  },
  resolve: { alias },
  // The tests run inline workers with the bundle's `sharedWorker` export (`vite/lazy-inline-workers.mts`).
  plugins: [lazyInlineWorkers()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          // A test that needs a DOM says so on its first line: `// @vitest-environment jsdom`. jsdom costs a file about 0.4 s.
          environment: 'node',
          // Threads hand modules to the workers over a MessagePort, much cheaper than forks' IPC; most of a run is imports.
          pool: 'threads',
          // A CI runner is several times slower than a developer's machine; the dungeon suites take seconds a test there.
          testTimeout: process.env.CI ? 30_000 : 5_000,
          globals: true,
          setupFiles: ['./tests/setup/obsidianDom.ts', './tests/setup/domHost.ts'],
          // Agents' worktrees in `.claude/` hold whole copies of the repository. A companion plugin in `plugins/` runs its
          // own tests, with its own Obsidian mock (`importerProjects`).
          exclude: ['**/node_modules/**', '**/.claude/**', 'plugins/**', '**/*.gpu.test.ts', ...SLOW_TEST_FILES, ...PERF_TEST_FILES],
        },
      },
      // The statblock importer (plugins/statblock-importer) brings its own test config and Obsidian mock.
      ...importerProjects,
      {
        extends: true,
        test: {
          name: 'slow',
          environment: 'node',
          pool: 'threads',
          testTimeout: 120_000,
          globals: true,
          setupFiles: ['./tests/setup/obsidianDom.ts', './tests/setup/domHost.ts'],
          include: SLOW_TEST_FILES,
          exclude: ['**/node_modules/**', '**/.claude/**', '**/*.gpu.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'perf',
          environment: 'node',
          pool: 'threads',
          maxWorkers: 1,
          fileParallelism: false,
          testTimeout: 300_000,
          globals: true,
          setupFiles: ['./tests/setup/obsidianDom.ts', './tests/setup/domHost.ts'],
          include: PERF_TEST_FILES,
          exclude: ['**/node_modules/**', '**/.claude/**'],
        },
      },
      {
        extends: true,
        // Found only while a test runs, a dependency reloads that test: the Obsidian mock imports
        // `yaml`, the app manager's test `pixi-viewport`, the dice morph test React's DOM. MuPDF (the importer's art
        // bitmaps test) awaits at its top level, which pre-bundling refuses. The importer's browser tests mount its whole
        // UI: what that imports is named too, or a file's first run on a cache without it bundles it mid-test and loads
        // React twice.
        optimizeDeps: {
          include: [
            'yaml', 'pixi-viewport', 'eventemitter3', 'react', 'react-dom', 'react-dom/client', 'react/jsx-dev-runtime',
            '@radix-ui/react-tooltip', '@tanstack/react-virtual', 'clsx', 'framer-motion', 'lucide-react', 'tailwind-merge', 'zustand', 'zustand/vanilla',
          ],
          exclude: ['mupdf'],
        },
        // Checkouts that share one node_modules (a worktree's is a link to another's) would share this cache, and
        // one checkout's run re-bundling it reloads the tests of another's mid-run: each checkout keeps its own.
        cacheDir: `node_modules/.vite-${createHash('sha1').update(process.cwd()).digest('hex').slice(0, 8)}`,
        test: {
          name: 'gpu',
          // Obsidian's helpers on the DOM (`createEl`, `el.win`), which map views use as in Obsidian.
          setupFiles: ['./tests/setup/obsidianDom.ts', './tests/setup/domHost.ts'],
          include: ['src/**/*.gpu.test.ts', 'tests/**/*.gpu.test.ts', 'plugins/*/tests/**/*.gpu.test.ts'],
          testTimeout: 600_000,
          browser: {
            enabled: true,
            headless: true,
            // Scrollbars are shown: a hidden one takes no room, so a layout shift it causes could not be measured.
            provider: playwright({ launchOptions: { channel: 'chromium', ignoreDefaultArgs: ['--hide-scrollbars'] } }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      {
        extends: true,
        // The sound engine's rendered proofs, on the other engine players' browsers use: local only, as the gpu project.
        test: {
          name: 'sound-webkit',
          setupFiles: ['./tests/setup/obsidianDom.ts', './tests/setup/domHost.ts'],
          include: ['tests/gpu/sound/{soundSeams,soundTransitions,soundFiles,soundRealTime}.gpu.test.ts'],
          testTimeout: 600_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'webkit' }],
          },
        },
      },
      {
        extends: true,
        // What a tablet's engine does differently (it encodes no WebP), on Playwright's WebKit: local only, as the gpu project.
        test: {
          name: 'webkit',
          setupFiles: ['./tests/setup/obsidianDom.ts', './tests/setup/domHost.ts'],
          include: ['tests/gpu/derivedImageEncoding.gpu.test.ts'],
          testTimeout: 600_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'webkit' }],
          },
        },
      },
    ],
  },
});
