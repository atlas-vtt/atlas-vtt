// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { MenuBranch, MenuEntry } from '../../../../src/app/online/gm/dock/dockMenu.ts';
import { groupsOf, type OnlineSnapshot, type SceneFacts } from '../../../../src/app/online/gm/dock/panelModel.ts';
import { renderPlayerList, type ListActions } from '../../../../src/app/online/gm/dock/playerList.ts';
import { CODE_SHOWN_MS } from '../../../../src/app/online/gm/dock/secretCode.ts';

const menus = vi.hoisted(() => ({ opened: [] as (readonly MenuEntry[])[] }));
vi.mock('../../../../src/app/online/gm/dock/dockMenu.ts', () => ({ openMenuBelow: (entries: readonly MenuEntry[]) => menus.opened.push(entries) }));

const ANA = { id: 'a'.repeat(20), name: 'Ana', online: true };
const BEN = { id: 'b'.repeat(20), name: 'Ben', online: false };

const SCENE: SceneFacts = {
  isShared: true,
  selected: [],
  tokens: {
    cleric: { id: 'cleric', imagePath: 'art/cleric.png', showRing: true, ringColor: '#aa0000' },
    wolf: { id: 'wolf', imagePath: 'art/wolf.png' },
    bear: { id: 'bear', imagePath: 'art/bear.png' },
  } as unknown as SceneFacts['tokens'],
};

const snapshot = (over: Partial<OnlineSnapshot>): OnlineSnapshot => ({ status: 'online', link: null, campaignId: null, sharedLeaf: null, sharedName: null, sharedTokens: {}, players: [], playerTokens: [], seats: null, gate: null, rests: [], hands: [], cardOrder: [], ...over });

function actions(): ListActions & { selectToken: ReturnType<typeof vi.fn<(id: string) => void>> } {
  return { selectToken: vi.fn<(id: string) => void>(), assign: vi.fn(), release: vi.fn(), unmark: vi.fn(), kick: vi.fn(), drawingsOf: vi.fn((playerId: string) => (playerId === ANA.id ? 3 : 0)), clearDrawings: vi.fn(), playerCode: (playerId: string) => ({ [ANA.id]: '482193', [BEN.id]: '731904' })[playerId] ?? null, newPlayerCode: vi.fn(), askRename: vi.fn(), playersNow: () => [], sharedVision: () => false, setSeesWith: vi.fn(), onChange: () => () => undefined, askRemoveFromCampaign: vi.fn(), playerPrompt: () => false, selected: () => [], imageSrc: (path) => `app://vault/${path}` };
}

function list(over: Partial<OnlineSnapshot>): { el: HTMLElement; does: ReturnType<typeof actions> } {
  const does = actions();
  const shot = snapshot(over);
  does.playersNow = () => shot.players;
  does.sharedVision = () => shot.sharedVision === true;
  const el = renderPlayerList(document.body.createDiv(), groupsOf(shot, SCENE), shot.players, does);
  return { el, does };
}

/** What the GM reads in a row, without what only a screen reader hears. */
const shown = (row: Element): string => [...row.querySelectorAll('.atlas-online-player__name, .atlas-online-token__name')].map((part) => part.textContent ?? '').join(' | ');

