import type { App } from 'obsidian';
import type { Atlas } from '../atlas/atlas';
import { CoverPictures } from './flight/coverPictures';
import type { PanelHandle, PanelOptions } from './LayerPanel';
import type { Rect } from './panelGeometry';
import { PanelLayer } from './PanelLayer';

/**
 * The importer's panels over Atlas's views: one layer per view, in the host Atlas lays over it (`views.overlayHost`),
 * several panels in each, one per key. Atlas's asset manager closes before a panel shows.
 */
export class PanelLayers {
  private readonly layers = new Set<PanelLayer>();
  /**
   * The one open of each key that waits for Atlas's view. A newer open of the key takes its place, a close of the key
   * or the importer letting go takes it out; an open no longer here when Atlas answers does nothing.
   */
  private readonly waiting = new Map<string, object>();
  private readonly pictures = new CoverPictures();
  private released = false;

  /** `seen` runs as a panel opens or shows again and as the stash opens: what the panels name is read anew then. */
  constructor(private readonly app: App, private readonly atlas: () => Atlas | null, private readonly seen: () => void = () => undefined) {}

  /** Whether Atlas has views to show a panel over. */
  available(): boolean {
    return this.atlas()?.views != null;
  }

  /** The keys of the panels open, stashed ones included. */
  keys(): string[] {
    return [...this.layers].flatMap((layer) => layer.keys());
  }

  /**
   * Shows the page over the Atlas view Atlas brings to the front. A key already open there shows its panel again, out of
   * the stash too; a key open over another view moves to this one, its page mounted there before the panel it leaves
   * closes. `null` where Atlas has no view to show it over, or where, while Atlas brought its view forward, the key was
   * opened again or closed (by `close`, or its panel's own close), the importer let go, Atlas went or the view closed:
   * then nothing changes. Opened `from` a cover on Atlas's Books tab (window pixels), the book flies from there, its
   * cover decoded meanwhile, for `DECODE_WAIT_MS` at most.
   */
  async open(options: PanelOptions, from: Rect | null = null): Promise<PanelHandle | null> {
    const atlas = this.atlas();
    if (this.released || !atlas?.views) return null;
    const call = {};
    this.waiting.set(options.key, call);
    const cover = from && options.cover();
    const decoded = cover ? this.pictures.decodeWithin(cover, activeDocument) : null;
    const host = await atlas.views.overlayHost().catch((error: unknown) => {
      console.error('[Atlas Statblock Importer] Atlas could not show its view:', error);
      return null;
    });
    await decoded;
    if (this.waiting.get(options.key) !== call) return null;
    this.waiting.delete(options.key);
    // A view that closed meanwhile never says so: its host's `onGone` does nothing once it has gone.
    if (!host?.el.isConnected || !this.atlas()?.views) return null;
    const beforeShow = (): void => this.atlas()?.assetManager?.close();
    const kept = this.withKey(options.key);
    if (kept?.layer.host.el === host.el) {
      kept.layer.place(kept.panel.id, 'show', from);
      return kept.panel.handle;
    }
    let layer = [...this.layers].find((each) => each.host.el === host.el);
    if (!layer) {
      const made = new PanelLayer(this.app, host, { beforeShow, seen: this.seen, onGone: (gone) => { this.layers.delete(gone); }, pictures: this.pictures });
      this.layers.add(made);
      layer = made;
    }
    // A closed panel ends whatever of its key still waits for Atlas's view, the panel's own close button included.
    const handle = layer.open({ ...options, onClose: (end) => {
      if (end === 'closed') this.waiting.delete(options.key);
      options.onClose(end);
    } }, from);
    kept?.panel.handle.close();
    return handle;
  }

  /** Closes the panel of `key`, one still waiting for its view included. */
  close(key: string): void {
    this.waiting.delete(key);
    this.withKey(key)?.panel.handle.close();
  }

  /** Takes every panel away at once, their teardowns included, and opens none from now on: the importer is unloading. */
  release(): void {
    this.released = true;
    this.waiting.clear();
    for (const layer of [...this.layers]) layer.dismiss();
    this.layers.clear();
  }

  private withKey(key: string): { layer: PanelLayer; panel: NonNullable<ReturnType<PanelLayer['panelWithKey']>> } | null {
    for (const layer of this.layers) {
      const panel = layer.panelWithKey(key);
      if (panel) return { layer, panel };
    }
    return null;
  }
}
