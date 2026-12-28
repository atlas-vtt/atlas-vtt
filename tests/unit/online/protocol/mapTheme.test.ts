import { describe, expect, it } from 'vitest';
import { parseGmMessage } from '../../../../src/app/online/protocol/index.ts';

const THEME = { dark: true, square: false, face: '#1e1e1e', ink: '#dadada', mono: '#ffffff', accent: '#8a5cf5' };
const message = (theme: unknown): unknown => ({ t: 'map-theme', scene: 's1', theme });

describe('what the map\'s own UI is drawn in, as the GM tells it', () => {
  it('is read whole, and nothing beside it', () => {
    expect(parseGmMessage(message({ ...THEME, font: 'Comic Sans' }))).toEqual(message(THEME));
  });

  it('is dropped where any part of it is none, so a page keeps the colours it has', () => {
    for (const bad of [null, {}, { ...THEME, dark: 'yes' }, { ...THEME, square: undefined }, { ...THEME, face: 'red' }, { ...THEME, ink: '#FFF' }, { ...THEME, accent: 'url(x)' }]) expect(parseGmMessage(message(bad))).toBeNull();
  });
});
