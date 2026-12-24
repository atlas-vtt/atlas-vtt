import motion from './overlay-scrollbar-motion.scss?inline';
import { containsItsPositioned, scrollAxes } from './scrollAreas';
import { thumbGeometry } from './thumbGeometry';

type Axis = 'y' | 'x';

/** How long the thumbs stay after the last scroll, or after the pointer left them and the edge they lie at, before they fade. */
export const HIDE_AFTER_MS = 1000;
/** Thickness of a thumb's grab band (`$band` in `_overlay-scrollbars.scss`): a corner both thumbs would share is left free. */
export const BAND_PX = 12;
const WHEEL_LINE_PX = 16;
/**
 * The area's anchor name, which its frame is placed by: one of its own, since Chromium 130 (Electron 33) has no
 * `anchor-scope` and there a name several areas share is the last one's for every frame.
 */
const ANCHOR_PROP = '--atlas-scrollbar-anchor';
let anchorsMade = 0;
/** Marks the slot of a shadow root Atlas made, so a reloaded Atlas finds its own roots again. */
const SLOT_MARK = 'data-atlas-scrollbar-slot';
/** Presses on the thumbs stay with them: the area under them (a grid's marquee, a list's click) never sees them. */
const KEPT_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'] as const;
/**
 * The motion stylesheet, one per document: a constructed sheet can only be adopted in the document whose window made
 * it, and the player view's pop-out is a document of its own. Adopted, not a `<style>` element, which Obsidian's
 * review refuses.
 */
const motionSheets = new WeakMap<Document, CSSStyleSheet>();

function motionSheet(doc: Document): CSSStyleSheet | null {
  const known = motionSheets.get(doc);
  if (known) return known;
  const win = doc.defaultView;
  if (!win) return null;
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(motion);
  motionSheets.set(doc, sheet);
  return sheet;
}

export interface OverlayScrollbarHost {
  shown(bar: OverlayScrollbar): void;
  hidden(bar: OverlayScrollbar): void;
}

/**
 * The scrollbar of one scroll area, drawn over its content in the area's shadow root (the area's children are
 * slotted as they are, so no selector or layout of theirs changes) and styled by `styles/_overlay-scrollbars.scss`
 * through `::part()`. The thumbs move with a scroll-driven animation (`overlay-scrollbar-motion.scss`, in the shadow
 * root), so scrolling runs no script; this only sizes them, shows them for a moment and lets them be dragged.
 */
export class OverlayScrollbar {
  private readonly motion: CSSStyleSheet | null;
  private readonly frame: HTMLElement;
  private readonly thumbs: Record<Axis, HTMLElement>;
  private readonly travel: Record<Axis, number> = { y: 0, x: 0 };
  private contained = false;
  private shown = false;
  private hovered = false;
  private held = false;
  private dragging: Axis | null = null;
  private hideTimer: number | undefined;
  private lastProps = '';
  private lastParts = '';

  /** Whether `root` is a shadow root this module made. */
  static owns(root: ShadowRoot): boolean {
    return root.querySelector(`slot[${SLOT_MARK}]`) !== null;
  }

  /** Gives `root`, a new shadow root of a scroll area, the slot its children render through. */
  static prepare(root: ShadowRoot): void {
    root.createEl('slot', { attr: { [SLOT_MARK]: '' } });
  }

  constructor(readonly area: HTMLElement, private readonly root: ShadowRoot, private readonly host: OverlayScrollbarHost) {
    this.motion = motionSheet(root.ownerDocument);
    if (this.motion) root.adoptedStyleSheets = [...root.adoptedStyleSheets, this.motion];
    this.frame = root.createDiv({ attr: { part: 'frame', 'aria-hidden': 'true' } });
    this.thumbs = {
      y: this.frame.createDiv({ attr: { part: 'thumb thumb-y', hidden: '' } }),
      x: this.frame.createDiv({ attr: { part: 'thumb thumb-x', hidden: '' } }),
    };
    for (const type of KEPT_EVENTS) this.frame.addEventListener(type, (event) => event.stopPropagation());
    this.frame.addEventListener('wheel', (event) => this.forwardWheel(event), { passive: false });
    for (const axis of ['y', 'x'] as const) {
      const thumb = this.thumbs[axis];
      thumb.addEventListener('pointerdown', (event) => this.startDrag(axis, event));
      thumb.addEventListener('pointerenter', () => { this.hovered = true; this.arm(); });
      thumb.addEventListener('pointerleave', () => { this.hovered = false; this.arm(); });
    }
    area.setCssProps({ [ANCHOR_PROP]: `--atlas-scrollbar-${++anchorsMade}` });
    area.setAttribute('data-atlas-scrollbar', '');
  }

