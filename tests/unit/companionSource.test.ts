import { createRequire } from 'module';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const paths = require('../../scripts/companion-source/paths.js');
const { standaloneLockfile, flagsOf } = require('../../scripts/companion-source/lockfile.js');
const texts = require('../../scripts/companion-source/texts.js');
const { firstDifference } = require('../../scripts/companion-source/verify.js');

const PKG = 'plugins/statblock-importer';

function rewrite(text: string, from: string): { text: string; changes: Array<{ from: string; to: string }> } {
  const { importedFiles, referencedFiles } = ts.preProcessFile(text, true, true);
  return paths.rewriteSpecifiers(text, [...importedFiles, ...referencedFiles], from, PKG);
}

describe('companion source tree: paths', () => {
  it('puts package files at the root and everything else under atlas/', () => {
    expect(paths.treePathOf(`${PKG}/src/a.ts`, PKG)).toBe('src/a.ts');
    expect(paths.treePathOf('src/app/b.ts', PKG)).toBe('atlas/src/app/b.ts');
    expect(paths.treePathOf('plugins/statblock-importer-other/x.ts', PKG)).toBe('atlas/plugins/statblock-importer-other/x.ts');
  });

  it('relocates imports that cross the package edge and keeps the rest', () => {
    const from = `${PKG}/src/fill/drafts.ts`;
    expect(paths.relocateSpecifier('../../../../src/app/x/y', from, PKG)).toBe('../../atlas/src/app/x/y');
    expect(paths.relocateSpecifier('../rules/weights', from, PKG)).toBe('../rules/weights');
    expect(paths.relocateSpecifier('react', from, PKG)).toBe('react');
    expect(paths.relocateSpecifier('../worker/pdfWorker?worker&inline', from, PKG)).toBe('../worker/pdfWorker?worker&inline');
    expect(paths.relocateSpecifier('../../vite/desktop-dependencies.mts', `${PKG}/vite.config.mts`, PKG)).toBe('./atlas/vite/desktop-dependencies.mts');
    // Atlas files keep their own relative imports.
    expect(paths.relocateSpecifier('../model/templateTypes', 'src/app/statblocks/values/valueFit.ts', PKG)).toBe('../model/templateTypes');
  });

  it('refuses an import that leaves the repository', () => {
    expect(() => paths.relocateSpecifier('../../../../../x', `${PKG}/src/a.ts`, PKG)).toThrow(/outside the repository/);
  });

  it('rewrites specifiers at the positions TypeScript reports, whatever the quotes', () => {
    const source = [
      "import type { A } from '../../../../src/app/a';",
      'import { b } from "../../../../src/app/b";',
      "export * from '../local';",
      "const c = import('../../../../src/app/c');",
      "import './style.scss';",
    ].join('\n');
    const result = rewrite(source, `${PKG}/src/fill/x.ts`);
    expect(result.text).toBe([
      "import type { A } from '../../atlas/src/app/a';",
      'import { b } from "../../atlas/src/app/b";',
      "export * from '../local';",
      "const c = import('../../atlas/src/app/c');",
      "import './style.scss';",
    ].join('\n'));
    expect(result.changes.map((change: { from: string }) => change.from)).toEqual([
      '../../../../src/app/a',
      '../../../../src/app/b',
      '../../../../src/app/c',
    ]);
  });

  it('rewrites root-relative path literals that leave the package', () => {
    const config = "loadPaths: [path.join(root, '../../styles')], outDir: path.join(root, 'dist'), x: path.resolve(root, './vite')";
    const result = paths.rewriteRootPaths(config, PKG);
    expect(result.text).toBe("loadPaths: [path.join(root, 'atlas/styles')], outDir: path.join(root, 'dist'), x: path.resolve(root, './vite')");
    expect(result.changes).toEqual([{ from: '../../styles', to: 'atlas/styles' }]);
  });

  it('names the package of a specifier or a module path', () => {
    expect(paths.packageNameOf('react-dom/client')).toBe('react-dom');
    expect(paths.packageNameOf('@vitejs/plugin-react')).toBe('@vitejs/plugin-react');
    expect(paths.packageNameOf('node:fs')).toBeNull();
    expect(paths.packageNameOf('virtual:asi-mupdf-wasm')).toBeNull();
    expect(paths.packageNameOf('./local')).toBeNull();
    expect(paths.packageOfModulePath('/r/node_modules/a/node_modules/@s/b/dist/x.js')).toEqual({ name: '@s/b', root: '/r/node_modules/a/node_modules/@s/b' });
    expect(paths.packageOfModulePath('/r/src/x.ts')).toBeNull();
  });
});

