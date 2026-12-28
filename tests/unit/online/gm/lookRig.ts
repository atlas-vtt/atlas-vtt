import { TokenLookResolver } from '../../../../src/app/services/tokenLooks/TokenLookResolver';
import type { TokenAsset } from '../../../../src/app/services/AssetService';
import { shownBuiltInRing } from '../../../../src/app/tokenLooks/builtInRings';
import { installLookSource } from '../../../../src/app/tokenLooks/lookSource';
import type { ShownRing } from '../../../../src/app/tokenLooks/shownLook';

/** The ring library's folder, as `RingLibrary` names its pictures. */
export const RINGS = 'atlas-vtt/rings';

/** An own ring as the ring library shows it: its picture (and its moving one) beside its file, wings reaching past the square. */
export function ownRing(id: string, picture: string, fields: Partial<ShownRing> = {}): ShownRing {
  return {
    id, builtIn: false, picture: { kind: 'vault', path: `${RINGS}/${picture}` }, animation: null,
    opening: { x: 0, y: 0.1, radius: 0.45 }, aspect: 1.3, shape: null, span: 2.4, recolours: true, background: null, ...fields,
  };
}

/** The GM's looks over a ring library and library tokens a test changes, installed where every share asks (`lookSource`). */
export interface LookRig {
  readonly rings: Map<string, ShownRing>;
  readonly library: TokenAsset[];
  /** The ring library changed these rings (added, changed or deleted). */
  ringsChanged(...ids: string[]): void;
  libraryChanged(): void;
  /** Puts the source before back. */
  uninstall(): void;
}

export function lookRig(defaultRing: string | null = 'atlas:iron'): LookRig {
  const rings = new Map<string, ShownRing>();
  const library: TokenAsset[] = [];
  const told = { rings: (_: ReadonlySet<string>): void => undefined, library: (): void => undefined };
  const resolver = new TokenLookResolver({
    libraryTokens: () => library,
    onLibraryChange: (listener) => { told.library = listener; return () => undefined; },
    ring: (id) => rings.get(id) ?? shownBuiltInRing(id),
    onRingsChange: (listener) => { told.rings = listener; return () => undefined; },
    defaultRing: () => defaultRing,
    onDefaultRingChange: () => () => undefined,
    vaultUrl: (path) => `app://vault/${path}`,
  });
  const uninstall = installLookSource(resolver);
  return {
    rings, library,
    ringsChanged: (...ids) => told.rings(new Set(ids)),
    libraryChanged: () => told.library(),
    uninstall: () => { uninstall(); resolver.destroy(); },
  };
}
