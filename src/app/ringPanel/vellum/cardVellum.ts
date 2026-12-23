import { useEffect, useMemo, useRef, useState } from 'react';
import type { Vellum } from '../../tokenLooks/lookTypes';
import type { PortraitLook } from '../../tokenLooks/portraitLayout';
import type { PictureRef, ShownLook } from '../../tokenLooks/shownLook';
import { useArtReadings, type ArtReading, type ArtSource } from './artReadings';
import { QUICK_VELLUM, vellumPicture, type VellumOrder } from './makeVellum';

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
function quickVellum(key: string, order: VellumOrder): Promise<string | null> {
  let pending = painting.get(key);
  if (!pending) {
    pending = vellumPicture(order, QUICK_VELLUM).then((picture) => {
      const url = picture ? URL.createObjectURL(picture) : null;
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
function useQuickVellum(key: string | null, order: VellumOrder | null): string | null {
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
      quickVellum(key, order).then((url) => { if (latest.current === key) setShown({ key, url }); }, (error: unknown) => {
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
function cardVellumKey(url: string, seed: string, vellum: Vellum, shown: ShownLook): string {
  const { ring, art } = shown;
  return JSON.stringify([url, seed, vellum, art.scale, art.x, art.y, ring && [ring.id, ring.builtIn, ring.opening, ring.span, ring.aspect, ring.shape]]);
}

const withoutBackground = (look: PortraitLook): PortraitLook => ({ ...look, shown: { ...look.shown, background: null } });

/**
 * A creator card's figure with its vellum: the art cut out of its paper where it was on paper, and a quick vellum
 * behind it, painted from the art where the card puts it. Nothing lies behind art vellum cannot show through, and
 * nothing until the art is read. The stored vellum is made at save, at the size the token needs.
 */
export function useCardVellum(figure: CardLook, vellum: Vellum | null, seed: string, source: ArtSource | null): CardLook {
  const [reading] = useArtReadings(vellum !== null && source ? [source] : []);
  const shows = vellum !== null && reading !== undefined && reading.surface !== 'opaque';
  const key = shows && figure.art ? cardVellumKey(figure.art, seed, vellum, figure.look.shown) : null;
  const order = useMemo((): VellumOrder | null => (key && reading ? orderOf(reading, seed, vellum!, figure.look.shown) : null), [key]);
  const quick = useQuickVellum(key, order);
  return useMemo((): CardLook => {
    if (vellum === null) return figure;
    if (!shows || !reading) return { ...figure, look: withoutBackground(figure.look) };
    const art = reading.cutOutUrl ?? figure.art;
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
  }, [figure, vellum, shows, reading, quick]);
}

function orderOf(reading: ArtReading, seed: string, vellum: Vellum, shown: ShownLook): VellumOrder {
  return { seed, artKey: 'card', art: () => Promise.resolve(reading.art), shown, vellum, moving: reading.moving };
}
