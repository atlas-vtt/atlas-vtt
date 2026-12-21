import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The importer builds and tests from its own folder alone, as its own repository does: no file in
 * it may reach a file outside it. Every relative path a source, stylesheet, test, build config or
 * tsconfig names, resolved from its file's folder, must stay inside the importer's folder. What the
 * build loads is checked exactly by `bundleChecks` (`filesOutside`).
 */

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '../..');
const SKIPPED = new Set(['node_modules', 'dist', '.git']);
const SCANNED = /\.(ts|tsx|mts|cts|js|mjs|cjs|scss|css|json)$/;
const RELATIVE = /(['"`])(\.\.?\/[^'"`\n$]*)\1/g;
/** Bare specifiers that name the Atlas repository's own folders rather than a package. */
const ATLAS_BARE = /(?:from\s+|import\s*\(\s*|import\s+|@use\s+|@forward\s+|require\s*\(\s*)(['"])(src|styles|vite)\/[^'"]*\1/g;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return SCANNED.test(entry.name) ? [full] : [];
  });
}

/** `file:line  path` for every relative path in `text` that leaves `root`, and every bare path into Atlas's folders. */
function pathsOut(file: string, text: string, root: string): string[] {
  const at = (index: number): string => `${path.relative(root, file)}:${text.slice(0, index).split('\n').length}`;
  const found: string[] = [];
  for (const match of text.matchAll(RELATIVE)) {
    const target = path.resolve(path.dirname(file), match[2] ?? '');
    if (target !== root && !target.startsWith(root + path.sep)) found.push(`${at(match.index)}  ${match[2]}`);
  }
  // A bare `src/…` is fine where the importer's own folder holds it (tsconfig's baseUrl is the importer's root).
  for (const match of text.matchAll(ATLAS_BARE)) {
    if (match[2] !== 'src') found.push(`${at(match.index)}  ${match[0]}`);
  }
  return found;
}

describe('the importer’s own sources', () => {
  it('reach no file outside the importer’s folder', () => {
    // This file's own examples name paths out on purpose.
    const out = files(ROOT).filter((file) => file !== SELF).flatMap((file) => pathsOut(file, readFileSync(file, 'utf8'), ROOT));
    expect(out).toEqual([]);
  });

  it('finds a path that leaves the folder, in an import, a stylesheet and a build config', () => {
    const file = path.join(ROOT, 'src/ui/x.ts');
    expect(pathsOut(file, "import { Button } from '../../../../src/app/button';\nimport { y } from './y';", ROOT)).toEqual(['src/ui/x.ts:1  ../../../../src/app/button']);
    expect(pathsOut(path.join(ROOT, 'styles/a.scss'), "@use '../../../styles/tokens' as *;\n@use 'kit/mixins' as *;", ROOT)).toEqual(['styles/a.scss:1  ../../../styles/tokens']);
    expect(pathsOut(path.join(ROOT, 'vite.config.mts'), "const repo = path.join(root, '../../styles');\n@use 'styles/tokens';", ROOT)).toEqual(['vite.config.mts:1  ../../styles', 'vite.config.mts:2  @use \'styles/tokens\'']);
  });
});
