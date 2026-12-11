import { afterEach, expect, it } from 'vitest';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import { appearanceSettings, tokenLooks, tokenOverlays } from '../../src/app/api/extensionPoints';

afterEach(() => {
  appearanceSettings.clear();
  tokenOverlays.clear();
  tokenLooks.clear();
});

it('adds what another plugin hands in until it takes it back, and ignores what is not one', () => {
  const api = createAtlasApi({ workspace: { on: () => ({}), offref: () => undefined } } as never, '1.0.0');
  const remove = api.tokens.addOverlay({ image: 'data:image/png;base64,AA', span: 1.3 });
  expect(tokenOverlays.list()).toEqual([{ image: 'data:image/png;base64,AA', span: 1.3 }]);
  remove();
  remove();
  expect(tokenOverlays.list()).toEqual([]);

  for (const bad of [null, { image: '', span: 1 }, { image: 'x', span: 0 }, { image: 'x', span: Number.NaN }]) {
    api.tokens.addOverlay(bad as never)();
  }
  expect(tokenOverlays.list()).toEqual([]);

  const mount = (): void => undefined;
  const removeSetting = api.appearance.addSetting(mount);
  expect(appearanceSettings.list()).toEqual([mount]);
  removeSetting();
  expect(appearanceSettings.list()).toEqual([]);
  expect(Object.isFrozen(api) && Object.isFrozen(api.tokens)).toBe(true);
});

it('keeps a look until its plugin takes it back, and tells the map when the plugin says its answers changed', () => {
  const api = createAtlasApi({ workspace: { on: () => ({}), offref: () => undefined } } as never, '1.0.0');
  const source = (): null => null;
  let told = 0;
  const stop = tokenLooks.subscribe(() => { told += 1; });
  const look = api.tokens.addLook(source);
  expect(tokenLooks.list()).toEqual([source]);
  expect(told).toBe(1);
  look.refresh();
  expect(told).toBe(2);
  look.remove();
  look.remove();
  expect(tokenLooks.list()).toEqual([]);
  expect(told).toBe(3);
  // A look taken back has nothing left to refresh.
  look.refresh();
  expect(told).toBe(3);

  const none = api.tokens.addLook('not a source' as never);
  none.refresh();
  none.remove();
  expect(tokenLooks.list()).toEqual([]);
  expect(told).toBe(3);
  stop();
});
