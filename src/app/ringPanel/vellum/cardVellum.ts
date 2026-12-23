import { useEffect, useMemo, useRef, useState } from 'react';
import type { Vellum } from '../../tokenLooks/lookTypes';
import { isAutoVellum, vellumOf } from '../../tokenLooks/lookVellum';
import type { TokenPreview } from '../../packages/components/asset-manager/token-creator/types';
import type { PortraitLook } from '../../tokenLooks/portraitLayout';
import type { PictureRef, ShownLook } from '../../tokenLooks/shownLook';
import { useArtReadings, type ArtReading, type ArtSource } from './artReadings';
import { QUICK_VELLUM, vellumPicture, vellumShows, type VellumOrder } from './makeVellum';

/** A card's token as its portrait draws it (`useCardFigure`). */
export interface CardLook {
  readonly look: PortraitLook;
  readonly art: string | null;
}

/** How long a card waits after a change of its art's place before it paints its vellum anew: the hand may still move. */
export const VELLUM_REST_MS = 160;
/** Quick vellums kept, by what they are a picture of. */
const KEPT = 500;

const painting = new Map<string, Promise<string | null>>();
const painted = new Map<string, string | null>();

function keep(key: string, url: string | null): void {
  painted.set(key, url);
  while (painted.size > KEPT) {
    const [oldest, old] = painted.entries().next().value!;
    painted.delete(oldest);
    painting.delete(oldest);
    if (old) URL.revokeObjectURL(old);
  }
}

/** The quick vellum of `order` at the address a portrait loads it from, painted once per `key`. */
function quickVellum(key: string, order: VellumOrder, auto: boolean): Promise<string | null> {
  let pending = painting.get(key);
  if (!pending) {
    pending = vellumPicture(order, QUICK_VELLUM).then((painted) => {
      const url = painted && vellumShows(painted.clear, auto) ? URL.createObjectURL(painted.picture) : null;
      keep(key, url);
      return url;
    });
    pending.catch(() => painting.delete(key));
    painting.set(key, pending);
  }
  return pending;
}

/**
 * The quick vellum of the latest `key`: the first at once, a later one once the hand rests (`VELLUM_REST_MS`), and
 * meanwhile the one before, so a drag stays smooth. A job that comes back after a newer choice is dropped.
 */
function useQuickVellum(key: string | null, order: VellumOrder | null, auto: boolean): string | null {
  const [shown, setShown] = useState<{ key: string; url: string | null } | null>(null);
  const latest = useRef(key);
  latest.current = key;
  const showsAny = shown !== null;
  useEffect(() => {
    if (key === null || order === null) return undefined;
    const done = painted.get(key);
    if (done !== undefined) {
      setShown({ key, url: done });
      return undefined;
    }
    const paint = (): void => {
      quickVellum(key, order, auto).then((url) => { if (latest.current === key) setShown({ key, url }); }, (error: unknown) => {
        console.warn('[Vellum] Could not paint a quick vellum:', error);
      });
    };
    if (!showsAny) {
      paint();
      return undefined;
    }
    const timer = window.setTimeout(paint, VELLUM_REST_MS);
    return () => window.clearTimeout(timer);
    // `order` belongs to `key`: what it holds is what the key names.
  }, [key]);
  return key === null ? null : shown?.url ?? null;
}

/** What makes a card's quick vellum the same picture: its art, its place, the ring's opening, the colour. */
function cardVellumKey(url: string, seed: string, choice: CardVellumChoice, shown: ShownLook): string {
  const { ring, art } = shown;
  return JSON.stringify([url, seed, choice.vellum, choice.auto, art.scale, art.x, art.y, ring && [ring.id, ring.builtIn, ring.opening, ring.span, ring.aspect, ring.shape]]);
}

/** The vellum a card shows: one chosen, or one that comes by itself (`auto`), which shows only behind art that leaves enough of it clear. */
export interface CardVellumChoice {
  readonly vellum: Vellum;
  readonly auto: boolean;
}

/**
 * The vellum of a card that shows a ring or none (`framed`): the one its look names, the one that came by itself only
 * while it wears a ring, and with nothing chosen (`background` absent) vellum by itself where a ring is on a new card
 * or was put on the edited token, never on one only opened. `null` (None) shows none.
 */
export function cardVellumChoice(card: Pick<TokenPreview, 'look' | 'hadRing'>, framed: boolean): CardVellumChoice | null {
  const background = card.look?.background;
  const vellum = vellumOf(background);
  if (vellum !== null) {
    const auto = isAutoVellum(background);
    return auto && !framed ? null : { vellum, auto };
  }
  return background === undefined && framed && card.hadRing !== true ? { vellum: true, auto: true } : null;
}

const withoutBackground = (look: PortraitLook): PortraitLook => ({ ...look, shown: { ...look.shown, background: null } });

/**
 * A creator card's figure with its vellum: the art cut out of its paper where it was on paper, and a quick vellum
 * behind it, painted from the art where the card puts it. Nothing lies behind art vellum cannot show through, and
 * nothing until the art is read. The stored vellum is made at save, at the size the token needs.
 */
export function useCardVellum(figure: CardLook, choice: CardVellumChoice | null, seed: string, source: ArtSource | null): CardLook {
  const [reading] = useArtReadings(choice !== null && source ? [source] : []);
  const shows = choice !== null && reading !== undefined && reading.surface !== 'opaque' && !(choice.auto && reading.surface === 'paper');
  const key = shows && figure.art ? cardVellumKey(figure.art, seed, choice, figure.look.shown) : null;
  const order = useMemo((): VellumOrder | null => (key && reading && choice ? orderOf(reading, seed, choice.vellum, figure.look.shown) : null), [key]);
  const quick = useQuickVellum(key, order, choice?.auto ?? false);
  return useMemo((): CardLook => {
    if (choice === null) return figure;
    if (!shows || !reading) return { ...figure, look: withoutBackground(figure.look) };
    // Art on paper is cut out only for vellum chosen by hand.
    const art = choice.auto ? figure.art : reading.cutOutUrl ?? figure.art;
    const original = figure.art;
    const background: PictureRef | null = quick ? { kind: 'vault', path: quick } : null;
    const look: PortraitLook = {
      shown: { ...figure.look.shown, background: background && { kind: 'picture', picture: background } },
      pictureUrl: (ref) => {
        if (ref.kind === 'vault' && quick !== null && ref.path === quick) return quick;
        const url = figure.look.pictureUrl(ref);
        return url !== null && url === original ? art : url;
      },
    };
    return { look, art };
  }, [figure, choice?.vellum, choice?.auto, shows, reading, quick]);
}

function orderOf(reading: ArtReading, seed: string, vellum: Vellum, shown: ShownLook): VellumOrder {
  return { seed, artKey: 'card', art: () => Promise.resolve(reading.art), shown, vellum, moving: reading.moving };
}
