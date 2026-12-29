import { t } from '../../i18n';
import { showNotice } from '../../ui/notice';
import { isWithin } from './recordLayout';

/** How long a file that could not be used waits for its second look: a sync tool holds or fills a file only for a moment. */
export const SECOND_LOOK_MS = 1000;

/** The record files that could not be read, or held no record: each is looked at once more before it counts as unreadable. */
export class SecondLooks {
  /** The timer of each path's look, one at a time. */
  private readonly pending = new Map<string, number>();
  private readonly told = new Set<string>();
  private isStopped = false;

  /** `warns` has the GM told of a file that stays unreadable, once until it is readable again. */
  constructor(private readonly warns: boolean) {}

  later(path: string, look: () => void): void {
    this.drop(path);
    if (this.isStopped) return;
    this.pending.set(path, window.setTimeout(() => {
      this.pending.delete(path);
      look();
    }, SECOND_LOOK_MS));
  }

  /** The wait of an edit whose file cannot be used: written after it, as nothing else could say it was lost. */
  wait(): Promise<void> {
    return new Promise((resolve) => { window.setTimeout(resolve, SECOND_LOOK_MS); });
  }

  /** Forgets the looks waiting at `path` or in it, and answers whether there were any: the file was read, deleted or moved. */
  drop(path: string): boolean {
    const dropped = [...this.pending].filter(([waiting]) => isWithin(waiting, path));
    for (const [waiting, timer] of dropped) {
      window.clearTimeout(timer);
      this.pending.delete(waiting);
    }
    return dropped.length > 0;
  }

  /** The file is gone, so another one at its place is told of anew. */
  forget(path: string): void {
    this.drop(path);
    for (const each of [...this.told]) if (isWithin(each, path)) this.told.delete(each);
  }

  readable(path: string): void {
    this.told.delete(path);
  }

  stayedUnreadable(path: string): void {
    if (this.isStopped || !this.warns || this.told.has(path)) return;
    this.told.add(path);
    showNotice(t('campaign.unreadableFile', { path }), 0);
  }

  stop(): void {
    this.isStopped = true;
    for (const timer of this.pending.values()) window.clearTimeout(timer);
    this.pending.clear();
  }
}
