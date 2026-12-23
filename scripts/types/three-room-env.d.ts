// Minimal RoomEnvironment declaration for src/app/dice3d/DiceGpu.ts; tsconfig.shared.json still checks real @types/three.
import type { Scene } from './three-slim';

export declare class RoomEnvironment extends Scene {
  constructor();
  dispose(): void;
}