describe('the players of an online table', () => {
  it('shows a player who plays a token as one entry: the token as their picture, under the name they chose', () => {
    const { el } = list({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }] });
    expect(el.querySelectorAll('.atlas-online-player')).toHaveLength(1);
    expect(el.querySelectorAll('.atlas-online-token')).toHaveLength(0);
    const row = el.querySelector('.atlas-online-player');
    expect(shown(row!)).toBe('Ana');
    const picture = row?.querySelector('.atlas-online-avatar');
    expect(picture?.querySelector('img')?.getAttribute('src')).toBe('app://vault/art/cleric.png');
    expect(picture?.textContent).toBe('');
    expect(picture?.classList.contains('atlas-online-tone--green')).toBe(true);
    // Which token it is stays said for a screen reader.
    expect(row?.querySelector('.atlas-online-sr-only')?.textContent).toBe('Online, plays Cleric');
  });

  it('keeps the initial for a player without a token, and says who is away', () => {
    const { el } = list({ players: [BEN], playerTokens: [] });
    const picture = el.querySelector('.atlas-online-player .atlas-online-avatar');
    expect(picture?.textContent).toBe('B');
    expect(picture?.querySelector('img')).toBeNull();
    expect(picture?.classList.contains('atlas-online-tone--muted')).toBe(true);
    expect(el.querySelector('.atlas-online-sr-only')?.textContent).toBe('Away');
  });

  it('tells the GM which player at the table plays no token yet, so they know why that player cannot move', () => {
    const hint = (over: Partial<OnlineSnapshot>): (string | null)[] =>
      [...list(over).el.querySelectorAll('.atlas-online-player')].map((row) => row.querySelector('.atlas-online-player__hint')?.textContent ?? null);
    const here = { ...BEN, online: true };
    expect(hint({ players: [ANA, here], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }] })).toEqual([null, 'No token yet']);
    expect(hint({ players: [BEN], playerTokens: [] }), 'an away player needs no token now').toEqual([null]);
    expect(hint({ players: [here], playerTokens: [{ tokenId: 'bear', label: 'Bear', ownerId: null }] }), 'a free token is not theirs').toEqual(['No token yet']);
  });

  it('lists a player\'s further tokens under them, and the tokens nobody plays under Not assigned', () => {
    const { el } = list({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }, { tokenId: 'wolf', label: 'Wolf', ownerId: ANA.id }, { tokenId: 'bear', label: 'Bear', ownerId: null }] });
    const groups = [...el.querySelectorAll('.atlas-online-group')];
    expect(groups).toHaveLength(2);
    expect([...groups[0]!.querySelectorAll('.atlas-online-token__name')].map((name) => name.textContent)).toEqual(['Wolf']);
    expect(groups[1]?.querySelector('.atlas-online-group-label')?.textContent).toBe('Not assigned');
    expect([...groups[1]!.querySelectorAll('.atlas-online-token__name')].map((name) => name.textContent)).toEqual(['Bear']);
  });

  it('selects the player\'s token on the map when their picture or name is pressed', () => {
    const { el, does } = list({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }] });
    el.querySelector<HTMLButtonElement>('.atlas-online-player__main')?.click();
    expect(does.selectToken).toHaveBeenCalledWith('cleric');
  });

  describe('the player\'s menu', () => {
    /** The rows of the menu the player's options button opens. */
    function menuOf(el: HTMLElement): readonly MenuEntry[] {
      menus.opened.length = 0;
      el.querySelector<HTMLButtonElement>('.atlas-online-player__more')?.click();
      const entries = menus.opened.at(-1);
      if (entries === undefined) throw new Error('no menu opened');
      return entries;
    }
    const titles = (entries: readonly MenuEntry[]): string[] => entries.map((entry) => entry.title);
    const run = (entries: readonly MenuEntry[], title: string): void => entries.find((entry) => entry.title === title)?.run();

    it('releases the token the player is shown by alone, and keeps their other tokens', () => {
      const { el, does } = list({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }, { tokenId: 'wolf', label: 'Wolf', ownerId: ANA.id }] });
      const entries = menuOf(el);
      expect(titles(entries)).toEqual(['Assign selected tokens here', 'Release Cleric', 'Release all', 'Sees with', 'Clear drawings', 'New code', 'Rename…', 'Remove from table', 'Remove from campaign']);
      run(entries, 'Release Cleric');
      expect(does.release).toHaveBeenCalledWith(['cleric']);
      run(entries, 'Release all');
      expect(does.release).toHaveBeenLastCalledWith(['cleric', 'wolf']);
    });

    it('offers one release for a player with one token, and none to run for a player without', () => {
      const one = menuOf(list({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }] }).el);
      expect(titles(one)).toEqual(['Assign selected tokens here', 'Release Cleric', 'Sees with', 'Clear drawings', 'New code', 'Rename…', 'Remove from table', 'Remove from campaign']);
      const none = menuOf(list({ players: [BEN], playerTokens: [] }).el);
      expect(none.find((entry) => entry.title === 'Release all')?.disabled).toBe(true);
    });
  });
});

describe('who a player sees together with', () => {
  const CARA = { id: 'c'.repeat(20), name: 'Cara', online: true };
  const seesWith = (el: HTMLElement): MenuEntry | MenuBranch => {
    menus.opened.length = 0;
    el.querySelector<HTMLButtonElement>('.atlas-online-player__more')?.click();
    return menus.opened.at(-1)!.find((entry) => entry.title === 'Sees with')!;
  };
  const choices = (row: MenuEntry | MenuBranch): readonly MenuEntry[] => ('choices' in row ? row.choices() : []);
  const marks = (el: HTMLElement): (string | null)[] => [...el.querySelectorAll('.atlas-online-player')].map((row) => row.querySelector('.atlas-online-player__sees')?.getAttribute('aria-label') ?? null);

  it('is chosen among the other players, those they see with ticked', () => {
    const { el, does } = list({ players: [{ ...ANA, sightGroup: 1 }, BEN, { ...CARA, sightGroup: 1 }] });
    const row = seesWith(el);
    expect(choices(row).map(({ title, checked }) => [title, checked])).toEqual([['Ben', false], ['Cara', true]]);
    choices(row).find(({ title }) => title === 'Ben')?.run();
    expect(does.setSeesWith).toHaveBeenLastCalledWith(ANA.id, BEN.id, true);
    choices(row).find(({ title }) => title === 'Cara')?.run();
    expect(does.setSeesWith).toHaveBeenLastCalledWith(ANA.id, CARA.id, false);
    expect(marks(el)).toEqual(['Sees with Cara', null, 'Sees with Ana']);
  });

  it('is everyone under Shared vision: nothing to choose, and no marks', () => {
    const { el } = list({ sharedVision: true, players: [{ ...ANA, sightGroup: 1 }, { ...CARA, sightGroup: 1 }] });
    const row = seesWith(el);
    expect('detail' in row && row.detail).toBe('everyone');
    expect('disabled' in row && row.disabled).toBe(true);
    expect(marks(el)).toEqual([null, null]);
  });
});

