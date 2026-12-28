import { measureRing, type MeasureRequest } from './measureRing';

/** Entry of the worker that measures an imported ring's picture (`ringMeasurer.ts`). Bundled inline into main.js by Vite. */
self.addEventListener('message', (event: MessageEvent<MeasureRequest>) => {
  const { id, ...request } = event.data;
  measureRing(request).then(
    (result) => self.postMessage({ id, result }),
    (error: unknown) => self.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
  );
});
