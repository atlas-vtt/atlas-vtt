// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { parseDoubt } from '../../src/scanJob/doubtKind';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { TeachReply } from '../../src/worker/protocol';
import { PRINTED, read, taught } from './taughtBook';
import { pointedAtHitPoints, taughtScreen, type TaughtScreen } from './taughtScreen';

/**
 * What the user does while the book's worker is still at what they did before: typing waits for no answer and teaches
 * nothing, and an answer to a step that is no longer the present one is thrown away.
 */

const around = ([x0, y0, x1, y1]: Rect): Rect => [x0 - 4, y0 - 4, x1 + 4, y1 + 4];

async function boxed(screen: TaughtScreen, creature: keyof typeof PRINTED): Promise<void> {
  await screen.press(screen.button('Add statblock'));
  await screen.drag(PRINTED[creature].page, around(PRINTED[creature].rect));
}

const back = (screen: TaughtScreen): Promise<boolean> => screen.key('z', { ctrl: true });
const on = (screen: TaughtScreen): Promise<boolean> => screen.key('z', { ctrl: true, shift: true });
const names = (screen: TaughtScreen): unknown[] => screen.draft().statblocks.map((statblock) => statblock.fields.name);
const hitPoints = (screen: TaughtScreen, ...names: string[]): unknown[] => names.map((name) => screen.named(name).fields.hp);

describe('a value typed in the sheet', () => {
  it('is that statblock\'s at once and teaches nothing, whatever the worker is still at, and goes back alone', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const { taught: before } = screen.extraction.teacher ?? {};
    const release = [screen.hold('words'), screen.hold('teach')];
    await screen.edit({ hp: 140 });
    await screen.edit({ hp: 150 });
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), screen.extraction.teacher?.busy]).toEqual([[150, 22], false]);
    await back(screen);
    expect(hitPoints(screen, 'Mire Dragon', 'Gloom Owl')).toEqual([140, 22]);
    for (const each of release) await each();
    expect([hitPoints(screen, 'Mire Dragon', 'Gloom Owl'), screen.extraction.teacher?.taught === before]).toEqual([[140, 22], true]);
  });

  it('typed over another and back to what was read, or into an empty field and cleared, leaves nothing once each is taken back', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const read = screen.draft().statblocks;
    for (const values of [{ hp: 140 }, { hp: 136 }, { ac: 15 }, { ac: undefined }]) await screen.edit(values);
    for (let step = 0; step < 4; step++) await back(screen);
    expect([screen.draft().statblocks, screen.extraction.teacher?.taught?.fixes ?? []]).toEqual([read, []]);
  });

  it('is on the statblock it was typed on while that one, framed anew, is still read, and what is read comes under it', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const { id } = screen.named('Mire Dragon');
    const release = screen.hold('teach');
    await screen.pull(id, 's', [160, 764], [160, 700]);
    await screen.edit({ hp: 140 });
    await release();
    const { rect, fields, read } = screen.named('Mire Dragon');
    expect([screen.named('Mire Dragon').id, rect[3], fields, read.hp]).toEqual([id, 700, { name: 'Mire Dragon', hp: 140, traits: 'whole' }, 136]);
  });
});

describe('a box taken back while the book is read again for it', () => {
  it('is thrown away with what was read for it, and read again with the step', async () => {
    const screen = await taughtScreen();
    const before = names(screen);
    const release = screen.hold('teach');
    await boxed(screen, 'dragon');
    await back(screen);
    await release();
    expect([names(screen), screen.extraction.teacher?.taught?.boxes]).toEqual([before, []]);
    await on(screen);
    expect(screen.named('Mire Dragon')).toMatchObject({ boxed: true, included: true, fields: { hp: 136, traits: 'whole' } });
  });

  it('leaves what was read for the box before it, and what the user typed meanwhile on that one', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const release = screen.hold('teach');
    await boxed(screen, 'owl');
    await back(screen);
    await screen.press(screen.frame(screen.named('Mire Dragon').id)?.querySelector('.asi-book-box__pick'));
    await screen.edit({ hp: 140 });
    await release();
    expect([hitPoints(screen, 'Mire Dragon'), screen.named('Gloom Owl').boxed, screen.extraction.teacher?.taught?.boxes.length]).toEqual([[140], undefined, 1]);
  });

  it('is there with what was read in it at once where the user goes back to it, the worker asked for nothing', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    await boxed(screen, 'owl');
    const release = screen.hold('teach');
    await back(screen);
    expect([names(screen), screen.extraction.teacher?.busy]).toEqual([['Mire Wyrmling', 'Mire Dragon', 'Gloom Owl', 'Tunnel Worm', 'Lamp Moth'], false]);
    await release();
  });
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

