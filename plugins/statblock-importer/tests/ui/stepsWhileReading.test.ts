// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { TeachReply } from '../../src/worker/protocol';
import { PRINTED, read, taught } from './taughtBook';
import { taughtScreen, type TaughtScreen } from './taughtScreen';

/**
 * What the user does while the book's worker is still at what they did before: its answer belongs to the step it comes
 * of, wherever that stands by then, and is laid over nothing the user took back.
 */

const around = ([x0, y0, x1, y1]: Rect): Rect => [x0 - 4, y0 - 4, x1 + 4, y1 + 4];

async function boxed(screen: TaughtScreen, creature: keyof typeof PRINTED): Promise<void> {
  await screen.press(screen.button('Add statblock'));
  await screen.drag(PRINTED[creature].page, around(PRINTED[creature].rect));
}

const back = (screen: TaughtScreen): Promise<boolean> => screen.key('z', { ctrl: true });
const on = (screen: TaughtScreen): Promise<boolean> => screen.key('z', { ctrl: true, shift: true });
const fixes = (screen: TaughtScreen): unknown[] => (screen.extraction.teacher?.taught?.teaching.fixes ?? []).map((fix) => [fix.key, fix.value.kind === 'typed' ? fix.value.text : fix.value.kind]);
const hitPoints = (screen: TaughtScreen, ...names: string[]): unknown[] => names.map((name) => screen.named(name).fields.hp);

describe('a value edited in the sheet while the words of its page are still read', () => {
  it('teaches nothing once it is taken back, and what it teaches comes with it again', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const release = screen.hold('words');
    await screen.edit({ hp: 999 });
    await back(screen);
    await release();
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), fixes(screen)]).toEqual([[136, 22], []]);
    await on(screen);
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), fixes(screen)]).toEqual([[999, 1022], [['hp', '999']]]);
  });

  it('teaches the book though a tick was set since, and taking the tick back leaves what it taught', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const release = screen.hold('words');
    await screen.edit({ hp: 140 });
    await screen.press(screen.button('Keep Gloom Owl'));
    await release();
    const both = [[140, 1022], [['hp', '140']]];
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), fixes(screen)]).toEqual(both);
    // The reading that taught it went into the step too: going back waits for no other.
    const read = screen.hold('teach');
    await back(screen);
    expect(hitPoints(screen, 'Mire Dragon', 'Gloom Owl')).toEqual(both[0]);
    await read();
    expect([screen.named('Gloom Owl').included, hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), fixes(screen)]).toEqual([false, ...both]);
    await back(screen);
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), fixes(screen)]).toEqual([[136, 22], []]);
  });

  it('teaches the value typed last, and the one before once that one is taken back', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const release = screen.hold('words');
    await screen.edit({ hp: 140 });
    await screen.edit({ hp: 150 });
    await release();
    expect([hitPoints(screen, 'Mire Dragon'), fixes(screen)]).toEqual([[150], [['hp', '150']]]);
    await back(screen);
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), fixes(screen)]).toEqual([[140, 1022], [['hp', '140']]]);
  });
});

it('says that the value was fixed in its statblock where it teaches the others nothing', async () => {
  const reading = (teaching: BookTeaching): TeachReply => {
    const reply = taught({ ...teaching, fixes: [] });
    return { ...reply, fixes: (teaching.fixes ?? []).map((_, at) => ({ fix: at, reach: 'none', contradicts: [] })) };
  };
  const screen = await taughtScreen({ reading });
  await boxed(screen, 'dragon');
  await screen.edit({ hp: 140 });
  expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), screen.line()]).toEqual([[140, 22], 'Hit Points: fixed in this statblock.Undo']);
});

describe('a box on a scanned book, taken back while it is read', () => {
  it('comes back with what was read in it', async () => {
    const screen = await taughtScreen({ found: [], templateId: 'builtin:5e-2024-monster', scanned: () => ({ fields: { name: 'Marsh Hag', hp: 7 }, doubts: [] }) });
    const release = screen.hold('teach');
    await boxed(screen, 'dragon');
    expect(screen.draft().statblocks.map((statblock) => statblock.fields)).toEqual([{}]);
    await back(screen);
    await release();
    expect(screen.draft().statblocks).toEqual([]);
    await on(screen);
    expect(screen.draft().statblocks.map((statblock) => [statblock.fields, statblock.doubts.map((doubt) => doubt.flag)])).toEqual([[{ name: 'Marsh Hag', hp: 7 }, ['added-by-hand']]]);
  });
});

describe('a statblock the first reading found and a reading through what is taught does not', () => {
  it('is there again once what was taught is taken back', async () => {
    const extra: ReadStatblock = read('statblock-9', { parts: [{ page: 1, rect: [320, 420, 560, 700] }] }, { name: 'Bog Imp', hp: 2 });
    const screen = await taughtScreen({ found: [extra] });
    await boxed(screen, 'dragon');
    expect(screen.draft().statblocks.map((statblock) => statblock.fields.name)).not.toContain('Bog Imp');
    await back(screen);
    expect(screen.draft().statblocks.map((statblock) => statblock.fields.name)).toEqual(['Bog Imp']);
  });
});
