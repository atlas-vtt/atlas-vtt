import type { App } from 'obsidian';
import type { TokenPreview } from '../../packages/components/asset-manager/token-creator/types';
import { imageDimensions, imageHeader } from '../../imageProcessing/imageDimensions';
import { clearInOpening } from '../../imageProcessing/openingClear';
import { vellumWaits } from '../../tokenLooks/lookVellum';
import type { LookBackground, TokenLook, Vellum } from '../../tokenLooks/lookTypes';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import { cardRing, ringDefaultsOf, type RingDefaults } from '../cardFrame';
import { readArt, readingOf, type ArtStill } from './artReadings';
import { cardSource } from '../cardShown';
import { cardVellumChoice, type CardVellumChoice } from './cardVellum';
import { STORED_VELLUM, storeVellum, vellumPicture, type VellumWriter } from './makeVellum';
import { vellumFrame } from './vellumFrame';
import { vellumShows } from './vellumShows';

/** The vellum a card's save makes: chosen or come by itself, and whether its art is cut out of its paper first. */
export interface CardVellumSave extends CardVellumChoice {
  /** Only vellum chosen by hand cuts art out of its paper. */
  readonly cutPaper: boolean;
}

/** A stored vellum already painted in memory, ready to be written into a save's batch. */
export interface PaintedSavedVellum {
  readonly bytes: ArrayBuffer;
  readonly vellum: Vellum;
  readonly auto: boolean;
}

/**
 * What a new card's save makes of its vellum (`cardVellumChoice`); null for none. Art read as lying on paper is cut out
 * of it for vellum chosen by hand.
 */
export async function cardVellumSave(app: App, card: TokenPreview, framed: boolean): Promise<CardVellumSave | null> {
  const choice = cardVellumChoice(card, framed ? cardRing(card, ringDefaultsOf(app)) : null);
  if (!choice) return null;
  // A card's upload is read already where its small copy is still being made: only the art counts.
  const source = choice.auto ? null : cardSource(app, card, ringDefaultsOf(app));
  if (!source) return { ...choice, cutPaper: false };
  const reading = await readArt(source).catch(() => null);
  return { ...choice, cutPaper: reading?.surface === 'paper' };
}

export const withoutLookBackground = (look: TokenLook | undefined): TokenLook | undefined => {
  if (!look || !('background' in look)) return look;
  const { background: _made, ...rest } = look;
  return Object.keys(rest).length > 0 ? rest : undefined;
};

/** What a token's vellum is made for: its look as it is saved, its art and its name. */
export interface VellumSubject {
  readonly look: TokenLook | undefined;
  readonly showRing: boolean | undefined;
  /** The art the token shows, cut out where it is to be, as a still. */
  readonly art: ArtStill;
  /** Names the vellum's file and seeds its skin. */
  readonly name: string;
}

/**
 * True only when the art is guaranteed to have no alpha transparency (an opaque/uncut-paper reading or a JPEG upload)
 * and covers 100% of the ring's opening, so `renderVellum` would always measure `clear === 0` and discard the result.
 */
async function isGuaranteedHiddenVellum(
  shown: ReturnType<typeof resolveShownLook>,
  art: Blob,
  artSize: { readonly width: number; readonly height: number } | null,
  sourceKey: string | null,
  sourceFile: Blob | null,
  cutPaper: boolean,
): Promise<boolean> {
  if (cutPaper) return false;
  const reading = sourceKey ? readingOf(sourceKey) : undefined;
  const opaqueReading = reading !== undefined && reading !== null && reading.surface !== 'see-through';
  const opaque = opaqueReading || (sourceFile !== null && (await imageHeader(sourceFile).catch(() => null))?.format === 'jpeg');
  if (!opaque) return false;
  const dimensions = artSize ?? await imageDimensions(art);
  if (!dimensions) return false;
  const frame = vellumFrame(shown, dimensions);
  if (!frame) return true;
  return clearInOpening(null, dimensions, frame.placement, frame.aspect) === 0;
}

/**
 * Paints the stored vellum `plan` asks for without writing it to disk, returning null where none would show.
 * Runs in the image workers, at `behind` priority when preparing ahead of a save.
 */
export async function paintSavedVellum(
  defaults: RingDefaults,
  subject: VellumSubject,
  plan: CardVellumChoice | null,
  options: {
    signal?: AbortSignal;
    behind?: boolean;
    artSize?: { readonly width: number; readonly height: number };
    sourceKey?: string | null;
    sourceFile?: Blob | null;
    cutPaper?: boolean;
  } = {},
): Promise<PaintedSavedVellum | null> {
  if (!plan) return null;
  const shown = resolveShownLook({ look: subject.look, showRing: subject.showRing }, null, defaults.defaultRing, defaults.ringOf);
  if (await isGuaranteedHiddenVellum(shown, subject.art.still, options.artSize ?? null, options.sourceKey ?? null, options.sourceFile ?? null, options.cutPaper ?? false)) {
    return null;
  }
  const order = { seed: subject.name, artKey: subject.name, art: () => Promise.resolve(subject.art.still), shown, vellum: plan.vellum, moving: subject.art.moving };
  const painted = await vellumPicture(order, STORED_VELLUM, options.signal, options.behind ?? false);
  if (!painted || !vellumShows(painted.clear, plan.auto)) return null;
  return { bytes: await painted.picture.arrayBuffer(), vellum: plan.vellum, auto: plan.auto };
}

/** Stores an already-painted vellum via `write` and returns its `LookBackground`. */
export async function writePaintedVellum(name: string, painted: PaintedSavedVellum, write: VellumWriter): Promise<LookBackground> {
  const picture = await write(`${name} vellum`, painted.bytes);
  return { picture, vellum: painted.vellum, ...(painted.auto && { auto: true as const }) };
}

/**
 * `subject`'s look with the vellum `plan` asks for, made from its art as the look lays it out, at the size the token
 * needs, and stored by `write`; without it where it would not show, or cannot be made. A look never keeps a vellum still
 * to be made (`VELLUM_TO_MAKE`).
 */
export async function withSavedVellum(app: App, subject: VellumSubject, plan: CardVellumChoice | null, write?: VellumWriter): Promise<TokenLook | undefined> {
  const { look } = subject;
  if (!plan) return vellumWaits(look?.background) ? withoutLookBackground(look) : look;
  const defaults = ringDefaultsOf(app);
  const shown = resolveShownLook({ look, showRing: subject.showRing }, null, defaults.defaultRing, defaults.ringOf);
  try {
    const order = { seed: subject.name, artKey: subject.name, art: () => Promise.resolve(subject.art.still), shown, vellum: plan.vellum, moving: subject.art.moving };
    const background = await storeVellum(app, order, { auto: plan.auto, ...(write && { write }) });
    const rest = withoutLookBackground(look);
    return background ? { ...rest, background } : rest;
  } catch (error) {
    console.warn(`[Vellum] ${subject.name} is saved without its vellum:`, error);
    return withoutLookBackground(look);
  }
}
