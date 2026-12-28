import { useSyncExternalStore } from 'react';
import type { ProgressCount } from './useLingeringTask';

/** Progress that may be reported far more often than the screen refreshes; its readers hear of it at most once a frame. */
export class FrameProgress {
  private shown: ProgressCount | null = null;
  private latest: ProgressCount | null = null;
  private frame: number | null = null;
  private readonly readers = new Set<() => void>();

  /** Records a step; safe to call thousands of times a second. */
  readonly report = (done: number, total: number): void => {
    this.latest = { done, total };
    this.frame ??= window.requestAnimationFrame(() => {
      this.frame = null;
      this.show(this.latest);
    });
  };

  readonly clear = (): void => {
    this.cancelFrame();
    this.latest = null;
    this.show(null);
  };

  readonly cancelFrame = (): void => {
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
  };

  readonly subscribe = (reader: () => void): (() => void) => {
    this.readers.add(reader);
    return () => { this.readers.delete(reader); };
  };

  readonly current = (): ProgressCount | null => this.shown;

  private show(progress: ProgressCount | null): void {
    if (progress === this.shown) return;
    this.shown = progress;
    for (const reader of this.readers) reader();
  }
}

/** The progress of `source`: only the component that calls this renders at its steps. */
export function useProgressOf(source: FrameProgress): ProgressCount | null {
  return useSyncExternalStore(source.subscribe, source.current);
}
