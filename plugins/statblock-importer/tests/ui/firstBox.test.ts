// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PRINTED, around, taught } from './taughtBook';
import { boxed, taughtScreen, type TaughtScreen } from './taughtScreen';

/** The user draws every statblock themselves: a book opens with none, and only what they drew is listed. */

const rows = (screen: TaughtScreen): (string | null)[] => [...screen.host.querySelectorAll('.asi-import-row__name')].map((row) => row.textContent);

describe('a book opened for its statblocks', () => {
  it('has the box tool in hand and says what to do, and one drag gives the statblock under it alone', async () => {
    const screen = await taughtScreen();
    expect([rows(screen), screen.viewer().tool.kind, screen.host.textContent?.includes('Draw a box around a statblock on the page.')]).toEqual([[], 'box', true]);
    await screen.drag(PRINTED.dragon.page, around(PRINTED.dragon.rect));
    // The reader found four more in the book.
    expect([rows(screen), screen.sheet(), screen.viewer().tool.kind]).toEqual([['Mire Dragon'], 'Mire Dragon', 'browse']);
    expect(screen.named('Mire Dragon')).toMatchObject({ included: true, fields: { hp: PRINTED.dragon.hp } });
  });

  it('gives the first box back in one step, also where the book took its template from it', async () => {
    const screen = await taughtScreen({ reading: (teaching) => ({ ...taught(teaching), read: { ...taught(teaching).read, template: 'builtin:cairn-creature' } }) });
    await boxed(screen, 'dragon');
    expect(screen.draft().templateId).toBe('builtin:cairn-creature');
    await screen.key('z', { ctrl: true });
    expect([screen.draft().statblocks, screen.extraction.teacher?.taught?.boxes]).toEqual([[], []]);
    await screen.key('z', { ctrl: true, shift: true });
    expect(screen.named('Mire Dragon').fields.hp).toBe(PRINTED.dragon.hp);
  });
});
