import { t } from '../../../i18n';
import { showNotice } from '../../../ui/notice';
import type { Timers } from '../companionTimers.ts';
import { nextWait } from './waiting/retry.ts';

/** New edits and other players' saves must not keep shortening a failed file's pause. */
export class FileRetry {
  private wait = 0;
  private timer: number | null = null;

  constructor(private readonly path: string, private readonly timers: Timers) {}

  paused(): boolean {
    return this.timer !== null;
  }

  failed(run: () => void): void {
    if (this.paused()) return;
    if (!this.wait) showNotice(t('online.saveAgain', { file: this.path }));
    this.wait = nextWait(this.wait);
    this.timer = this.timers.setTimer(() => {
      this.timer = null;
      run();
    }, this.wait);
  }

  saved(): void {
    if (this.timer !== null) this.timers.clearTimer(this.timer);
    this.timer = null;
    this.wait = 0;
  }
}
