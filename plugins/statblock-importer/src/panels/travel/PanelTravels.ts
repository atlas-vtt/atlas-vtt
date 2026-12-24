import { reducedMotionIn } from '../../ui/common/usePrefersReducedMotion';
import { isShowing, placeAfter, type PanelRecord, type PlaceEvent } from '../panelPlace';
import { PanelTravel } from './PanelTravel';

/**
 * The travels of a layer's panels between floating and the whole view (`PanelTravel`): one per panel at most. A switch
 * on the way turns it; closing fades it out with the panel; anything else ends it at once, for what follows to start
 * from the panel where it stands. Under reduced motion a panel switches in one frame.
 */
export class PanelTravels {
  private readonly travels = new Map<number, PanelTravel>();

  constructor(private readonly layer: HTMLElement) {}

  /** Before `record` changes by `event`, its frame being `frame`: what to run once it has changed, where it travels. */
  before(record: PanelRecord, frame: HTMLElement | null, event: PlaceEvent): (() => void) | null {
    const going = this.travels.get(record.id);
    const after = placeAfter(record, event);
    const switches = isShowing(record) && after !== null && isShowing(after) && record.flight === undefined;
    if (!switches) {
      going?.end(event === 'close' ? 'fade' : 'now');
      return null;
    }
    if (going) return () => going.turn();
    if (!frame || reducedMotionIn(frame) || typeof frame.animate !== 'function') return null;
    const travel = PanelTravel.take(frame, this.layer, () => {
      if (this.travels.get(record.id) === travel) this.travels.delete(record.id);
    });
    this.travels.set(record.id, travel);
    return () => travel.go();
  }

  /** Ends panel `id`'s travel at once: it did not change after all, or it has gone. */
  drop(id: number): void {
    this.travels.get(id)?.end('now');
  }

  dispose(): void {
    for (const travel of [...this.travels.values()]) travel.end('now');
  }
}
