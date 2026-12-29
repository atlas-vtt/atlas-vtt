import { useEffect, useMemo, useState } from 'react';
import type { Vellum } from '../../tokenLooks/lookTypes';
import { isAutoVellum, takesAutoVellum, vellumOf } from '../../tokenLooks/lookVellum';
import type { TokenPreview } from '../../packages/components/asset-manager/token-creator/types';
import type { PortraitLook } from '../../tokenLooks/portraitLayout';
import type { PictureRef, ShownLook, ShownRing } from '../../tokenLooks/shownLook';
import { useArtReadings, type ArtReading, type ArtSource } from './artReadings';
import { KeptJobs } from './keptJobs';
import { vellumBoxOf } from './liveVellum';
import { QUICK_VELLUM, vellumPicture, type VellumOrder } from './makeVellum';
import { letGoOfUrl, useShownUrls } from './shownUrls';
import { vellumShows, vellumShowsBehind } from './vellumShows';

/** A card's token as its portrait draws it (`useCardFigure`). */
export interface CardLook {
  readonly look: PortraitLook;
  readonly art: string | null;
}

/** How long a card waits after a change of its art's place before it paints its vellum anew: the hand may still move. */
export const VELLUM_REST_MS = 160;
/** Quick vellums kept, by what they are a picture of. */
const KEPT = 500;

const painted = new KeptJobs<string | null>(KEPT, (url) => { if (url) letGoOfUrl(url); });

/** Every quick vellum let go and every one being painted stopped: Atlas unloads. */
export const forgetQuickVellums = (): void => painted.clear();

/** An address for `picture` once it is decoded: a background that names a picture still to be decoded shows bare art meanwhile. */
async function drawable(picture: Blob): Promise<string> {
  const url = URL.createObjectURL(picture);
  const image = new Image();
  image.src = url;
  await image.decode().catch(() => undefined);
  return url;
}

/** The quick vellum of `order` at the address a portrait loads it from, painted once per `key` while a card wants it. */
function quickVellum(key: string, order: VellumOrder, auto: boolean, wanted: AbortSignal): Promise<string | null> {
  return painted.run(key, async (signal) => {
    const picture = await vellumPicture(order, QUICK_VELLUM, signal);
    return picture && vellumShows(picture.clear, auto) ? drawable(picture.picture) : null;
  }, wanted);
}

/** A card's quick vellum by what it is a picture of (`key`): which art (`art`), in which colour (`colour`), and its place. */
interface QuickKey {
  readonly key: string;
  readonly art: string;
  readonly colour: string;
}

/**
 * The quick vellum of the latest `key`: the first and one in a new colour at once, one for a new place once the hand
 * rests (`VELLUM_REST_MS`), and meanwhile the one before, so nothing blinks; never one from before None, nor one of the
 * card's art from before. A job that comes back after a newer choice is dropped, and one a card no longer wants stops.
 */
function useQuickVellum(quick: QuickKey | null, order: VellumOrder | null, auto: boolean): string | null {
  const [shown, setShown] = useState<(QuickKey & { url: string | null }) | null>(null);
  const key = quick?.key ?? null;
  const onlyMoved = shown !== null && shown.art === quick?.art && shown.colour === quick.colour;
  useEffect(() => {
    if (quick === null || order === null) {
      setShown(null);
      return undefined;
    }
    const done = painted.state(quick.key);
    if (done !== undefined) {
      setShown({ ...quick, url: done });
      return undefined;
    }
    const wanted = new AbortController();
    const paint = (): void => {
      quickVellum(quick.key, order, auto, wanted.signal).then((url) => { if (!wanted.signal.aborted) setShown({ ...quick, url }); }, (error: unknown) => {
        if (wanted.signal.aborted) return;
        console.warn('[Vellum] Could not paint a quick vellum:', error);
        setShown({ ...quick, url: null });
      });
    };
    const timer = onlyMoved ? window.setTimeout(paint, VELLUM_REST_MS) : null;
    if (timer === null) paint();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      wanted.abort();
    };
    // `order` belongs to `key`: what it holds is what the key names.
  }, [key]);
  return quick === null || shown?.art !== quick.art ? null : shown.url;
}

