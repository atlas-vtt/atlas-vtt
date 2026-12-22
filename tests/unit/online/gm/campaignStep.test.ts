// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { CampaignChoice, CampaignChoices } from '../../../../src/app/online/gm/campaignChoices.ts';
import { renderMenu, type MenuActions } from '../../../../src/app/online/gm/dock/ConnectionMenu.ts';
import { CampaignStep } from '../../../../src/app/online/gm/dock/campaignStep.ts';
import { menuModel, type OnlineSnapshot, type SceneFacts } from '../../../../src/app/online/gm/dock/panelModel.ts';
import type { TableRules } from '../../../../src/app/online/gm/tableRules.ts';

const SCENE: SceneFacts = { isShared: true, tokens: {}, selected: [] };
const CAN_HOST = { kind: 'can-host', account: { id: 'acc_mara', handle: 'mara', name: 'Mara' }, access: { plan: 'beta', maxPlayers: 12, endsAt: null } } as const;
const choice = (id: string): CampaignChoice => ({ id, name: id, activity: '', players: 0, art: null, hue: 1 });

/** The start menu over campaigns kept in memory, drawn as the control draws it. */
function startMenu(names: readonly string[], rules: TableRules | null = null): { layer: HTMLElement; started: string[]; pressStart(): void; type(name: string): void; owner(): string | undefined; field(): HTMLInputElement | null } {
  let list = names.map(choice);
  let shown = rules;
  const started: string[] = [];
  const layer = document.body.createDiv();
  const campaigns: CampaignChoices = {
    list: () => list,
    nameError: (name) => (name.trim() === '' ? 'Enter a name.' : null),
    create: (name) => {
      list = [...list, choice(name)];
      return name;
    },
    rules: () => shown,
    useRules: (_id, owner) => {
      shown = shown && { ...shown, owner };
      redraw();
    },
    onChange: () => () => undefined,
  };
  const step = new CampaignStep({ campaigns, mapPath: () => 'cave.atlasmap', redraw: () => redraw(), start: (id) => void started.push(id) });
  const actions = { ...step.actions, useRules: (owner) => step.useRules(owner, null) } as Partial<MenuActions> as MenuActions;
  const redraw = (): void => renderMenu(layer, menuModel({ status: 'idle' } as OnlineSnapshot, SCENE, CAN_HOST, false, step.pick()), actions);
  redraw();
  const field = (): HTMLInputElement | null => layer.querySelector<HTMLInputElement>('[data-focus-key="campaign-name"]');
  return {
    layer,
    started,
    field,
    pressStart: () => layer.querySelector<HTMLButtonElement>('[data-focus-key="start"]')?.click(),
    type: (name) => {
      const input = field();
      if (input === null) throw new Error('no name field');
      input.value = name;
      input.dispatchEvent(new Event('input'));
    },
    owner: () => layer.querySelector<HTMLElement>('.atlas-online-rules [aria-checked="true"]')?.dataset.focusKey,
  };
}

describe('Start in a vault without campaigns', () => {
  it('can be pressed, asks for the missing name in the field, and then makes the campaign and starts on it', async () => {
    const menu = startMenu([]);
    expect(menu.layer.querySelector<HTMLButtonElement>('[data-focus-key="start"]')?.disabled).toBe(false);
    menu.pressStart();
    expect(menu.started).toEqual([]);
    expect(menu.layer.querySelector('[role="alert"]')?.textContent).toBe('Enter a name.');
    await vi.waitFor(() => expect(document.activeElement).toBe(menu.field()));

    menu.type('Saga');
    expect(menu.layer.querySelector('[role="alert"]')).toBeNull();
    expect(menu.field()?.getAttribute('aria-invalid')).toBe('false');
    menu.pressStart();
    expect(menu.started).toEqual(['Saga']);
  });

  it('starts at once where there is a campaign', () => {
    const menu = startMenu(['strahd', 'caves']);
    menu.pressStart();
    expect(menu.started).toEqual(['strahd']);
    expect(menu.field()).toBeNull();
  });
});

describe('the rules a table plays by', () => {
  it('are shown before the start where the campaign\'s differ from the map\'s collection, and changed with one press', () => {
    const menu = startMenu(['strahd'], { owner: 'campaign', campaign: 'Cairn', collection: 'D&D 5e' });
    expect(menu.owner()).toBe('rules-campaign');
    expect(menu.layer.querySelector('.atlas-online-rules__note')?.textContent).toBe('Every map plays by the campaign\'s rules: Cairn. What tokens hold from the collection\'s rules (D&D 5e) is hidden, not lost.');
    menu.layer.querySelector<HTMLButtonElement>('[data-focus-key="rules-collection"]')?.click();
    expect(menu.owner()).toBe('rules-collection');
    expect(menu.layer.querySelector('.atlas-online-rules__note')?.textContent).toBe('Every map plays by its collection\'s rules, here D&D 5e.');
    menu.layer.querySelector('[data-focus-key="rules-collection"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(menu.owner()).toBe('rules-campaign');
  });

  it('are no question where both are the same', () => {
    expect(startMenu(['strahd']).layer.querySelector('.atlas-online-rules')).toBeNull();
  });
});
