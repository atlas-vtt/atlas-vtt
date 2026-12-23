import { drawPortrait, PORTRAIT_PROPERTIES, type PortraitFit, type PortraitLook } from '../../../tokenLooks/portraitLayout';
import './token-portrait.scss';
import './token-portrait-look.scss';

interface TokenPortraitElementOptions {
  src: string;
  alt: string;
  /** What the token wears, as the map draws it. */
  look: PortraitLook;
  fit?: PortraitFit | undefined;
  cls?: string | undefined;
}

/** `TokenPortrait` for panels built with the DOM instead of React: the same elements and classes. */
export function createTokenPortrait(parent: HTMLElement, { src, alt, look, fit, cls }: TokenPortraitElementOptions): HTMLElement {
  const portrait = parent.createDiv({ cls: 'atlas-token-portrait' });
  portrait.createDiv({ cls: 'atlas-token-image-wrapper' })
    .createEl('img', { attr: { src, alt, draggable: 'false', decoding: 'async' } });
  dressTokenPortrait(portrait, look, src, fit);
  if (cls) portrait.addClass(cls);
  return portrait;
}

/** Puts `look` on a portrait `createTokenPortrait` built, in place of the one it wore: its ring, colour and parts. */
export function dressTokenPortrait(portrait: HTMLElement, look: PortraitLook, src: string, fit?: PortraitFit): void {
  const drawing = drawPortrait(look, src, fit);
  for (const name of [...portrait.classList]) if (name.startsWith('atlas-token-portrait--')) portrait.removeClass(name);
  portrait.toggleClass('atlas-token-portrait--unframed', !drawing.framed);
  for (const name of drawing.classes) portrait.addClass(name);
  for (const name of PORTRAIT_PROPERTIES) portrait.style.removeProperty(name);
  for (const [name, value] of Object.entries(drawing.style)) portrait.style.setProperty(name, value);
  let ring = portrait.querySelector<HTMLElement>(':scope > .atlas-token-ring');
  if (!drawing.framed) {
    ring?.remove();
    return;
  }
  ring ??= portrait.createDiv({ cls: 'atlas-token-ring' });
  if (drawing.ringColour === null) ring.style.removeProperty('--atlas-token-ring-color');
  else ring.style.setProperty('--atlas-token-ring-color', drawing.ringColour);
}
