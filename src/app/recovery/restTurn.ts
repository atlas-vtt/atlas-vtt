import type { App } from 'obsidian';
import { afterOpenStep } from '../stores/history/openStep';
import { openMapViews } from '../services/collectionScenes';

/**
 * Reads, rolls and writes a rest (`take`) once no gesture holds an undo step open on an open map, behind what else
 * waits for one: a hit point edit made before the rest is written before it, and the rest is a step of its own.
 */
export function inRestTurn<T>(app: App, take: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const maps = [...new Set(openMapViews(app).map((view) => view.getStore()))];
    const start = maps.reduceRight<() => void>((next, store) => () => afterOpenStep(store, next), () => { take().then(resolve, reject); });
    start();
  });
}
