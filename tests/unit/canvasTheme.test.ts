// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sharedMapTheme } from '../../src/app/online/gm/mapTheme';
import { canvasBadgeColors, canvasBadgeTheme, canvasSurfaceColors, canvasTheme, canvasThemeChanged, isDarkTheme, tellCanvasTheme, watchCanvasTheme } from '../../src/app/pixi/utils/canvasBadgeColors';
import { SQUARE_CORNERS_CLASS, uiCorner } from '../../src/app/pixi/utils/squareCorners';

const GM = { dark: true, square: true, face: 0x221d17, ink: 0xe8dfd0, mono: 0xffffff, accent: 0xc04040 };

afterEach(() => { tellCanvasTheme(null); document.body.className = ''; document.body.removeAttribute('style'); canvasThemeChanged(); });

describe('the theme a map\'s own UI is drawn in', () => {
  it('is the page\'s own, and another\'s once the page is told it, until it is told none', () => {
    document.body.className = 'theme-light';
    canvasThemeChanged();
    const own = canvasSurfaceColors();
    expect([isDarkTheme(), uiCorner(4)]).toEqual([false, 4]);
    tellCanvasTheme(GM);
    expect(isDarkTheme()).toBe(true);
    expect(uiCorner(4)).toBe(0);
    expect(canvasBadgeColors()).toEqual({ background: GM.face, stroke: GM.ink });
    expect(canvasBadgeTheme().accent).toBe(GM.accent);
    expect(canvasSurfaceColors().face).toBe(GM.face);
    // The page's own scheme has no say in it
    document.body.className = 'theme-dark';
    expect(canvasSurfaceColors().face).toBe(GM.face);
    document.body.className = 'theme-light';
    tellCanvasTheme(null);
    expect(canvasSurfaceColors()).toEqual(own);
  });

  it('has what is drawn look again as it is told, once for each other theme', () => {
    const redraw = vi.fn();
    const stop = watchCanvasTheme(document.body, redraw);
    tellCanvasTheme(GM);
    tellCanvasTheme({ ...GM });
    expect(redraw).toHaveBeenCalledOnce();
    tellCanvasTheme({ ...GM, square: false });
    expect(redraw).toHaveBeenCalledTimes(2);
    stop();
  });

  it('goes to the players as the GM\'s map has it, and there gives the same', () => {
    document.body.className = `theme-dark ${SQUARE_CORNERS_CLASS}`;
    document.body.style.setProperty('--background-primary', '#221d17');
    document.body.style.setProperty('--text-normal', '#e8dfd0');
    canvasThemeChanged();
    const [here, sent] = [canvasTheme(), sharedMapTheme()];
    expect(sent).toMatchObject({ dark: true, square: true, face: '#221d17', ink: '#e8dfd0' });
    document.body.className = 'theme-light';
    const read = (colour: string): number => Number.parseInt(colour.slice(1), 16);
    tellCanvasTheme({ dark: sent.dark, square: sent.square, face: read(sent.face), ink: read(sent.ink), mono: read(sent.mono), accent: read(sent.accent) });
    expect(canvasTheme()).toEqual(here);
  });
});
