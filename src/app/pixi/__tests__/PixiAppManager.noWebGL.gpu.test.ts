import { isWebGLSupported } from 'pixi.js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PixiAppManager } from '../PixiAppManager';

type GetContext = (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => RenderingContext | null;

/**
 * A machine that never had WebGL (hardware acceleration off, a blocklisted driver): refused before
 * PIXI first asks, which it remembers for the session, so this file stands apart from the one where
 * WebGL worked at first.
 */
describe('PixiAppManager.init on a machine without WebGL', () => {
  beforeAll(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as GetContext;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : original.call(this, type, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext);
    vi.stubGlobal('createEl', (tag: string): HTMLElement => document.createElement(tag));
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it('shows the view why, with the link to help, instead of drawing the map with another renderer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(isWebGLSupported()).toBe(false);
    const container = document.body.appendChild(document.createElement('div'));
    const manager = new PixiAppManager(320, 240);

    await expect(manager.init(container)).rejects.toThrow();

    expect(container.querySelector('.atlas-no-graphics a')?.getAttribute('href')).toBe('https://atlas-vtt.dev/docs/reference/graphics');
    expect(container.querySelector('canvas')).toBeNull();
    manager.destroy();
  });
});
