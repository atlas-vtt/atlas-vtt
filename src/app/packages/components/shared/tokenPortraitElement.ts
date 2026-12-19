import { useMemo, useSyncExternalStore } from 'react';
import { tokenLooks } from '../../../api/extensionPoints';
import { tokenLookOf } from '../../../pixi/token-renderer/TokenOverlays';
import { cssUrl, portraitLayerWidth, type PortraitLayer, type PortraitLook } from './TokenPortrait';
import './token-portrait.scss';

interface TokenPortraitElementOptions {
  src: string;
  alt: string;
  showRing: boolean;
  /** Tints the ring like the canvas does; untinted (white) when omitted. */
  ringColor?: string | undefined;
  cls?: string | undefined;
  /** What other plugins draw on the token (`portraitLookOf`); without it the portrait is Atlas' own. */
  look?: PortraitLook | undefined;
}

/** What a portrait knows of the token it shows: its art, and its id where it stands for one token on the map. */
export interface PortraitToken {
  readonly id?: string | undefined;
  readonly imagePath: string;
  readonly ringColor?: string | undefined;
  readonly showRing?: boolean | undefined;
}

/** What other plugins draw on `token` (`AtlasApi.tokens.addLook`), for its portrait; undefined where none draws anything. */
export function portraitLookOf(token: PortraitToken): PortraitLook | undefined {
  const { id, imagePath, ringColor, showRing } = token;
  const look = tokenLookOf({ ...(id === undefined ? {} : { id }), imagePath, ...(ringColor === undefined ? {} : { ringColor }), ...(showRing === undefined ? {} : { showRing }) });
  return look.over.length > 0 || look.under.length > 0 || look.hideRing || look.artShare !== null ? look : undefined;
}

/** `portraitLookOf` for a component, asked again when a plugin's answers change; `null` is a portrait of no token. */
export function usePortraitLook(token: PortraitToken | null): PortraitLook | undefined {
  const version = useSyncExternalStore(tokenLooks.subscribe, tokenLooks.version);
  const id = token?.id;
  const imagePath = token?.imagePath;
  const ringColor = token?.ringColor;
  const showRing = token?.showRing;
  return useMemo(() => {
    // Asked again when the plugins' answers changed.
    void version;
    return imagePath ? portraitLookOf({ id, imagePath, ringColor, showRing }) : undefined;
  }, [version, id, imagePath, ringColor, showRing]);
}

function addLayers(portrait: HTMLElement, layers: readonly PortraitLayer[], look: PortraitLook, framed: boolean, ringColor: string | undefined, place: 'over' | 'under'): void {
  if (layers.length === 0) return;
  const holder = portrait.createDiv({ cls: `atlas-token-look atlas-token-look--${place}`, attr: { 'aria-hidden': 'true' } });
  for (const layer of layers) {
    const width = `${portraitLayerWidth(layer, look, framed)}%`;
    if (!layer.tint) {
      holder.createEl('img', { cls: 'atlas-token-look__layer', attr: { src: layer.image, alt: '', draggable: 'false' } }).style.width = width;
      continue;
    }
    const tinted = holder.createSpan({ cls: 'atlas-token-look__layer atlas-token-look__layer--tinted' });
    tinted.style.width = width;
    tinted.style.setProperty('mask-image', cssUrl(layer.image));
    tinted.style.setProperty('-webkit-mask-image', cssUrl(layer.image));
    if (ringColor) tinted.style.setProperty('--atlas-token-ring-color', ringColor);
    tinted.createEl('img', { attr: { src: layer.image, alt: '', draggable: 'false' } });
  }
}

/** `TokenPortrait` for panels built with the DOM instead of React: the same elements and classes. */
export function createTokenPortrait(parent: HTMLElement, { src, alt, showRing, ringColor, cls, look }: TokenPortraitElementOptions): HTMLElement {
  const portrait = parent.createDiv({ cls: 'atlas-token-portrait' });
  if (!showRing) portrait.addClass('atlas-token-portrait--unframed');
  if (cls) portrait.addClass(cls);
  if (look) addLayers(portrait, look.under, look, showRing, ringColor, 'under');
  const art = portrait.createDiv({ cls: 'atlas-token-image-wrapper' });
  if (showRing && look && look.artShare !== null) art.style.inset = `${(1 - look.artShare) * 50}%`;
  art.createEl('img', { attr: { src, alt, draggable: 'false', decoding: 'async' } });
  // A plugin's own ring stands in for Atlas'. Nothing built here is drawn again for a device, so Atlas' is left out.
  if (showRing && !look?.hideRing) {
    const ring = portrait.createDiv({ cls: 'atlas-token-ring' });
    if (ringColor) ring.style.setProperty('--atlas-token-ring-color', ringColor);
  }
  if (look) addLayers(portrait, look.over, look, showRing, ringColor, 'over');
  return portrait;
}
