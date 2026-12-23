import '../setup/obsidianDom';
import '../../styles/main.scss';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlayerInitiativeEntry } from '../../src/app/services/playerInitiativeList';
import type { TokenEntity } from '../../src/app/types';
import { playersListOf } from '../helpers/playersInitiative';
import { renderPlayerInitiative } from '../../src/app/services/playerInitiativeView';

const PORTRAIT = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="teal"/></svg>');
const SLACK = 0.5;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  Object.assign(host.style, {
    position: 'relative', width: '500px', height: '950px',
  });
  host.style.setProperty('--font-interface', 'sans-serif');
  host.style.setProperty('--font-ui-small', '13px');
  host.style.setProperty('--font-ui-smaller', '12px');
});

afterEach(() => host.remove());

/** `seen`: the last turn the players saw, while a hidden combatant acts. */
function draw(active: number, hidden: number[] = [], seen?: number): { list: HTMLElement; cards: HTMLElement[]; current: HTMLElement | null } {
  host.empty();
  const entries: PlayerInitiativeEntry[] = Array.from({ length: 12 }, (_, index) => ({
    id: `entry-${index}`, tokenId: `token-${index}`, name: `Combatant ${index}`, initiative: 20 - index,
    imagePath: PORTRAIT, order: index, isActive: index === active,
  }));
  const tokens = Object.fromEntries(entries.map(({ tokenId }, index): [string, TokenEntity] => [tokenId!, { id: tokenId!, kind: 'token', x: 0, y: 0, imagePath: PORTRAIT, showRing: false, ...(hidden.includes(index) ? { isHidden: true } : {}) }]));
  const list = playersListOf({ entries, isActive: true, round: 1, ...(seen !== undefined && { seenTurn: { round: 1, holder: `entry-${seen}` } }) }, tokens, { initiative: { mode: 'turn-order', roll: '1d20', firstSide: 'players' } });
  renderPlayerInitiative(host, list, { showNames: true, mapShowsNameplates: true, portraitSrc: (src) => src });
  return {
    list: host.querySelector<HTMLElement>('.atlas-initiative-panel__list')!,
    cards: [...host.querySelectorAll<HTMLElement>('.atlas-initiative-card')],
    current: host.querySelector<HTMLElement>('.atlas-initiative-card--active'),
  };
}

function expectVisible(list: HTMLElement, card: HTMLElement): void {
  const viewport = list.getBoundingClientRect();
  const bounds = card.getBoundingClientRect();
  expect(bounds.top).toBeGreaterThanOrEqual(viewport.top - SLACK);
  expect(bounds.bottom).toBeLessThanOrEqual(viewport.bottom + SLACK);
}

describe('the player initiative list shows who is on deck', () => {
  it('shows the current and next two combatants with real card sizes and scrolling', () => {
    const { list, cards, current } = draw(6);
    expect(list.scrollTop).toBeGreaterThan(0);
    for (const card of [current!, cards[7]!, cards[8]!]) expectVisible(list, card);
  });

  it('keeps the current card visible when the panel is too small for all three', () => {
    host.style.height = '600px';
    const { list, cards, current } = draw(6);
    expectVisible(list, current!);
    // Clear of the shade over the list's top, as on the GM's tracker
    const shade = parseFloat(getComputedStyle(list).scrollPaddingTop);
    expect(shade).toBeGreaterThan(0);
    expect(current!.getBoundingClientRect().top).toBeCloseTo(list.getBoundingClientRect().top + shade, 0);
    expect(cards[8]!.getBoundingClientRect().bottom).toBeGreaterThan(list.getBoundingClientRect().bottom);
  });

  it('counts the next visible combatants, leaving hidden opponents out of the list', () => {
    const { list, cards, current } = draw(5, [6, 7]);
    expect(list.textContent).not.toContain('Combatant 6');
    expect(list.textContent).not.toContain('Combatant 7');
    // The art names a combatant
    expect(cards[6]!.querySelector('img')?.alt).toBe('Combatant 8');
    expect(cards[7]!.querySelector('img')?.alt).toBe('Combatant 9');
    for (const card of [current!, cards[6]!, cards[7]!]) expectVisible(list, card);
  });

  it('stays at the last turn players saw while a hidden opponent acts', () => {
    const before = draw(5, [6]);
    const scrolled = before.list.scrollTop;
    expect(before.current?.querySelector('img')?.alt).toBe('Combatant 5');
    const { list, current } = draw(6, [6], 5);
    expect(current?.querySelector('img')?.alt).toBe('Combatant 5');
    expect(list.textContent).not.toContain('Combatant 6');
    expect(list.scrollTop).toBe(scrolled);
  });

  it('handles the last turn and the return to the first turn without changing the order', () => {
    const last = draw(11);
    expectVisible(last.list, last.current!);
    const first = draw(0);
    for (const card of first.cards.slice(0, 3)) expectVisible(first.list, card);
    expect(first.list.scrollTop).toBe(0);
    expect(first.cards.map((card) => card.querySelector('img')?.alt))
      .toEqual(Array.from({ length: 12 }, (_, index) => `Combatant ${index}`));
  });
});
