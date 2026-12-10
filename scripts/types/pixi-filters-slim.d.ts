// Minimal declaration for the single OutlineFilter import in src/app/pixi/utils/tokenHighlight.ts
// (avoids loading 78 pixi-filters declaration files into the plugin program).
import type { Filter } from 'pixi.js';

export interface OutlineFilterOptions {
  thickness?: number;
  color?: number;
  quality?: number;
  alpha?: number;
  knockout?: boolean;
}

export declare class OutlineFilter extends Filter {
  constructor(options?: OutlineFilterOptions);
  thickness: number;
  color: number;
  alpha: number;
  knockout: boolean;
}
