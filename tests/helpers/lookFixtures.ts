import { IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { builtInRingPicture } from '../../src/app/tokenLooks/builtInRings';
import { installLookSource, type LookSubject } from '../../src/app/tokenLooks/lookSource';
import type { LookChange, PictureRef, ShownLook, ShownRing } from '../../src/app/tokenLooks/shownLook';

/** A picture `side` wide painted by `paint`, as a data address the look source hands drawers. */
export function picture(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  return canvas.toDataURL('image/png');
}

/** A square of `colour` with a round hole of `opening` (a share of its half width) in its middle: a ring with wings. */
export function wingedRingPicture(colour: string, opening: number, side = 256): string {
  return picture(side, side, (context) => {
    context.fillStyle = colour;
    context.fillRect(0, 0, side, side);
    context.globalCompositeOperation = 'destination-out';
    context.beginPath();
    context.arc(side / 2, side / 2, (side / 2) * opening, 0, Math.PI * 2);
    context.fill();
  });
}

export const solidPicture = (colour: string, width = 64, height = width): string => picture(width, height, (context) => {
  context.fillStyle = colour;
  context.fillRect(0, 0, width, height);
});

/** An own ring whose picture is the vault file `path`. */
export function ownRing(path: string, changes: Partial<ShownRing> = {}): ShownRing {
  return { id: `ring:${path}`, builtIn: false, picture: { kind: 'vault', path }, animation: null, opening: { x: 0, y: 0, radius: 0.5 }, aspect: 1, shape: null, span: 1, recolours: false, background: null, ...changes };
}

const IRON = shownBuiltInRing(IRON_RING_ID)!;

/** The look of a token without any choice: the iron ring, its own art. */
export const PLAIN_LOOK: ShownLook = Object.freeze({ ring: IRON, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, depth: false, effects: [] });

export interface TestLooks {
  /** Gives token `id` `look` from now on, and tells drawers it changed. */
  set(id: string, look: ShownLook | null): void;
  /** Where vault files load from: each path's data address; `null` keeps a file from ever loading. */
  readonly files: Map<string, string | null>;
  /** Puts the source before back. */
  restore(): void;
}

/**
 * A look source for tests, installed over whatever was: tokens named in `looks` show theirs, every other token the
 * plain look (iron, or `defaultRing`). Vault pictures load from `files`.
 */
export function installTestLooks(looks: Record<string, ShownLook> = {}, defaultRing: ShownRing | null = IRON): TestLooks {
  const byId = new Map(Object.entries(looks));
  const files = new Map<string, string | null>();
  const listeners = new Set<(change: LookChange<LookSubject>) => void>();
  const plain: ShownLook = { ...PLAIN_LOOK, ring: defaultRing };
  const restore = installLookSource({
    shownLook: (token) => byId.get(token.id ?? '') ?? (token.showRing === false ? { ...plain, ring: null } : plain),
    defaultRing: () => defaultRing,
    pictureUrl: (ref: PictureRef) => (ref.kind === 'built-in' ? builtInRingPicture(ref.ringId) : files.get(ref.path) ?? null),
    onChange: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  });
  return {
    files,
    set: (id, look) => {
      if (look) byId.set(id, look);
      else byId.delete(id);
      for (const listener of [...listeners]) listener({ all: false, touches: (token) => token.id === id });
    },
    restore,
  };
}
