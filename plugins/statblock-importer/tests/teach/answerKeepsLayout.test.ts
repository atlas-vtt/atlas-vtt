import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { createTextReader } from '../../src/scanJob/text/textReader';
import { NO_TEACHING, withAnswer, withBox, type BookTeaching } from '../../src/teach/bookTeaching';
import type { DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { FIVE_E_PROFILE, fiveEBook, textPages } from '../scanJob/textBooks';

/**
 * What an answer about one statblock does to the others in a book a layout that comes with the importer knows: the
 * book reads after it as it read before any answer, the values the layout's own rules read included, and taking the
 * answer back reads it as before. The book is invented: ten statblocks on two pages, the first three armed, their Gear
 * on one page only, too seldom to be learned as a label.
 */

const FIVE_E = 'builtin:5e-2024-monster';
const SHIPPED: ReadingProfile = { ...FIVE_E_PROFILE, id: 'builtin:fenwick-layout' };

interface Book {
  readonly fresh: readonly ReadStatblock[];
  readonly drawn: readonly DrawnStatblock[];
  readonly teach: (teaching: BookTeaching) => Promise<Awaited<ReturnType<ReturnType<typeof createTextReader>['teach']>>>;
}

/** The layout as one that reads its statblocks as none, as a layout passes over a kind it knows is no statblock. */
const PASSING: ReadingProfile = { ...SHIPPED, variants: SHIPPED.variants.map((variant) => ({ ...variant, skipped: true })) };

async function excerpt(profile: ReadingProfile = SHIPPED): Promise<Book> {
  const { bytes, drawn } = await fiveEBook(3, 10);
  expect([new Set(drawn.map((statblock) => statblock.page)).size, new Set(drawn.slice(0, 3).map((statblock) => statblock.page)).size]).toEqual([2, 1]);
  const reader = createTextReader({ templates: () => Promise.resolve(templatesFrom([])), profiles: () => Promise.resolve([profile]) });
  const { pages } = await textPages(bytes);
  const signal = new AbortController().signal;
  const fresh = await reader.read(pages, signal, { onPage: () => undefined }, [FIVE_E]);
  if (!fresh) throw new Error('Nothing was read.');
  return { fresh: fresh.statblocks, drawn, teach: (teaching) => reader.teach(pages, teaching, signal, [FIVE_E]) };
}

/** Each statblock's values by its name, in the order of the names. */
const byName = (statblocks: readonly ReadStatblock[]): [string, ReadStatblock['fields']][] => statblocks.map((statblock): [string, ReadStatblock['fields']] => [String(statblock.fields.name), statblock.fields]).sort((a, b) => a[0].localeCompare(b[0]));

describe('an answer about one statblock of a book a shipped layout knows', () => {
  it('leaves every other statblock\'s values as the fresh reading read them: the armed ones keep their Skills and Gear', async () => {
    const { fresh, teach } = await excerpt();
    expect(fresh.slice(0, 3).map((statblock) => [statblock.fields.skillsaves, statblock.fields.gear])).toEqual([
      [{ Stealth: 3 }, 'Reed Spear, Net (1)'],
      [{ Stealth: 4 }, 'Reed Spear, Net (2)'],
      [{ Stealth: 5 }, 'Reed Spear, Net (3)'],
    ]);
    const asked = (await teach(NO_TEACHING)).learning.next;
    if (!asked) throw new Error('Nothing was asked.');
    const yes = await teach(withAnswer(NO_TEACHING, { candidate: asked, verdict: 'yes' }).teaching);
    expect(byName(yes.read.statblocks)).toEqual(byName(fresh));
  });

  it('reads the book as before it once the answer is taken back', async () => {
    const { fresh, teach } = await excerpt();
    const asked = (await teach(NO_TEACHING)).learning.next;
    if (!asked) throw new Error('Nothing was asked.');
    await teach(withAnswer(NO_TEACHING, { candidate: asked, verdict: 'yes' }).teaching);
    const back = await teach(NO_TEACHING);
    expect(byName(back.read.statblocks)).toEqual(byName(fresh));
  });

  it('asks nothing about a kind the layout passes over, and reads it with what a box around one of its statblocks taught', async () => {
    const { fresh, drawn, teach } = await excerpt(PASSING);
    expect(fresh).toEqual([]);
    expect((await teach(NO_TEACHING)).learning.next).toBeNull();
    const [first] = drawn;
    if (!first) throw new Error('Nothing was drawn.');
    const boxed = await teach(withBox(NO_TEACHING, { page: first.page, rect: first.box }).teaching);
    expect(boxed.read.statblocks.slice(0, 2).map((statblock) => [statblock.fields.name, statblock.fields.size, statblock.fields.type, statblock.fields.alignment, statblock.fields.hp])).toEqual([
      ['Mire Lantern', 'Tiny', 'Fey', 'Neutral', 7],
      ['Thornback Lantern', 'Tiny', 'Fey', 'Neutral Good', 11],
    ]);
  });
});
