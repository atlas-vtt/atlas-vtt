import type { App } from 'obsidian';
import type { TokenEntity } from '../../types';
import type { LookHolder } from '../../tokenLooks/lookTypes';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { runInBackground } from '../../utils/backgroundTask';
import { ringDefaultsOf } from '../cardFrame';
import { placedBackground, placedChange, withUpdates, type PlacedLook } from '../placedLook';
import type { PanelChange } from '../ringPanelModel';
import { liveVellum, vellumAsked } from './liveVellum';

/** A placed token in Edit token: as placed, its own look as the dialog holds it, its library token's look, what it shows. */
export interface DialogToken {
  readonly token: TokenEntity;
  readonly value: PlacedLook;
  readonly library: LookHolder | null;
  readonly before: ShownLook;
}

/**
 * Makes the panel's `change` in the dialog's value, with the vellum it brings (`liveVellum`), held until the dialog
 * saves. A ring shows at once and its vellum follows; a chosen vellum shows once it is made. A vellum that comes back
 * after a newer choice (`current` no longer the value it was made for) is dropped.
 */
export function changeWithVellum(app: App, dialog: DialogToken, change: PanelChange, onChange: (next: PlacedLook) => void, current: () => PlacedLook): void {
  const { token, value, library, before } = dialog;
  const next = withUpdates(value, placedChange(value, change, library?.look));
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const after = resolveShownLook({ ...token, ...next }, library, defaultRing, ringOf);
  const vellum = {
    name: 'name' in token && token.name ? token.name : token.imagePath.slice(token.imagePath.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''),
    artPath: after.art.picture?.kind === 'vault' ? after.art.picture.path : token.imagePath,
    before, after, background: placedBackground(next, library?.look),
  };
  if (!vellumAsked(vellum, change)) {
    onChange(next);
    return;
  }
  const shown = 'vellum' in change ? value : next;
  if (shown !== value) onChange(shown);
  runInBackground(liveVellum(app, vellum, change, 'hold').then((background) => {
    if (!background || current() !== shown) return;
    onChange({ ...shown, look: { ...shown.look, background } });
  }), 'Making vellum in Edit token');
}
