import { Ticker } from 'pixi.js';
import { deviceProfile } from '../../platform/deviceProfile';
import { TesseraBudget, type TesseraBudgetRank } from './tesseraBudget';

const perView = new WeakMap<object, TesseraBudget>();

/**
 * A map's share of the budget the maps drawn by `renderer` (one view's) share: its device's graphics memory for
 * tiles (`DeviceBudgets.tileTextureBudget`) and its upload time a frame, on the shared ticker the maps run on.
 */
export function viewTesseraBudget(renderer: object | null, rank: TesseraBudgetRank): { shared: TesseraBudget; rank: TesseraBudgetRank } {
  // Without a renderer (`MosaicCanvasDeps.renderer`) nothing is uploaded or shared: a budget of its own.
  let shared = renderer && perView.get(renderer);
  if (!shared) {
    shared = new TesseraBudget({ ticker: Ticker.shared, budgetBytes: deviceProfile().budgets.tileTextureBudget });
    if (renderer) perView.set(renderer, shared);
  }
  return { shared, rank };
}