function entry(version: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { version, resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`, integrity: `sha512-${version}`, ...extra };
}

const MANIFEST = {
  name: 'atlas-books',
  version: '0.1.0',
  license: 'AGPL-3.0-only',
  dependencies: { lib: '^1.0.0' },
  devDependencies: { tool: '^2.0.0' },
};

function workspaceLock(packages: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'atlas-vtt',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'atlas-vtt', workspaces: [PKG] },
      [PKG]: { name: 'atlas-books' },
      'node_modules/atlas-books': { resolved: PKG, link: true },
      'node_modules/atlas-only': entry('9.0.0'),
      ...packages,
    },
  };
}

describe('companion source tree: lockfile', () => {
  it('keeps what the companion reaches, moves its own node_modules to the root and recomputes flags', () => {
    const lock = standaloneLockfile(workspaceLock({
      'node_modules/lib': entry('1.2.0', { dev: true, dependencies: { shared: '^1.0.0' }, optionalDependencies: { native: '1.0.0' } }),
      'node_modules/shared': entry('1.0.0', { dev: true }),
      'node_modules/native': entry('1.0.0', { dev: true, optional: true }),
      [`${PKG}/node_modules/tool`]: entry('2.1.0', { dependencies: { shared: '^1.0.0', helper: '^3.0.0' }, peerDependencies: { lib: '*', missingOptional: '*' }, peerDependenciesMeta: { missingOptional: { optional: true } } }),
      'node_modules/helper': entry('3.0.0'),
    }), PKG, MANIFEST);
    expect(Object.keys(lock.packages)).toEqual(['', 'node_modules/helper', 'node_modules/lib', 'node_modules/native', 'node_modules/shared', 'node_modules/tool']);
    expect(lock.packages['']).toEqual({ name: MANIFEST.name, version: '0.1.0', license: 'AGPL-3.0-only', dependencies: MANIFEST.dependencies, devDependencies: MANIFEST.devDependencies });
    // Atlas needed lib for development only; the companion ships it.
    expect(lock.packages['node_modules/lib'].dev).toBeUndefined();
    expect(lock.packages['node_modules/shared'].dev).toBeUndefined();
    expect(lock.packages['node_modules/native']).toMatchObject({ optional: true });
    expect(lock.packages['node_modules/native'].dev).toBeUndefined();
    expect(lock.packages['node_modules/helper']).toMatchObject({ dev: true });
    expect(lock.packages['node_modules/tool']).toMatchObject({ version: '2.1.0', dev: true });
    expect(lock).toMatchObject({ name: MANIFEST.name, version: '0.1.0', lockfileVersion: 3, requires: true });
  });

  it('counts an optional peer only when its package is in the tree anyway', () => {
    const lock = standaloneLockfile(workspaceLock({
      'node_modules/lib': entry('1.0.0', { peerDependencies: { types: '*', 'atlas-only': '*' }, peerDependenciesMeta: { types: { optional: true }, 'atlas-only': { optional: true } } }),
      'node_modules/tool': entry('2.0.0', { dependencies: { types: '*' } }),
      'node_modules/types': entry('1.0.0', { dev: true }),
    }), PKG, MANIFEST);
    expect(lock.packages['node_modules/atlas-only']).toBeUndefined();
    expect(lock.packages['node_modules/types']).toMatchObject({ devOptional: true });
    expect(lock.packages['node_modules/types'].dev).toBeUndefined();
  });

  it('fails on a missing dependency and on two versions landing in one place', () => {
    expect(() => standaloneLockfile(workspaceLock({ 'node_modules/tool': entry('2.0.0') }), PKG, MANIFEST)).toThrow(/no lib/);
    expect(() => standaloneLockfile(workspaceLock({
      'node_modules/lib': entry('1.0.0', { dependencies: { tool: '^1.0.0' } }),
      'node_modules/tool': entry('1.0.0'),
      [`${PKG}/node_modules/tool`]: entry('2.0.0'),
    }), PKG, MANIFEST)).toThrow(/both land at node_modules\/tool/);
  });

  it('derives npm flags from the ways a package is reached', () => {
    expect(flagsOf(new Set(['000x']))).toEqual({});
    expect(flagsOf(new Set(['100x', '110x']))).toEqual({ dev: true });
    expect(flagsOf(new Set(['100x', '010x']))).toEqual({ devOptional: true });
    expect(flagsOf(new Set(['110x']))).toEqual({ dev: true, optional: true });
    expect(flagsOf(new Set(['001x']))).toEqual({ peer: true });
  });
});

describe('companion source tree: texts', () => {
  it('builds a package.json that needs nothing from the workspace', () => {
    const pkg = texts.standalonePackageJson(
      { name: 'atlas-books', version: '0.0.0', description: 'd', author: 'a', license: 'AGPL-3.0-only', dependencies: { react: '19.1.0' }, devDependencies: { vite: '6.4.3' } },
      { version: '0.2.0' },
      { '@types/node': { spec: '26.6.3', dev: true }, react: { spec: '^18', dev: false }, yaml: { spec: '^2.9.1', dev: false } },
      'https://github.com/atlas-vtt/atlas-books.git',
    );
    expect(pkg.version).toBe('0.2.0');
    expect(pkg.dependencies).toEqual({ react: '19.1.0', yaml: '^2.9.1' });
    expect(pkg.devDependencies).toEqual({ '@types/node': '26.6.3', vite: '6.4.3' });
    expect(pkg.scripts).toEqual(texts.TREE_SCRIPTS);
  });

  it('gives the tree the build of the plugin the release was built as', () => {
    const tokensOnly = texts.standalonePackageJson({ name: 'n' }, { version: '0.1.0' }, {}, 'u', false);
    expect(tokensOnly.scripts.build).toBe('cross-env NODE_ENV=production ASI_EXTRACTS=off vite build --config vite.config.mts');
    expect({ ...tokensOnly.scripts, build: texts.TREE_SCRIPTS.build }).toEqual(texts.TREE_SCRIPTS);
    expect(texts.standalonePackageJson({ name: 'n' }, { version: '0.1.0' }, {}, 'u', true).scripts.build).toBe(texts.TREE_SCRIPTS.build);
  });

  it('flattens the tsconfig and covers the copied Atlas files instead of the tests', () => {
    const config = texts.standaloneTsconfig(
      { compilerOptions: { strict: true, moduleResolution: 'Node' } },
      { extends: '../../tsconfig.json', compilerOptions: { moduleResolution: 'Bundler' }, include: ['main.ts', 'src/**/*.ts', 'tests/**/*.ts'] },
      'atlas',
    );
    expect(config).toEqual({
      compilerOptions: { strict: true, moduleResolution: 'Bundler' },
      include: ['main.ts', 'src/**/*.ts', 'atlas/**/*.ts', 'atlas/**/*.tsx', 'atlas/**/*.mts', 'scripts/**/*.js'],
    });
  });

  it('lists the Atlas files with the commit and the changed imports', () => {
    const markdown = texts.atlasSourcesMarkdown({
      commit: 'abc123',
      repositoryUrl: 'https://github.com/atlas-vtt/atlas-vtt',
      atlasFiles: [{ path: 'atlas/src/app/a.ts', sha256: 'ff' }],
      changedFiles: [{ path: 'src/x.ts', changes: [{ from: '../../../src/app/a', to: '../atlas/src/app/a' }] }],
    });
    expect(markdown).toContain('https://github.com/atlas-vtt/atlas-vtt/tree/abc123');
    expect(markdown).toContain('| `atlas/src/app/a.ts` | `ff` |');
    expect(markdown).toContain('  - `../../../src/app/a` → `../atlas/src/app/a`');
  });

  it('checks the README names the MuPDF version, the hash and the inlining script', () => {
    const facts = { mupdfVersion: '1.28.1', wasmSha256: 'abcd' };
    expect(texts.readmeProblems('MuPDF 1.28.1 … abcd … vite/mupdfBundle.mts', facts)).toEqual([]);
    expect(texts.readmeProblems('MuPDF 1.27.0 … vite/mupdfBundle.mts', facts)).toHaveLength(2);
  });

  it('finds bundled packages without a notice', () => {
    const notices = '# Notices\n\n### react@19.1.0\n\nMIT\n\n### mupdf@1.28.1\n';
    expect(texts.missingNotices(notices, [{ name: 'react', version: '19.1.0' }, { name: 'mupdf', version: '1.28.2' }, { name: 'scheduler', version: '0.26.0' }]))
      .toEqual(['mupdf@1.28.2', 'scheduler@0.26.0']);
  });

  it('takes the release notes of one version from the changelog', () => {
    const changelog = '# Changelog\n\n## Unreleased\n\n- next\n\n## 0.2.0\n\n- second\n- more\n\n## 0.1.0\n\n- first\n';
    expect(texts.releaseNotes(changelog, '0.2.0')).toBe('- second\n- more');
    expect(texts.releaseNotes(changelog, '0.1.0')).toBe('- first');
    expect(texts.releaseNotes(changelog, '0.1')).toBeNull();
    expect(texts.releaseNotes(changelog, '0.3.0')).toBeNull();
  });

  it('checks manifest and versions.json for a release', () => {
    const manifest = { id: 'atlas-books', version: '0.2.0', minAppVersion: '1.8.7', isDesktopOnly: true };
    expect(texts.versionProblems(manifest, { '0.2.0': '1.8.7' }, '0.2.0')).toEqual([]);
    expect(texts.versionProblems(manifest, { '0.2.0': '1.8.7' }, null)).toEqual([]);
    expect(texts.versionProblems(manifest, { '0.1.0': '1.8.7' }, '0.3.0')).toHaveLength(2);
    expect(texts.versionProblems({ ...manifest, version: '0.2.0-beta.1' }, { '0.2.0-beta.1': '1.8.7' }, null)).toHaveLength(1);
    expect(texts.versionProblems({ ...manifest, id: 'atlas-statblock-importer' }, { '0.2.0': '1.8.7' }, '0.2.0')).toEqual(['manifest.json id is atlas-statblock-importer.']);
  });
});

describe('companion source tree: verification', () => {
  it('reports where two builds first differ', () => {
    expect(firstDifference(Buffer.from('same'), Buffer.from('same'))).toBeNull();
    expect(firstDifference(Buffer.from('abcdef'), Buffer.from('abcXef'))).toMatchObject({ offset: 3, sizes: [6, 6] });
    expect(firstDifference(Buffer.from('abc'), Buffer.from('abcd'))).toMatchObject({ offset: 3, sizes: [3, 4] });
  });
});


describe('current Atlas source aliases', () => {
  it('treats src imports as local files, not an npm dependency', () => {
    expect(paths.packageNameOf('src/utils/cn')).toBeNull();
  });
  it('leaves out the paths Atlas maps to its own declarations', () => {
    const config = texts.standaloneTsconfig(
      { compilerOptions: { strict: true, paths: { 'src/*': ['./src/*'], 'tailwind-merge': ['./scripts/types/tailwind-merge-slim.d.ts'] } } },
      { compilerOptions: {}, include: [] },
      'atlas',
    );
    expect(config.compilerOptions).toEqual({ strict: true });
  });
  it('resolves src aliases inside the generated source tree', () => {
    const config = texts.standaloneTsconfig({ compilerOptions: {} }, { compilerOptions: { paths: { 'src/*': ['../../src/*'] } }, include: [] }, 'atlas');
    expect(config.compilerOptions.paths['src/*']).toEqual(['atlas/src/*']);
  });
});


describe('companion stylesheet imports', () => {
  it('relocates Sass module directives while preserving local imports and comments', () => {
    const source = "@use '../../../styles/tokens' as *;\n@forward \"../../../styles/mixins\";\n@use 'parts/base';\n// ../../../styles/tokens";
    expect(paths.rewriteStylesheet(source, `${PKG}/styles/importer.scss`, PKG).text)
      .toBe("@use '../atlas/styles/tokens' as *;\n@forward \"../atlas/styles/mixins\";\n@use 'parts/base';\n// ../../../styles/tokens");
  });
});
