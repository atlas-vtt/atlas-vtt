import { describe, expect, it } from 'vitest';
import { installLookSource, lookSource, type LookSubject } from '../../../src/app/tokenLooks/lookSource';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { LookChange, LookSource } from '../../../src/app/tokenLooks/shownLook';

describe('the look source drawers ask', () => {
  it('shows built-in rings alone, iron by default, where nothing was installed', () => {
    expect(lookSource.shownLook({ imagePath: 'a.webp' }).ring?.id).toBe('atlas:iron');
    expect(lookSource.shownLook({ imagePath: 'a.webp', look: { ring: 'atlas:oak' } }).ring?.id).toBe('atlas:oak');
    expect(lookSource.shownLook({ imagePath: 'a.webp', showRing: false }).ring).toBeNull();
    expect(lookSource.pictureUrl({ kind: 'vault', path: 'atlas-vtt/rings/a.webp' })).toBeNull();
  });

  it('answers from the source installed last, passes its changes on, and draws all anew when sources change', () => {
    const changes: boolean[] = [];
    const stopListening = lookSource.onChange((change) => changes.push(change.all));
    let tell: (change: LookChange<LookSubject>) => void = () => {};
    const oak = shownBuiltInRing('atlas:oak');
    const source: LookSource<LookSubject> = {
      shownLook: () => ({ ring: oak, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, effects: [] }),
      defaultRing: () => oak,
      pictureUrl: () => 'app://x',
      onChange: (listener) => { tell = listener; return () => { tell = () => {}; }; },
    };

    const uninstall = installLookSource(source);
    expect(lookSource.defaultRing()).toBe(oak);
    tell({ all: false, touches: () => false });
    uninstall();
    tell({ all: false, touches: () => false });
    stopListening();

    expect(changes).toEqual([true, false, true]);
    expect(lookSource.defaultRing()?.id).toBe('atlas:iron');
  });
});
