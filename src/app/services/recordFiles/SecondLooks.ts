import { t } from '../../i18n';
import { showNotice } from '../../ui/notice';

/** How long a file that could not be used waits for its second look: a sync tool holds or fills a file only for a moment. */
export const SECOND_LOOK_MS = 1000;

/** The record files that could not be read, or held no record: each is looked at once more before it counts as unreadable. */
export class SecondLooks {
  private readonly timers = new Set<number>();
  private readonly told = new Set<string>();

  /** `warns` has the GM told of a file that stays unreadable, once until it is readable again. */
  constructor(private readonly warns: boolean) {}

  later(look: () => void): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      look();
    }, SECOND_LOOK_MS);
    this.timers.add(timer);
  }

  readable(path: string): void {
    this.told.delete(path);
  }

  stayedUnreadable(path: string): void {
    if (!this.warns || this.told.has(path)) return;
    this.told.add(path);
    showNotice(t('campaign.unreadableFile', { path }), 0);
  }

  stop(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
  }
}
