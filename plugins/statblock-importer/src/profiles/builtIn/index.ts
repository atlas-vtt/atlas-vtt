import type { ReadingProfile } from '../profileTypes';
import { LAYOUT_A } from './layout-a';
import { LAYOUT_B } from './layout-b';
import { LAYOUT_C } from './layout-c';
import { LAYOUT_D } from './layout-d';
import { LAYOUT_E } from './layout-e';
import { LAYOUT_F } from './layout-f';
import { LAYOUT_G } from './layout-g';
import { LAYOUT_H } from './layout-h';
import { LAYOUT_I } from './layout-i';

/**
 * Profiles that come with the importer (plan §4.3 point 3, §4.4): the layouts of the books of the
 * corpus, so those books are read without teaching. Layout facts only, under neutral ids and
 * names; `tests/profiles/builtInProfiles.test.ts` and the corpus scan hold them to that.
 */
export const BUILT_IN_PROFILES: readonly ReadingProfile[] = [LAYOUT_A, LAYOUT_B, LAYOUT_C, LAYOUT_D, LAYOUT_E, LAYOUT_F, LAYOUT_G, LAYOUT_H, LAYOUT_I];
