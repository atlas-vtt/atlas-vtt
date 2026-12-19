/** Set by the plugin's Vite config (`vite.config.mts`); absent where the code is not built by it, as in the tests. */
declare const __ASI_EXTRACTS__: boolean | undefined;

/**
 * Whether this build extracts statblocks. Without it the plugin reads books and makes tokens of their pictures, and
 * nothing of extraction is reachable. The build sets it (`ASI_EXTRACTS=off` builds without); code that is not built,
 * as the tests run it, extracts. Read by `main.ts` alone, which makes the importer's sessions with it: a build without
 * it leaves out the statblock readers and their recogniser, and every other part asks the sessions (`extractsIn`).
 */
export const BUILD_EXTRACTS: boolean = typeof __ASI_EXTRACTS__ === 'boolean' ? __ASI_EXTRACTS__ : true;

/**
 * Whether the importer whose sessions these are, or the book whose session this is, extracts statblocks: sessions
 * extract unless made not to (`BookSessions`), and so do parts that do not say, as a test's stand-ins.
 */
export function extractsIn(sessions: { readonly extracts?: boolean } | undefined): boolean {
  return BUILD_EXTRACTS && sessions?.extracts !== false;
}
