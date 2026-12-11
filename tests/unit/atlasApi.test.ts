import { afterEach, expect, it } from 'vitest';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import { appearanceSettings, tokenMenuItems, tokenOverlays } from '../../src/app/api/extensionPoints';

afterEach(() => {
  appearanceSettings.clear();
  tokenOverlays.clear();
  tokenMenuItems.clear();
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

it('keeps a token menu row until its plugin takes it back, and ignores what is not one', () => {
  const api = createAtlasApi({ workspace: { on: () => ({}), offref: () => undefined } } as never, '1.0.0');
  const onClick = (): void => undefined;
  const remove = api.tokens.addMenuItem({ title: 'Frame this token', icon: 'frame', onClick });
  expect(tokenMenuItems.list()).toEqual([{ title: 'Frame this token', icon: 'frame', onClick }]);
  expect(Object.isFrozen(tokenMenuItems.list()[0])).toBe(true);
  remove();
  expect(tokenMenuItems.list()).toEqual([]);

  // A row without an icon keeps the icon's room; one without words or without anything to do is none.
  api.tokens.addMenuItem({ title: 'Plain', onClick });
  expect(tokenMenuItems.list()).toEqual([{ title: 'Plain', onClick }]);
  for (const bad of [null, { title: ' ', onClick }, { title: 'No click' }, { title: 7, onClick }]) api.tokens.addMenuItem(bad as never)();
  expect(tokenMenuItems.list()).toHaveLength(1);
});
