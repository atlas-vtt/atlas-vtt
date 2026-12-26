import { CanvasTextMetrics, Graphics, type Container, type Text } from 'pixi.js';
import { t } from '../../../i18n';
import { canvasBadgeTheme, watchCanvasTheme } from '../../utils/canvasBadgeColors';
import { writtenPart } from './fitText';

/** The caret: its width in UI units, its height as a share of the line's. */
const CARET = { width: 0.75, share: 0.86, blinkMs: 500, zIndex: 3 } as const;
/** An empty name shows what to do here, more quietly than a name. */
const INK = { name: 0.95, placeholder: 0.4 } as const;
/** A press elsewhere takes the focus before it is heard: the name is saved a moment after. */
const BLUR_MS = 100;

export interface NameEditorHost {
  readonly doc: Document;
  /** What the name is written in, and the container it lies in. */
  readonly text: Text;
  readonly parent: Container;
  /** The room for the letters, in the pixels of their style. */
  room(): number;
  /** The text was written anew: draws the field around it in `accent`, and lays the name out as it fits. */
  laidOut(accent: number): void;
  /** Writing ended: with the new name, or null where it was left as it was. */
  done(name: string | null): void;
}

/**
 * Writes a token's name in place: an input off the screen takes the keys, the map draws the text and
 * its caret. Enter or a press elsewhere saves, Escape leaves the name as it was.
 */
export class NameEditor {
  private readonly caret = new Graphics({ zIndex: CARET.zIndex, visible: false });
  private input: HTMLInputElement | null = null;
  private stop: (() => void) | null = null;
  /** The first letter seen of a name longer than its field. */
  private from = 0;

  constructor(private readonly host: NameEditorHost) {
    host.parent.addChild(this.caret);
  }

  get writing(): boolean {
    return this.input !== null;
  }

  start(name: string): void {
    if (this.input) return;
    const { doc } = this.host;
    const input = doc.body.createEl('input', { cls: 'atlas-offscreen-input', type: 'text', value: name, attr: { tabindex: '-1' } });
    this.input = input;
    this.from = 0;
    input.focus();
    input.setSelectionRange(name.length, name.length);

    const place = (): void => this.write();
    /** The caret moves with the key's default action, which comes after its listeners. */
    const placeSoon = (): void => { window.setTimeout(place, 0); };
    const save = (): void => this.finish(input.value.trim() === name ? null : input.value.trim());
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        if (e.key === 'Enter') save();
        else this.finish(null);
      } else placeSoon();
    });
    input.addEventListener('blur', () => { window.setTimeout(() => { if (this.input === input) save(); }, BLUR_MS); });
    input.addEventListener('input', place);
    const stopTheme = watchCanvasTheme(doc.body, place);
    const blink = window.setInterval(() => { this.caret.alpha = 1 - this.caret.alpha; }, CARET.blinkMs);
    this.stop = () => {
      stopTheme();
      window.clearInterval(blink);
    };
    this.caret.visible = true;
    place();
  }

  /** Leaves the name as it was. */
  cancel(): void {
    if (this.input) this.finish(null);
  }

  /** Stops writing without a word: its token is gone. */
  destroy(): void {
    this.end();
  }

  private finish(name: string | null): void {
    this.end();
    this.host.done(name);
  }

  private end(): void {
    this.stop?.();
    this.stop = null;
    const { input } = this;
    // Before the element goes: taking it away blurs it
    this.input = null;
    input?.remove();
    if (!this.caret.destroyed) this.caret.visible = false;
  }

  /** Writes what the field has room for, and the caret in it. */
  private write(): void {
    const { input } = this;
    if (!input) return;
    const { accent } = canvasBadgeTheme();
    const { text } = this.host;
    const widthOf = (part: string): number => CanvasTextMetrics.measureText(part, text.style).width;
    const caret = input.selectionEnd ?? input.value.length;
    const { from, to } = writtenPart(input.value, caret, this.from, this.host.room(), widthOf);
    this.from = from;
    text.text = input.value.slice(from, to) || t('token.clickToName');
    this.host.laidOut(accent);
    // Laying it out gives it a resting name's ink
    text.alpha = input.value ? INK.name : INK.placeholder;
    const { width, height } = text.getLocalBounds();
    const [across, tall] = [width * text.scale.x, height * text.scale.y * CARET.share];
    const before = input.value ? widthOf(input.value.slice(from, caret)) * text.scale.x : 0;
    this.caret.clear().roundRect(text.x - across / 2 + before - CARET.width / 2, text.y - tall / 2, CARET.width, tall, CARET.width / 2).fill(accent);
    this.caret.alpha = 1;
  }
}