  /** Sizes the thumbs to the area as it is laid out now; false when nothing in it scrolls. */
  measure(): boolean {
    const area = this.area;
    const style = area.win.getComputedStyle(area);
    const axes = scrollAxes(style);
    const rangeY = axes.y ? area.scrollHeight - area.clientHeight : 0;
    const rangeX = axes.x ? area.scrollWidth - area.clientWidth : 0;
    const both = rangeY >= 1 && rangeX >= 1;
    const y = rangeY >= 1 ? thumbGeometry(area.scrollHeight, area.clientHeight, area.clientHeight - (both ? BAND_PX : 0)) : null;
    const x = rangeX >= 1 ? thumbGeometry(area.scrollWidth, area.clientWidth, area.clientWidth - (both ? BAND_PX : 0)) : null;
    this.travel.y = y?.travel ?? 0;
    this.travel.x = x?.travel ?? 0;
    this.thumbs.y.toggleAttribute('hidden', !y);
    this.thumbs.x.toggleAttribute('hidden', !x);
    this.contained = containsItsPositioned(style);
    const props: Record<string, string> = {
      '--atlas-scrollbar-range-y': `${Math.max(0, rangeY)}px`,
      '--atlas-scrollbar-range-x': `${Math.max(0, rangeX)}px`,
      '--atlas-scrollbar-thumb-y': `${y?.size ?? 0}px`,
      '--atlas-scrollbar-thumb-x': `${x?.size ?? 0}px`,
      '--atlas-scrollbar-travel-y': `${this.travel.y}px`,
      '--atlas-scrollbar-travel-x': `${this.travel.x}px`,
      // The frame covers the padding box; anchored from outside it starts at the border box.
      '--atlas-scrollbar-border-top': `${area.clientTop}px`,
      '--atlas-scrollbar-border-left': `${area.clientLeft}px`,
      '--atlas-scrollbar-border-right': `${Math.max(0, area.offsetWidth - area.clientWidth - area.clientLeft)}px`,
      '--atlas-scrollbar-border-bottom': `${Math.max(0, area.offsetHeight - area.clientHeight - area.clientTop)}px`,
    };
    const key = Object.values(props).join();
    if (key !== this.lastProps) {
      this.lastProps = key;
      this.frame.setCssProps(props);
    }
    this.writeParts();
    return y !== null || x !== null;
  }

  /** Whether the thumbs show: a scroll then only keeps them, without measuring the area again. */
  get isShown(): boolean {
    return this.shown;
  }

  /** Shows the thumbs and fades them `HIDE_AFTER_MS` later, unless the pointer is on one, at their edge or drags one. */
  reveal(): void {
    if (!this.shown) {
      this.shown = true;
      this.writeParts();
      this.host.shown(this);
    }
    this.arm();
  }

  /** Keeps the thumbs while the pointer is at the edge they lie at; let go, they fade as after a scroll. */
  hold(held: boolean): void {
    this.held = held;
    this.arm();
  }

  hide(): void {
    this.area.win.clearTimeout(this.hideTimer);
    if (!this.shown) return;
    this.shown = false;
    this.writeParts();
    this.host.hidden(this);
  }

  destroy(): void {
    this.area.win.clearTimeout(this.hideTimer);
    this.root.adoptedStyleSheets = this.root.adoptedStyleSheets.filter((sheet) => sheet !== this.motion);
    this.frame.remove();
    this.area.removeAttribute('data-atlas-scrollbar');
    this.area.setCssProps({ [ANCHOR_PROP]: '' });
  }

  private arm(): void {
    const win = this.area.win;
    win.clearTimeout(this.hideTimer);
    if (!this.shown || this.hovered || this.held || this.dragging) return;
    this.hideTimer = win.setTimeout(() => this.hide(), HIDE_AFTER_MS);
  }

  private writeParts(): void {
    const frame = `frame${this.contained ? ' contained' : ''}${this.shown ? ' shown' : ''}`;
    const key = `${frame}/${this.dragging ?? ''}`;
    if (key === this.lastParts) return;
    this.lastParts = key;
    this.frame.setAttribute('part', frame);
    for (const axis of ['y', 'x'] as const) {
      this.thumbs[axis].setAttribute('part', `thumb thumb-${axis}${this.dragging === axis ? ' dragging' : ''}`);
    }
  }

  private startDrag(axis: Axis, event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const area = this.area;
    const thumb = this.thumbs[axis];
    const from = axis === 'y' ? event.clientY : event.clientX;
    const start = axis === 'y' ? area.scrollTop : area.scrollLeft;
    const range = axis === 'y' ? area.scrollHeight - area.clientHeight : area.scrollWidth - area.clientWidth;
    const ratio = this.travel[axis] > 0 ? range / this.travel[axis] : 0;
    thumb.setPointerCapture(event.pointerId);
    this.dragging = axis;
    this.writeParts();
    this.arm();
    const move = (moved: PointerEvent): void => {
      const offset = start + ((axis === 'y' ? moved.clientY : moved.clientX) - from) * ratio;
      area.scrollTo(axis === 'y' ? { top: offset, behavior: 'instant' } : { left: offset, behavior: 'instant' });
    };
    const end = (): void => {
      thumb.removeEventListener('pointermove', move);
      thumb.removeEventListener('pointerup', end);
      thumb.removeEventListener('pointercancel', end);
      thumb.removeEventListener('lostpointercapture', end);
      this.dragging = null;
      this.writeParts();
      this.arm();
    };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', end);
    thumb.addEventListener('pointercancel', end);
    thumb.addEventListener('lostpointercapture', end);
  }

  /** The frame lies outside the area's scrolling box, so a wheel over a thumb would scroll what lies around it. */
  private forwardWheel(event: WheelEvent): void {
    event.preventDefault();
    const area = this.area;
    const unit = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? area.clientHeight : 1;
    area.scrollBy({ left: event.deltaX * unit, top: event.deltaY * unit, behavior: 'instant' });
  }
}
