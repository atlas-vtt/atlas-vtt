import type { App } from 'obsidian';
import type { TokenEntity } from '../../types';
import type { LookBackground, LookHolder } from '../../tokenLooks/lookTypes';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { runInBackground } from '../../utils/backgroundTask';
import { ringDefaultsOf } from '../cardFrame';
import { placedBackground, placedChange, withUpdates, type PlacedLook } from '../placedLook';
import type { PanelChange } from '../ringPanelModel';
import { askedBackground, askKey, liveAsk, shownWhileMade, vellumAsked, type LiveVellumToken } from './liveVellum';
import { heldKeeper, makeVellum, type VellumAsk } from './vellumJob';

/**
 * The vellums an open Edit token dialog is making, and the value its ring panel asked for meanwhile: shown with the
 * background it had until each is made (`shownWhileMade`). A save waits for them, so it stores the vellum the dialog
 * shows; once the dialog goes (`close`), what is still being made is dropped.
 */
export class DialogVellums {
  private readonly running = new Map<string, Promise<void>>();
  private closed = false;
  private asked: { readonly value: PlacedLook; readonly shown: PlacedLook } | null = null;

  get open(): boolean {
    return !this.closed;
  }

  /** What the panel asked for, where `shown` is the value it showed for that; else `shown` itself, set some other way. */
  askedOver(shown: PlacedLook): PlacedLook {
    return this.asked?.shown === shown ? this.asked.value : shown;
  }

  /** Remembers `asked` and gives the value that shows it meanwhile, over `shown`, the value shown before. */
  ask(asked: PlacedLook, shown: PlacedLook): PlacedLook {
    const showing = shownWhileMade(asked, shown);
    this.asked = { value: asked, shown: showing };
    return showing;
  }

  /** Makes the vellum `key` names, once however often it is asked for while it is being made. */
  make(key: string, job: () => Promise<void>): void {
    if (this.running.has(key)) return;
    const made = job().finally(() => { this.running.delete(key); });
    this.running.set(key, made);
    runInBackground(made, 'Making vellum in Edit token');
  }

  /** Calls `then` once nothing is being made: at once where nothing is. */
  settled(then: () => void): void {
    if (this.running.size === 0) return then();
    void Promise.allSettled([...this.running.values()]).then(() => this.settled(then));
  }

  close(): void {
    this.closed = true;
  }
}

/** A placed token in Edit token: as placed, its own look as the dialog holds it, its library token's look, what it shows. */
export interface DialogToken {
  readonly token: TokenEntity;
  readonly value: PlacedLook;
  readonly library: LookHolder | null;
  readonly before: ShownLook;
}

const artName = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');

/** The token as `value` makes it, from what it showed (`before`), as a vellum is made for it. */
function vellumToken(app: App, { token, library, before }: Omit<DialogToken, 'value'>, value: PlacedLook): LiveVellumToken {
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const after = resolveShownLook({ ...token, ...value }, library, defaultRing, ringOf);
  return {
    name: 'name' in token && token.name ? token.name : artName(token.imagePath),
    artPath: after.art.picture?.kind === 'vault' ? after.art.picture.path : token.imagePath,
    before, after, background: placedBackground(value, library?.look),
  };
}

/** `value` with `background` as its own. */
const withOwnBackground = (value: PlacedLook, background: LookBackground | null): PlacedLook => ({ ...value, look: { ...value.look, background } });

/**
 * Makes the panel's `change` in the dialog's value, with the vellum it brings, held until the dialog saves. A ring shows
 * at once and its vellum follows; a chosen vellum shows once it is made. Each choice is made over the one the panel
 * asked for before, also while that is still being made, and a vellum is taken only while the panel still asks for it:
 * a newer choice of ring, background or art drops it, a new colour or Over the ring keeps it.
 */
export function changeWithVellum(app: App, dialog: DialogToken, change: PanelChange, onChange: (next: PlacedLook) => void, current: () => PlacedLook, vellums: DialogVellums): void {
  const { value, library } = dialog;
  const base = vellums.askedOver(value);
  const next = withUpdates(base, placedChange(base, change, library?.look));
  const changed = vellumToken(app, dialog, next);
  const background = askedBackground(changed);
  const asked = background === changed.background || background === undefined ? next : withOwnBackground(next, background);
  onChange(vellums.ask(asked, value));
  const askOf = (looked: PlacedLook): VellumAsk | null => {
    const token = vellumToken(app, dialog, looked);
    const wanted = vellumAsked(token);
    return wanted && liveAsk(app, token, wanted);
  };
  const ask = askOf(asked);
  if (!ask) return;
  const key = askKey(ask);
  const stillAsked = (): PlacedLook | null => {
    const now = vellums.askedOver(current());
    const again = vellums.open && askOf(now);
    return again && askKey(again) === key ? now : null;
  };
  vellums.make(key, () => makeVellum(ask, heldKeeper, {
    wanted: () => stillAsked() !== null,
    take: (made) => {
      const now = stillAsked();
      if (!now) return made?.release();
      const shown = current();
      onChange(vellums.ask(made ? withOwnBackground(now, made.background) : shownWhileMade(now, shown), shown));
    },
  }));
}
