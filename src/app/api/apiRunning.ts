/** Whether Atlas still runs: false from its unload on. */
export type Running = () => boolean;

/**
 * Thrown where a call of the API awaited past Atlas's unload, so nothing after that await acts: no file is written, no
 * provider told, no tab revealed. The API answers the call as it answers one made after the unload (`atlasApi.ts`).
 */
export class AtlasUnloaded extends Error {
  constructor() {
    super('Atlas VTT has unloaded.');
  }
}

/** What `step` settled with, where Atlas still runs then; throws `AtlasUnloaded` where it unloaded meanwhile. */
export async function stillRunning<T>(running: Running, step: Promise<T>): Promise<T> {
  const value = await step;
  if (!running()) throw new AtlasUnloaded();
  return value;
}

/** `task`, settled quietly where it stopped because Atlas unloaded. */
export async function untilUnloaded(task: Promise<void>): Promise<void> {
  try {
    await task;
  } catch (error) {
    if (!(error instanceof AtlasUnloaded)) throw error;
  }
}
