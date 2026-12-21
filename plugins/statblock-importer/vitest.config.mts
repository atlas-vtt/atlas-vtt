import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type TestProjectInlineConfiguration } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));
const resolve = { alias: { obsidian: path.join(root, 'tests/mocks/obsidian.ts') } };

/**
 * The importer's tests, with its own Obsidian mock. Atlas's workspace runs these projects as they are,
 * with its own Vitest: the type is the data's, not this Vitest's, so the newer one takes it too.
 */
export const importerProjects = [
  {
    root,
    resolve,
    // Pure stages and MuPDF in Node.
    test: {
      name: 'importer',
      environment: 'node',
      setupFiles: ['./tests/support/obsidianDom.ts'],
      include: ['tests/**/*.test.ts'],
      exclude: ['**/node_modules/**', '**/*.gpu.test.ts', '**/*.corpus.test.ts'],
      testTimeout: 120_000,
    },
  },
  {
    root,
    resolve,
    // The reading against the local PDF corpus (`ATLAS_PDF_CORPUS`); skipped without it.
    test: {
      name: 'importer-corpus',
      environment: 'node',
      include: ['tests/**/*.corpus.test.ts'],
      testTimeout: 1_800_000,
      hookTimeout: 1_800_000,
    },
  },
] satisfies TestProjectInlineConfiguration[];

export default defineConfig({ test: { projects: importerProjects } });
