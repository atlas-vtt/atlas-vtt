import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import type { Plugin } from 'vite';
import { extractingLocaleModules, releaseLeftovers } from './releaseLeftovers.mts';

/**
 * Checks the built companion and fails the build on what it must never contain: network code
 * (it makes no requests at all), code from strings (`eval`, `new Function`), CSS rules outside
 * `.asi-importer` (Atlas's stylesheet and the companion's share one window), and any file read from
 * outside its own folder (it builds in a repository of its own), and in the release, which extracts no statblocks,
 * anything of extraction (`releaseLeftovers`). It also copies the manifest next
 * to the bundle, with the description of what this build does where it is not the manifest's own.
 */

export const SCOPE = '.asi-importer';

const NETWORK = [/requestUrl/, /\bfetch\(/, /XMLHttpRequest/, /WebSocket/];
const CODE_FROM_STRINGS = [/[^.\w]eval\(/, /new Function\(/];

export function networkCalls(code: string): string[] {
  return NETWORK.filter((pattern) => pattern.test(code)).map((pattern) => pattern.source);
}

export function codeFromStrings(code: string): string[] {
  return CODE_FROM_STRINGS.filter((pattern) => pattern.test(code)).map((pattern) => pattern.source);
}

function insideKeyframes(node: postcss.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule' && 'name' in parent && /keyframes$/i.test(String(parent.name))) return true;
  }
  return false;
}

/** Selectors that do not start with the companion's scope class. */
export function unscopedSelectors(css: string, scope = SCOPE): string[] {
  const scoped = new RegExp(`^${scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
  const found: string[] = [];
  postcss.parse(css).walkRules((rule) => {
    if (insideKeyframes(rule)) return;
    for (const selector of rule.selectors) if (!scoped.test(selector.trim())) found.push(selector.trim());
  });
  return found;
}

/** The files of `ids` (module ids or watched files) outside `root` and outside any `node_modules`; virtual modules aside. */
export function filesOutside(ids: Iterable<string>, root: string): string[] {
  const inside = path.resolve(root) + path.sep;
  return [...new Set([...ids].map((id) => id.split('?')[0] ?? id))].filter((file) => {
    if (file.startsWith('\0') || !path.isAbsolute(file)) return false;
    const normalized = path.resolve(file);
    return !normalized.startsWith(inside) && !normalized.split(path.sep).includes('node_modules');
  });
}

/** The manifest as the build ships it: `description` in place of its own, where given. */
export function shippedManifest(text: string, description: string | null): string {
  if (description === null) return text;
  const manifest: unknown = JSON.parse(text);
  return `${JSON.stringify({ ...(manifest as Record<string, unknown>), description }, null, 2)}\n`;
}

export function bundleChecks(manifestPath: string, description: string | null = null, release = false): Plugin {
  const root = path.dirname(path.resolve(manifestPath));
  return {
    name: 'asi-bundle-checks',
    apply: 'build',
    generateBundle(_options, bundle): void {
      const outside = filesOutside([...this.getModuleIds(), ...this.getWatchFiles()], root);
      if (outside.length) this.error(`The build read files outside ${root}: ${outside.slice(0, 5).join(' | ')}`);
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') {
          const leakedLocales = release ? extractingLocaleModules(file.modules) : [];
          const problems = [
            ...networkCalls(file.code),
            ...codeFromStrings(file.code),
            ...(release ? releaseLeftovers(file.code) : []),
            ...(leakedLocales.length ? [`extracting locale modules (${leakedLocales.slice(0, 3).join(' | ')})`] : []),
          ];
          if (problems.length) this.error(`${file.fileName} contains ${problems.join(', ')}`);
        } else if (file.fileName.endsWith('.css')) {
          const css = typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source);
          const unscoped = unscopedSelectors(css);
          if (unscoped.length) this.error(`styles.css has selectors outside ${SCOPE}: ${unscoped.slice(0, 5).join(' | ')}`);
        }
      }
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source: shippedManifest(readFileSync(path.resolve(manifestPath), 'utf8'), description) });
    },
  };
}
