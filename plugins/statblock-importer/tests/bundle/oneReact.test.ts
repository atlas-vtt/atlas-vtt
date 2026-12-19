import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** The libraries that keep state of their own: two copies of one in a bundle or a test break hooks and stores. */
const SHARED = ['react', 'react-dom', 'zustand', 'framer-motion'] as const;

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const read = (dir: string): Manifest => JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as Manifest;

/** The folder of package `name` as Node finds it from `from`; null where it is not installed (an optional peer). */
function packageDir(from: string, name: string): string | null {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (path.dirname(dir) === dir) return null;
  }
}

/** Every package the importer's own dependencies reach at run time, by its folder. */
function runtimeClosure(): Map<string, Manifest> {
  const reached = new Map<string, Manifest>();
  const queue = [pluginRoot];
  while (queue.length > 0) {
    const dir = queue.shift()!;
    const manifest = read(dir);
    const names = dir === pluginRoot ? Object.keys(manifest.dependencies ?? {}) : [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {})];
    for (const name of names) {
      const found = packageDir(dir, name);
      if (!found || reached.has(found)) continue;
      reached.set(found, read(found));
      queue.push(found);
    }
  }
  return reached;
}

/**
 * The importer and every package it bundles resolve one copy of each shared library: the one the importer's own code
 * resolves. A nested copy beside a hoisted one (npm places them as the versions ask) gave the importer's UI two Reacts:
 * its tests failed with invalid hook calls, and its bundle would carry both.
 */
describe('the importer\'s shared libraries', () => {
  it('are one copy each, for its code and for every package it uses', () => {
    const own = Object.fromEntries(SHARED.map((name) => [name, packageDir(pluginRoot, name)]));
    const others: string[] = [];
    for (const [dir, manifest] of runtimeClosure()) {
      const asks = { ...manifest.dependencies, ...manifest.peerDependencies };
      for (const name of SHARED) {
        if (!(name in asks)) continue;
        const found = packageDir(dir, name);
        if (found !== null && found !== own[name]) others.push(`${manifest.name} → ${path.relative(pluginRoot, found)}`);
      }
    }
    expect(SHARED.filter((name) => own[name] === null)).toEqual([]);
    expect(others).toEqual([]);
  });

  it('is the React the importer\'s code loads, also through its UI libraries', () => {
    const fromPlugin = createRequire(path.join(pluginRoot, 'package.json'));
    const tooltip = packageDir(pluginRoot, '@radix-ui/react-tooltip')!;
    const fromTooltip = createRequire(path.join(tooltip, 'package.json'));
    expect(fromTooltip.resolve('react')).toBe(fromPlugin.resolve('react'));
  });
});
