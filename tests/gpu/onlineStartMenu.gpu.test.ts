import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import type { AccountView } from '../../src/app/online/gm/account/accountView';
import { campaignPick } from '../../src/app/online/gm/dock/campaignPicker';
import { renderMenu, type MenuActions } from '../../src/app/online/gm/dock/ConnectionMenu';
import { PANEL_WIDTH } from '../../src/app/online/gm/dock/OnlinePanel';
import { menuModel, type OnlineSnapshot } from '../../src/app/online/gm/dock/panelModel';
import { DASHBOARD_THEME as THEME } from './dashboardTheme';
import { paintedMap } from './dashboardHarness';

vi.mock('events', async () => import('eventemitter3'));

/**
 * The online menu before a table runs, for each account a GM may have, laid out by the plugin's stylesheet; each run
 * saves a screenshot in `__screenshots__` for a look by eye.
 */

const MARA = { id: 'acc_mara', handle: 'mara', name: 'Mara' };
const SNAPSHOT: OnlineSnapshot = { status: 'idle', link: null, campaignId: null, sharedLeaf: null, sharedName: null, sharedTokens: {}, players: [], playerTokens: [], seats: null, gate: null, rests: [], hands: [], cardOrder: [] };
const CAMPAIGNS = campaignPick([
  { id: 'a', name: 'Dolmenwood', activity: 'Last played 14m ago', players: 2, art: paintedMap(30, 320, 200), hue: 30 },
  { id: 'b', name: 'Rise of the Blood Olms', activity: 'Last played 15d ago', players: 6, art: paintedMap(140, 320, 200), hue: 140 },
  { id: 'c', name: 'The Witherwild', activity: 'Created 74d ago', players: 0, art: null, hue: 260 },
], null);

const hosting = (plan: string, maxPlayers: number): AccountView => ({ kind: 'can-host', account: MARA, access: { plan, maxPlayers, endsAt: null } });
const STATES: Readonly<Record<string, AccountView>> = {
  'signed-out': { kind: 'signed-out', notice: null },
  waiting: { kind: 'waiting', userCode: 'ABCDEFGH' },
  'no-access': { kind: 'no-access', account: MARA, reason: 'no-access', sidekick: true },
  free: hosting('free', 2),
  founder: hosting('founder', 12),
};

const actions = (): MenuActions => ({
  start: vi.fn(), choose: vi.fn(), search: vi.fn(), typeName: vi.fn(), useRules: vi.fn(), signIn: vi.fn(), cancelSignIn: vi.fn(), reopenSignIn: vi.fn(), signOut: vi.fn(), retry: vi.fn(), openAccountPage: vi.fn(), openPlans: vi.fn(), update: vi.fn(),
  newCode: vi.fn(), setRequireCode: vi.fn(), setAskToJoin: vi.fn(), hideImage: vi.fn(), addPlayer: vi.fn(), newLink: vi.fn(),
  stop: vi.fn(), share: vi.fn(), copy: () => Promise.resolve(true), toggleQr: vi.fn(),
});

function mount(theme: 'dark' | 'light', account: AccountView): HTMLElement {
  document.body.className = `theme-${theme}`;
  const plugin = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  plugin.style.cssText = 'position: absolute; inset: 0; padding: 40px; background: var(--background-primary);';
  const dock = plugin.createDiv({ cls: 'atlas-online-dock' });
  dock.style.cssText = `position: relative; width: ${PANEL_WIDTH}px; height: auto; border: none; box-shadow: none; background: none;`;
  const surface = dock.createDiv({ cls: 'atlas-online-surface' });
  surface.style.cssText = `position: static; width: ${PANEL_WIDTH}px;`;
  const layer = surface.createDiv({ cls: 'atlas-online-layer', attr: { id: 'surface' } });
  renderMenu(layer, menuModel(SNAPSHOT, { isShared: true, tokens: {}, selected: [] }, account, false, { ...CAMPAIGNS, rules: 'campaign' }), actions());
  return surface;
}

describe('the online menu before a table runs', () => {
  const style = document.createElement('style');
  style.textContent = THEME + css;
  beforeEach(() => document.head.append(style));
  afterEach(() => {
    style.remove();
    document.body.empty();
  });

  for (const theme of ['dark', 'light'] as const) {
    for (const [name, account] of Object.entries(STATES)) {
      it(`keeps every control inside the surface, an even gap from its sides, for ${name} in the ${theme} theme`, async () => {
        const surface = mount(theme, account);
        await expect.poll(() => [...surface.querySelectorAll('img')].every((image) => image.complete && image.naturalWidth > 0)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 250));
        const box = surface.getBoundingClientRect();
        for (const button of surface.querySelectorAll('button')) {
          expect(button.scrollWidth, button.textContent ?? '').toBeLessThanOrEqual(button.clientWidth + 1);
          expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(box.right - 8);
        }
        const foot = surface.querySelector('.atlas-online-layer > :last-child')!.getBoundingClientRect();
        expect(foot.left - box.left).toBeCloseTo(box.right - foot.right, 0);
        expect(foot.left - box.left).toBeCloseTo(box.bottom - foot.bottom, 0);
        await page.screenshot({ path: `__screenshots__/atlas-online-start-${name}-${theme}.png`, element: surface });
      });
    }
  }
});
