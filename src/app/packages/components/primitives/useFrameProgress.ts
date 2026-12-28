import { useEffect, useState } from 'react';
import { FrameProgress, useProgressOf } from './frameProgress';
import type { ProgressCount } from './useLingeringTask';

export interface FrameProgressApi {
  progress: ProgressCount | null;
  /** Records a step; safe to call thousands of times a second. */
  report: (done: number, total: number) => void;
  clear: () => void;
}

/** A `FrameProgress` that lives as long as the component, for the component that shows its steps to read. */
export function useProgressSource(): FrameProgress {
  const [source] = useState(() => new FrameProgress());
  useEffect(() => source.cancelFrame, [source]);
  return source;
}

/** Progress that may be reported far more often than the screen refreshes, rendered at most once a frame. */
export function useFrameProgress(): FrameProgressApi {
  const source = useProgressSource();
  return { progress: useProgressOf(source), report: source.report, clear: source.clear };
}
