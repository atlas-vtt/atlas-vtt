import { describe, expect, it } from 'vitest';
import { DICE_COLOUR_OPTIONS, parseHex, type DiceFont, type Rgb } from '../../../src/app/dice3d/diceLook';
import { resolveLook, type ResolvedLook } from '../../../src/app/dice3d/dieSkin';
import { shownContrast, shownLuminance } from '../../../src/app/dice3d/stageTone';
import { DICE_SET_COLOURS } from '../../../src/app/gameSystems/diceSets';

/** WCAG AA for large text: a lone die's numerals stand some 29 px tall on the roll stage. */
const AA_LARGE = 3;

function rgb(hex: string | null): Rgb {
  const parsed = parseHex(hex ?? '');
  if (parsed === null) throw new Error(`not a colour: ${hex}`);
  return parsed;
}

/** A die in `colour` as a dice set or the theme's accent gives it one (`dieColours.ts`). */
function coloured(colour: Rgb, font: DiceFont = 'scifi'): ResolvedLook {
  return resolveLook({ colour: 'accent', font }, colour);
}

/** Every built-in look with a body of its own colour, and every colour a dice set offers. */
function builtInLooks(): [string, ResolvedLook][] {
  const fonts: DiceFont[] = ['medieval', 'scifi'];
  return fonts.flatMap((font) => [
    ...DICE_COLOUR_OPTIONS.filter(({ value }) => value !== 'light').map(({ value }): [string, ResolvedLook] => [`${font} ${value}`, resolveLook({ colour: value, font }, null)]),
    ...DICE_SET_COLOURS.map(({ value, label }): [string, ResolvedLook] => [`${font} set ${label}`, coloured(rgb(value), font)]),
  ]);
}

describe('numerals on a coloured die', () => {
  it('read on every built-in colour as the stage shows its face', () => {
    for (const [name, look] of builtInLooks()) {
      expect(shownContrast(rgb(look.ink), rgb(look.body)), `${name}: ${look.ink} on ${look.body}`).toBeGreaterThanOrEqual(AA_LARGE);
    }
  });

  it('read on any colour a set or the theme gives a die', () => {
    const steps = Array.from({ length: 16 }, (_, i) => i * 17);
    for (const r of steps) {
      for (const g of steps) {
        for (const b of steps) {
          const look = coloured([r, g, b]);
          expect(shownContrast(rgb(look.ink), [r, g, b]), `${look.ink} on ${look.body}`).toBeGreaterThanOrEqual(AA_LARGE);
        }
      }
    }
  });

  it('are dark in the body\'s own hue, not black, where they are dark', () => {
    const order = ([r, g, b]: Rgb): string => (['r', 'g', 'b'] as const).map((name, i) => [name, [r, g, b][i]!] as const).sort((x, y) => y[1] - x[1]).map(([name]) => name).join('');
    for (const [name, look] of builtInLooks()) {
      const [ink, body] = [rgb(look.ink), rgb(look.body)];
      if (shownLuminance(ink) > shownLuminance(body)) continue;
      expect(order(ink), `${name}: ${look.ink} on ${look.body}`).toBe(order(body));
    }
  });

  it('keep light numerals on dark dice', () => {
    expect(resolveLook({ colour: 'dark', font: 'scifi' }, null).ink).toBe('#e2e8f0');
    expect(coloured(rgb('#1f1e21')).ink).toBe('#e2e8f0');
    expect(coloured(rgb('#4338ca')).ink).toBe('#e2e8f0');
  });
});

describe('the stage\'s view of a colour', () => {
  it('is the luminance the stage drew faces and numerals with', () => {
    // Painted colour and the median of its pixels on a d20's top face, as
    // tests/gpu/diceNumeralContrast.gpu.test.ts measured them on 2026-12-23.
    const drawn: [string, string][] = [
      ['#1f1e21', '#4a3f3b'], ['#e2e8f0', '#ededec'], ['#8a5cf5', '#d39aef'], ['#c0392b', '#f87654'],
      ['#d9822b', '#f5c36b'], ['#c9a227', '#ecd675'], ['#6b8f3a', '#b6c86d'], ['#2a9d8f', '#8ad2bd'],
      ['#3b82c4', '#8cbedd'], ['#d46a8a', '#f5afb9'], ['#b91c1c', '#f85747'], ['#ea580c', '#ffa254'],
      ['#ca8a04', '#efc75e'], ['#4d7c0f', '#94b747'], ['#0f766e', '#53b198'], ['#1d4ed8', '#6581e6'],
      ['#4338ca', '#8763e1'], ['#7e22ce', '#cb50e3'], ['#be185d', '#f95885'], ['#e7dcc3', '#eeeae0'],
      ['#64748b', '#abb0b7'], ['#4d110b', '#863631'], ['#062c27', '#334d40'], ['#2d1b56', '#5b3d73'],
      ['#312503', '#61462d'], ['#082064', '#334187'], ['#510524', '#8c2f3e'], ['#292721', '#57483a'],
    ];
    const asShown = ([r, g, b]: Rgb): number => {
      const linear = [r, g, b].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
    };
    for (const [painted, shown] of drawn) {
      expect(Math.abs(shownLuminance(rgb(painted)) - asShown(rgb(shown))), `${painted} drawn as ${shown}`).toBeLessThan(0.01);
    }
  });
});
