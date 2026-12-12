// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showNoGraphicsMessage } from '../../src/app/pixi/noGraphicsMessage';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.empty();
});

describe('the map view without WebGL', () => {
  it('says what to turn on and links to the graphics help page, which opens in the browser', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const view = document.body.createDiv();

    showNoGraphicsMessage(view);

    expect(view.textContent).toContain('Atlas needs graphics acceleration to draw maps.');
    const link = view.querySelector<HTMLAnchorElement>('a.atlas-no-graphics__link')!;
    expect(link.textContent).toBe('Graphics troubleshooting');
    expect(link.href).toBe('https://atlas-vtt.dev/docs/reference/graphics');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(open).toHaveBeenCalledWith('https://atlas-vtt.dev/docs/reference/graphics');
    expect(click.defaultPrevented).toBe(true);
  });
});
