import { describe, expect, it } from 'vitest';
import { endsItsComments, gmCommentsIn, withoutGmComments } from '../../src/app/utils/gmComments';
import { COMMENT_NOTES, SECRET, UNCLEAR_TEXTS, WRITTEN_ANEW } from '../helpers/commentNotes';
import { randomFrom, tornText } from '../helpers/tornComments';

describe('a text without the GM\'s comments', () => {
  it.each([
    ['nothing of the kind', '30 ft., 50% cover, a < b --> c', '30 ft., 50% cover, a < b --> c'],
    ['a comment at the end', '15 %%SECRET%%', '15'],
    ['two in a line, words and dice between', '%%SECRET%% *Hits* for 2d6+3 (1/day), %% SECRET %% then 5% more', '*Hits* for 2d6+3 (1/day),  then 5% more'],
    ['one on each of several lines', 'By the sea. %%SECRET%%\r\n\r\nA friend: %%SECRET%%\r\nof @prof', 'By the sea.\n\nA friend:\nof @prof'],
    ['nothing but a comment', '%%SECRET%%', ''],
  ])('keeps what stands around it in a plain text: %s', (_what, text, shown) => {
    expect(withoutGmComments(text)).toBe(shown);
  });

  it('is the very text where it holds none', () => {
    const text = 'Two\r\n lines, `code` and [[links]]  ';
    expect(withoutGmComments(text)).toBe(text);
  });

  it.each(UNCLEAR_TEXTS)('ends at the first mark where the text is anything else: %s', (text) => {
    const shown = withoutGmComments(text);
    expect(shown).toMatch(/^(?:[-|] )?Shown/);
    expect(shown).not.toMatch(/SECRET|%%|<!--|more/);
  });

  describe.each(Object.entries(WRITTEN_ANEW))('%s', (_, anew) => {
    it.each(COMMENT_NOTES.map((each) => [each.name, each] as const))('holds nothing of the GM\'s: %s', (_name, { text, shown }) => {
      const seen = withoutGmComments(anew(text));
      expect(seen).not.toMatch(new RegExp(`${SECRET}|%%|<!--`));
      for (const words of shown) expect(seen).toContain(words);
    });
  });

  it('tells where its comments stand, or from where on that is unclear', () => {
    expect(gmCommentsIn('a.\n%%b%% c %% d %%')).toEqual({ comments: [[3, 8], [11, 18]], unclearFrom: Infinity });
    expect(gmCommentsIn('a. %%b%%\n[c')).toEqual({ comments: [], unclearFrom: 3 });
    expect([endsItsComments('a. %%b%%\r\nc'), endsItsComments('a. %%b\r\nc%%')]).toEqual([true, false]);
  });

  it('gives out nothing of 20,000 texts of whole and torn marks', () => {
    const random = randomFrom(1);
    const texts = Array.from({ length: 20_000 }, () => tornText(random));
    expect(texts.filter((text) => withoutGmComments(text).includes('SECRET'))).toEqual([]);
    // Many of them do hold something that is shown
    expect(texts.filter((text) => text.includes('SECRET') && withoutGmComments(text) !== '').length).toBeGreaterThan(5_000);
  });
});