describe('a value pointed at on a scanned book, which the reading reaches no statblock of', () => {
  it('is set at once, stays under what is typed over it before the reading ends, and goes back in its turn', async () => {
    const owl = { ...read('statblock-0', { parts: [PRINTED.owl] }, { name: 'Gloom Owl', hp: 2 }), doubts: [parseDoubt('field-check:hp')] };
    const reading = (teaching: BookTeaching): TeachReply => ({ ...taught(teaching), fixes: (teaching.fixes ?? []).map((_, at) => ({ fix: at, reach: 'none', contradicts: [] })), read: { template: null, statblocks: [owl] } });
    const screen = await taughtScreen({ found: [owl], reading, recognised: true, templateId: 'builtin:5e-2024-monster' });
    expect(screen.extraction.teachesOverScan).toBe(true);
    await screen.press(screen.button('Keep Gloom Owl'));
    const release = screen.hold('teach');
    await pointedAtHitPoints(screen, 'owl');
    expect(hitPoints(screen, 'Gloom Owl')).toEqual([22]);
    await screen.edit({ hp: 25 });
    await release();
    expect(hitPoints(screen, 'Gloom Owl')).toEqual([25]);
    await back(screen);
    expect([hitPoints(screen, 'Gloom Owl'), screen.extraction.teacher?.taught?.fixes?.length]).toEqual([[22], 1]);
    await back(screen);
    expect([hitPoints(screen, 'Gloom Owl'), screen.extraction.teacher?.taught?.fixes ?? []]).toEqual([[2], []]);
  });
});

describe('a book set to another game system', () => {
  const atlas = { systems: () => [{ id: 'pf2e', name: 'Another system', roles: [{ name: 'Creature', templateId: 'builtin:pf2e-creature' }] }] } as const;

  /** The book read into the new system's template once it is asked for again after the first box. */
  async function changing(): Promise<{ readonly screen: TaughtScreen; readonly release: () => Promise<void> }> {
    let system = false;
    const reading = (teaching: BookTeaching): TeachReply => {
      const reply = taught(teaching);
      return { ...reply, read: { ...reply.read, template: system ? 'builtin:pf2e-creature' : null } };
    };
    const screen = await taughtScreen({ templateId: 'builtin:cairn-creature', atlas, reading });
    await boxed(screen, 'dragon');
    const release = screen.hold('teach');
    system = true;
    await screen.change(() => screen.extraction.chooseSystem({ kind: 'system', systemId: 'pf2e' }));
    return { screen, release };
  }
  const standsFor = (screen: TaughtScreen): unknown => [screen.draft().templateId, screen.books.entry(screen.draft().pdf.sha256)?.system];
  const PF2E = ['builtin:pf2e-creature', { kind: 'system', systemId: 'pf2e' }];

  it('is read for it whole though a step is taken back while it is read again', async () => {
    const { screen, release } = await changing();
    await back(screen);
    await release();
    expect(standsFor(screen)).toEqual(PF2E);
    expect([screen.extraction.teacher?.taught?.boxes, names(screen)]).toEqual([[], ['Actions', 'Reactions']]);
  });

  it('begins a new way back: what was done for the system before is not taken back over it', async () => {
    const { screen, release } = await changing();
    await release();
    const { statblocks } = screen.draft();
    expect([await back(screen), standsFor(screen), screen.draft().statblocks]).toEqual([true, PF2E, statblocks]);
  });
});

describe('a statblock the first reading found and a reading through what is taught does not', () => {
  it('is there again once what was taught is taken back', async () => {
    const extra: ReadStatblock = read('statblock-9', { parts: [{ page: 1, rect: [320, 420, 560, 700] }] }, { name: 'Bog Imp', hp: 2 });
    const screen = await taughtScreen({ found: [extra], reading: (teaching) => (teaching.boxes.length > 0 ? taught(teaching) : { ...taught(teaching), read: { template: null, statblocks: [extra] } }) });
    await boxed(screen, 'dragon');
    expect(names(screen)).not.toContain('Bog Imp');
    await back(screen);
    expect(names(screen)).toEqual(['Bog Imp']);
  });
});
