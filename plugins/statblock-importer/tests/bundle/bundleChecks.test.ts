import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeFromStrings, filesOutside, networkCalls, unscopedSelectors } from '../../vite/bundleChecks.mts';
import { mupdfBundle, mupdfDistDir } from '../../vite/mupdfBundle.mts';

describe('bundle checks', () => {
  it('finds network calls and code from strings', () => {
    expect(networkCalls('const r = await fetch(url); new XMLHttpRequest();')).toEqual(['\\bfetch\\(', 'XMLHttpRequest']);
    expect(networkCalls('requestUrl({ url })')).toHaveLength(1);
    expect(networkCalls('const prefetch = 1; refetch(x)')).toEqual([]);
    expect(codeFromStrings('x = eval(code); y = new Function("a", b)')).toHaveLength(2);
    expect(codeFromStrings('obj.eval(x); retrieval(y)')).toEqual([]);
  });

  it('finds selectors outside the companion’s scope, keyframes aside', () => {
    const css = '.asi-importer .a{}.asi-importer,.asi-importer:hover{}.atlas-panel{}.asi-importer-x{}@media (min-width:1px){body{}}@keyframes spin{from{opacity:0}to{opacity:1}}';
    expect(unscopedSelectors(css)).toEqual(['.atlas-panel', '.asi-importer-x', 'body']);
  });

  it('finds files the build read from outside the companion’s folder, packages and virtual modules aside', () => {
    const ids = ['/repo/plugins/books/src/main.ts?inline', '/repo/plugins/books/styles/kit/_tokens.scss', '/repo/node_modules/react/index.js', '\0vite/preload-helper', 'virtual:asi-mupdf-wasm', '/repo/styles/_tokens.scss', '/repo/src/app/button.tsx?x', '/repo/plugins/books-x/a.ts'];
    expect(filesOutside(ids, '/repo/plugins/books')).toEqual(['/repo/styles/_tokens.scss', '/repo/src/app/button.tsx', '/repo/plugins/books-x/a.ts']);
  });
});

describe('MuPDF in the bundle', () => {
  it('patches MuPDF’s glue so it holds no network or file-system code', () => {
    const plugin = mupdfBundle();
    const transform = plugin.transform;
    if (typeof transform !== 'function') throw new Error('mupdfBundle has no transform');
    for (const file of ['mupdf-wasm.js', 'mupdf.js']) {
      const id = path.join(mupdfDistDir(), file);
      const patched: unknown = Reflect.apply(transform, {}, [readFileSync(id, 'utf8'), id]);
      expect(typeof patched).toBe('string');
      const code = String(patched);
      expect(networkCalls(code)).toEqual([]);
      expect(codeFromStrings(code)).toEqual([]);
      expect(code).not.toContain('import(');
    }
  });
});
