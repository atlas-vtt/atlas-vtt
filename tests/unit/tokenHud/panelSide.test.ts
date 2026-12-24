import { describe, expect, it } from 'vitest';
import { standsOver } from '../../../src/app/pixi/token-renderer/hud/panelSide';

const REACH = { down: 130, up: 140 };
const VIEW = { top: 0, bottom: 1000, zoom: 1 };

describe('the side of its token a panel stands on', () => {
  it('is under it wherever the view goes on that far', () => {
    expect(standsOver(500, REACH, VIEW)).toBe(false);
    expect(standsOver(810, REACH, VIEW)).toBe(false);
  });

  it('is over it where the toolbar or the view\'s end is in the way', () => {
    expect(standsOver(830, REACH, VIEW)).toBe(true);
  });

  it('stays under it where there is no room above either', () => {
    expect(standsOver(150, REACH, { ...VIEW, bottom: 300 })).toBe(false);
  });
});
