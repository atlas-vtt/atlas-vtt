import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
const TRACKED = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);

/** The extensions an import without one is completed with (`resolve.extensions` in vite.config.mts, and TypeScript's). */
const IMPORTABLE = /\.(tsx|ts|mts|cts|jsx|js|mjs|cjs|json)$/;

function spellings(keyed: [key: string, spelling: string][]): string[][] {
  const groups = new Map<string, Set<string>>();
  for (const [key, spelling] of keyed) groups.set(key, (groups.get(key) ?? new Set()).add(spelling));
  return [...groups.values()].filter((group) => group.size > 1).map((group) => [...group].sort());
}

/**
 * Names that are one name on a file system that ignores case (macOS and Windows by default) but two on Linux, where CI
 * builds: folders, files, and modules that an import without its extension can reach (`./presetFace` from
 * `PresetFace.tsx` finds `PresetFace.tsx` itself there, since `.tsx` is tried first).
 */
function caseClashes(paths: readonly string[]): string[][] {
  const folders = paths.flatMap((path) => path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/')));
  const modules = paths.filter((path) => IMPORTABLE.test(path)).map((path) => path.replace(IMPORTABLE, ''));
  return [
    ...spellings(folders.map((folder) => [folder.toLowerCase(), folder])),
    ...spellings(paths.map((path) => [path.toLowerCase(), path])),
    ...spellings(modules.map((module) => [module.toLowerCase(), module])),
  ];
}

describe('tracked paths on a file system that ignores case', () => {
  it('finds folders, files and modules whose names differ only in case', () => {
    expect(caseClashes([
      'src/dice/PresetFace.tsx', 'src/dice/presetFace.ts',
      'src/Looks/a.ts', 'src/looks/b.ts',
      'styles/Panel.scss', 'styles/panel.scss',
      'src/dice/Select.tsx', 'src/dice/select.scss',
      'src/dice/roll.ts', 'src/dice/roll.test.ts',
    ])).toEqual([
      ['src/Looks', 'src/looks'],
      ['styles/Panel.scss', 'styles/panel.scss'],
      ['src/dice/PresetFace', 'src/dice/presetFace'],
    ]);
  });

  it('holds none in this repository', () => {
    expect(caseClashes(TRACKED), 'Rename one of each pair so the names differ by more than case: on macOS and Windows they are one name, and the build there imports the wrong file or a checkout loses one.').toEqual([]);
  });
});
