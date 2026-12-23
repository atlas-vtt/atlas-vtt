import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

// A plugin enabled after the layout is ready hears `atlas-vtt:api-ready` inside `registerAtlasApi`, and may open the
// asset manager from its listener at once: the manager it opens must exist by then.
it('makes the asset manager over the window before the plugin API is announced', () => {
  const source = readFileSync(resolve('main.ts'), 'utf8');
  const made = source.indexOf('this.globalAssetManager = new GlobalAssetManagerService(');
  const announced = source.indexOf('registerAtlasApi(this,');
  expect(made).toBeGreaterThan(-1);
  expect(announced).toBeGreaterThan(-1);
  expect(made).toBeLessThan(announced);
});
