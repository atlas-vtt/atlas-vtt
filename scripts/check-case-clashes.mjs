#!/usr/bin/env node
// macOS and Windows keep files on disks that ignore case; Linux, where CI builds, does not. Two names that differ only
// in case are one name there: a checkout keeps only one of the files, or an import finds the wrong one. Vite tries
// `.tsx` before `.ts`, so `PresetFace.tsx` importing `./presetFace` found itself, and no Linux build could see it.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** The endings an import without one is completed with (`resolve.extensions` in vite.config.mts, and TypeScript's). */
const IMPORTABLE = /\.(tsx|ts|mts|cts|jsx|js|mjs|cjs|json)$/;

function spellings(keyed) {
  const groups = new Map();
  for (const [key, spelling] of keyed) groups.set(key, (groups.get(key) ?? new Set()).add(spelling));
  return [...groups.values()].filter((group) => group.size > 1).map((group) => [...group].sort());
}

/**
 * Names that are one name on a disk that ignores case: files, and what an import can name, which is a folder (its
 * index) or a module without its ending.
 */
export function caseClashes(paths) {
  const folders = paths.flatMap((file) => file.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/')));
  const modules = paths.filter((file) => IMPORTABLE.test(file)).map((file) => file.replace(IMPORTABLE, ''));
  return [
    ...spellings(paths.filter((file) => !IMPORTABLE.test(file)).map((file) => [file.toLowerCase(), file])),
    ...spellings([...folders, ...modules].map((name) => [name.toLowerCase(), name])),
  ];
}

function main() {
  const root = path.resolve(import.meta.dirname, '..');
  // Untracked files too, so a clash shows before it is committed. Without -z git quotes names outside ASCII.
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = [...new Set(listed.split('\0'))].filter((file) => file && fs.existsSync(path.join(root, file)));
  const clashes = caseClashes(files);
  for (const names of clashes) console.error(`${names.join(' and ')} differ only in case. Rename one so they differ by more: on macOS and Windows they are one name.`);
  console.log(`${files.length} files, names that differ only in case: ${clashes.length}`);
  if (clashes.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main();
