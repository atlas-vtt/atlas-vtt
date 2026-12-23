import type { Frame, Rect } from './panelGeometry';
import type { PanelRecord } from './panelPlace';

type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/**
 * Where the panels' host stands in the window and how large it is: read from the layout once and kept until the host
 * resizes, where the window can tell it (a `ResizeObserver`), which it then tells (`resized`). A flight asks for its
 * panel's box in several frames of its way, and a read after the page changed forces the window's style and layout
 * mid-motion.
 */
export class LayerGeometry {
  private box: Box | null = null;
  private readonly watch: ResizeObserver | null;

  constructor(private readonly host: HTMLElement, resized: () => void) {
    const Watch = host.ownerDocument.defaultView?.ResizeObserver;
    this.watch = Watch ? new Watch(() => {
      this.box = null;
      resized();
    }) : null;
    this.watch?.observe(host);
  }

  dispose(): void {
    this.watch?.disconnect();
  }

  frame(): Frame {
    const { width, height } = this.read();
    return { width, height };
  }

  /** Where the frame of `record` stands in the window as laid out: its box in the layer, or the whole layer. */
  frameBox(record: PanelRecord): Rect {
    const { left, top, width, height } = this.read();
    if (record.mode === 'full') return { x: left, y: top, width, height };
    return { x: left + record.rect.x, y: top + record.rect.y, width: record.rect.width, height: record.rect.height };
  }

  private read(): Box {
    if (this.box) return this.box;
    const at = this.host.getBoundingClientRect();
    const box = { left: at.left, top: at.top, width: this.host.clientWidth, height: this.host.clientHeight };
    if (this.watch) this.box = box;
    return box;
  }
}