/** What makes a card's quick vellum the same picture: its art, its place, the ring's opening, the colour. */
function cardVellumKey(url: string, seed: string, choice: CardVellumChoice, shown: ShownLook): QuickKey {
  const { ring, art } = shown;
  const colour = JSON.stringify([choice.vellum, choice.auto]);
  // `art` tracks the art URL alone so typing a name (changing `seed`) debounces the repaint without blinking vellum away.
  return { art: url, colour, key: JSON.stringify([url, seed, colour, art.scale, art.x, art.y, vellumBoxOf(ring)]) };
}

/** The vellum a card shows: one chosen, or one that comes by itself (`auto`), which shows only behind art that leaves enough of it clear. */
export interface CardVellumChoice {
  readonly vellum: Vellum;
  readonly auto: boolean;
}

/**
 * The vellum of a card that shows `ring`: the one its look names, the one that came by itself only while the ring takes it
 * (`takesAutoVellum`), and with nothing chosen (`background` absent) vellum by itself where a ring is on a new card or
 * was put on the edited token, never on one only opened. `null` (None) shows none.
 */
export function cardVellumChoice(card: Pick<TokenPreview, 'look' | 'hadVellumRing'>, ring: Pick<ShownRing, 'background'> | null): CardVellumChoice | null {
  const background = card.look?.background;
  const vellum = vellumOf(background);
  if (vellum !== null) {
    const auto = isAutoVellum(background);
    return auto && !takesAutoVellum(ring) ? null : { vellum, auto };
  }
  return background === undefined && takesAutoVellum(ring) && card.hadVellumRing !== true ? { vellum: true, auto: true } : null;
}

const withoutBackground = (look: PortraitLook): PortraitLook => ({ ...look, shown: { ...look.shown, background: null } });

/**
 * A creator card's figure with its vellum: the art cut out of its paper where it was on paper, and a quick vellum
 * behind it, painted from the art where the card puts it. Nothing lies behind art vellum cannot show through, and
 * nothing until the art is read. The stored vellum is made at save, at the size the token needs.
 */
export function useCardVellum(figure: CardLook, choice: CardVellumChoice | null, seed: string, source: ArtSource | null): CardLook {
  const [reading] = useArtReadings(choice !== null && source ? [source] : []);
  // Art on paper is cut out only for vellum chosen by hand.
  const cut = choice !== null && !choice.auto && reading?.surface === 'paper';
  const auto = choice?.auto ?? false;
  const shows = useMemo(() => choice !== null && !!reading && figure.art !== null && vellumShowsBehind(reading.masks, figure.look.shown, { auto, cut }), [choice !== null, reading, figure, auto, cut]);
  const quick = shows && choice && figure.art ? cardVellumKey(figure.art, seed, choice, figure.look.shown) : null;
  const order = useMemo((): VellumOrder | null => (quick && reading && choice ? orderOf(reading, seed, choice.vellum, figure.look.shown) : null), [quick?.key]);
  const url = useQuickVellum(quick, order, choice?.auto ?? false);
  const cutOut = shows && cut ? reading.cutOutUrl : null;
  useShownUrls(url, cutOut);
  return useMemo((): CardLook => {
    if (choice === null) return figure;
    if (!shows || !reading) return { ...figure, look: withoutBackground(figure.look) };
    const art = cutOut ?? figure.art;
    const original = figure.art;
    const background: PictureRef | null = url ? { kind: 'vault', path: url } : null;
    const look: PortraitLook = {
      shown: { ...figure.look.shown, background: background && { kind: 'picture', picture: background } },
      pictureUrl: (ref) => {
        if (ref.kind === 'vault' && url !== null && ref.path === url) return url;
        const shownUrl = figure.look.pictureUrl(ref);
        return shownUrl !== null && shownUrl === original ? art : shownUrl;
      },
    };
    return { look, art };
  }, [figure, choice?.vellum, choice?.auto, shows, reading, url, cutOut]);
}

function orderOf(reading: ArtReading, seed: string, vellum: Vellum, shown: ShownLook): VellumOrder {
  return { seed, artKey: 'card', art: () => Promise.resolve(reading.art), shown, vellum, moving: reading.moving };
}
