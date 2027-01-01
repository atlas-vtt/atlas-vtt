export const WAITING_AGAIN_MS = 2_000;
const WAITING_AGAIN_MAX_MS = 60_000;

export const nextWait = (ms: number): number => (ms === 0 ? WAITING_AGAIN_MS : Math.min(ms * 2, WAITING_AGAIN_MAX_MS));
