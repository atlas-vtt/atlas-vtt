// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundRow } from '../../../src/app/ringPanel/LookOptions';
import { previewPanelValue } from '../../../src/app/ringPanel/creatorLook';
import { MIXED, panelValueOf, shared, withShownBackground, type PanelValue } from '../../../src/app/ringPanel/ringPanelModel';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';

afterEach(cleanup);

const value = (background: PanelValue['background']): PanelValue => ({ ring: undefined, colour: null, background, over: false });
const goblin = { picture: 'atlas-vtt/assets/look-Goblin_vellum_1798066987642_aaaaaa.webp', vellum: '#93a07c' };
const orc = { picture: 'atlas-vtt/assets/look-Orc_vellum_1798066987642_bbbbbb.webp', vellum: '#93A07C' };
const auto = { picture: 'atlas-vtt/assets/look-Imp_vellum_1798066987642_cccccc.webp', vellum: true as const, auto: true as const };

function row(background: ReturnType<typeof shared<'background'>>, noVellum: string | null = null, onChange = vi.fn()) {
  render(<TooltipProvider><BackgroundRow value={background} onChange={onChange} onPicture={() => undefined} noVellum={noVellum} /></TooltipProvider>);
  return onChange;
}

describe('what the background row tells', () => {
  it('marks a vellum several tokens wear, each in a picture of its own', () => {
    const tokens = [value(goblin), value(orc)];
    expect(shared(tokens, 'background')).not.toBe(MIXED);
    row(shared(tokens, 'background'));
    expect(screen.getByRole('button', { name: 'Sage vellum' }).getAttribute('aria-pressed')).toBe('true');
    // Vellum by itself and vellum chosen in the art's colour are the same choice; a vellum and none are not.
    expect(shared([value(auto), value({ picture: 'atlas:vellum', vellum: true })], 'background')).not.toBe(MIXED);
    expect(shared([value(goblin), value(null)], 'background')).toBe(MIXED);
  });

  it('marks None for a token turned to No ring whose vellum came with its ring', () => {
    const look = { ring: null, background: auto };
    expect(previewPanelValue({ look, showRing: false }, false, null).background).toBeNull();
    expect(withShownBackground(panelValueOf(look, false), null).background).toBeNull();
    // One chosen by hand stays without a ring.
    const chosen = { ring: null, background: { ...goblin } };
    expect(previewPanelValue({ look: chosen, showRing: false }, false, null).background).toEqual(goblin);
    row(previewPanelValue({ look, showRing: false }, false, null).background);
    expect(screen.getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Vellum in the art\'s colour' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('greys the colour of one\'s own with the other vellums where none can show, and says why where it is pointed at', () => {
    const onChange = row(undefined, 'The art fills the opening: nothing behind it shows');
    const own = screen.getByLabelText('Vellum in your colour', { selector: 'input' });
    expect(document.getElementById(own.getAttribute('aria-describedby') ?? '')?.textContent).toBe('The art fills the opening: nothing behind it shows');
    expect(own.closest('.atlas-swatch')!.className).toContain('atlas-look-swatch--off');
    // Still reachable by keyboard, so its tooltip tells why; it chooses nothing.
    expect(own.hasAttribute('disabled')).toBe(false);
    expect(own.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(own, { target: { value: '#123456' } });
    own.dispatchEvent(new Event('change'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