describe('a player of the campaign', () => {
  const menuOf = (el: HTMLElement): readonly MenuEntry[] => {
    menus.opened.length = 0;
    el.querySelector<HTMLButtonElement>('.atlas-online-player__more')?.click();
    return menus.opened.at(-1) ?? [];
  };
  const run = (entries: readonly MenuEntry[], title: string): void => entries.find((entry) => entry.title === title)?.run();

  it('has a menu that makes a new code, renames and removes, each for that player', () => {
    const { el, does } = list({ players: [ANA, BEN] });
    const entries = menuOf(el);
    run(entries, 'New code');
    run(entries, 'Rename…');
    run(entries, 'Remove from table');
    run(entries, 'Remove from campaign');
    expect(does.newPlayerCode).toHaveBeenCalledWith(ANA.id);
    expect(does.askRename).toHaveBeenCalledWith(expect.objectContaining({ id: ANA.id, name: 'Ana' }));
    expect(does.kick).toHaveBeenCalledWith(ANA.id);
    expect(does.askRemoveFromCampaign).toHaveBeenCalledWith(expect.objectContaining({ id: ANA.id, name: 'Ana' }));
  });

  it('ends the menu with the rows that take the player away, each apart from what comes before', () => {
    const entries = menuOf(list({ players: [ANA] }).el);
    expect(entries.slice(-2).map((entry) => [entry.title, entry.warning])).toEqual([['Remove from table', true], ['Remove from campaign', true]]);
    expect(entries.find((entry) => entry.title === 'Remove from table')?.apart).toBe(true);
    expect(entries.find((entry) => entry.title === 'New code')?.apart).toBe(true);
  });

  it('clears that player\'s drawings from its menu, and offers nothing to clear where they drew nothing', () => {
    const { el, does } = list({ players: [ANA, BEN] });
    const more = [...el.querySelectorAll<HTMLButtonElement>('.atlas-online-player__more')];
    menus.opened.length = 0;
    more[0]?.click();
    const ana = menus.opened.at(-1) ?? [];
    expect(ana.find((entry) => entry.title === 'Clear drawings')).toMatchObject({ disabled: false, apart: true });
    run(ana, 'Clear drawings');
    expect(does.clearDrawings).toHaveBeenCalledWith(ANA.id);
    more[1]?.click();
    // The row keeps its place with nothing drawn, disabled.
    expect((menus.opened.at(-1) ?? []).find((entry) => entry.title === 'Clear drawings')?.disabled).toBe(true);
  });

  it('has each player\'s code in their row, with no digit of it in the page until pressed', () => {
    const { el } = list({ players: [ANA, BEN], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }] });
    expect(el.querySelectorAll('.atlas-online-player__code')).toHaveLength(2);
    expect(el.textContent).not.toMatch(/\d/);
    expect(el.querySelector('input')).toBeNull();
  });

  it('shows a code on the first press, copies it on the next, and hides it again a while later, across redraws', async () => {
    vi.useFakeTimers();
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const chip = (el: HTMLElement): HTMLButtonElement => el.querySelector<HTMLButtonElement>('.atlas-online-player__code')!;
    const first = list({ players: [ANA] }).el;
    chip(first).click();
    expect(chip(first).textContent).toBe('482 193');
    expect(chip(first).getAttribute('aria-label')).toBe('Ana: Copy code 482 193');
    expect(write).not.toHaveBeenCalled();
    // The panel is drawn anew on every change: the code stays shown, and the next press copies.
    const again = list({ players: [ANA] }).el;
    expect(chip(again).textContent).toBe('482 193');
    chip(again).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledWith('482 193');
    expect(chip(again).textContent).toBe('Copied');
    vi.advanceTimersByTime(CODE_SHOWN_MS);
    expect(chip(again).textContent).not.toMatch(/\d/);
    expect(chip(again).getAttribute('aria-label')).toBe('Ana: Show code');
    vi.useRealTimers();
  });
});

describe('a player whose token is released alone', () => {
  it('is shown by their next token, which has no row of its own any more', () => {
    const before = groupsOf(snapshot({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: ANA.id }, { tokenId: 'wolf', label: 'Wolf', ownerId: ANA.id }, { tokenId: 'bear', label: 'Bear', ownerId: ANA.id }] }), SCENE);
    expect(before[0]?.face?.tokenId).toBe('cleric');
    const after = groupsOf(snapshot({ players: [ANA], playerTokens: [{ tokenId: 'cleric', label: 'Cleric', ownerId: null }, { tokenId: 'wolf', label: 'Wolf', ownerId: ANA.id }, { tokenId: 'bear', label: 'Bear', ownerId: ANA.id }] }), SCENE);
    expect(after[0]?.face?.tokenId).toBe('wolf');
    expect(after[0]?.tokens.map((token) => token.tokenId)).toEqual(['bear']);
    expect(after[1]?.player).toBeNull();
    expect(after[1]?.tokens.map((token) => token.tokenId)).toEqual(['cleric']);
  });
});
