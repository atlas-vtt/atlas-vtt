// @vitest-environment jsdom
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { DEFAULT_TABLE_TV_SETTINGS } from '../../src/app/services/tableTvSettings';
import { DEFAULT_TABLE_TV_DEVICE } from '../../src/app/services/tableTvDevice';
import { preferenceReader } from '../mocks/preferenceReader';


import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { attachFakePlayerWindow } from '../mocks/playerPopout';

describe('PlayerWindowService cleanup', () => {
  beforeEach(() => {
    const existing = PlayerWindowService.getInstance();
    existing?.destroy();
  });

  test('unsubscribes widget updates and clears singleton on destroy', () => {
    const unsubscribe = vi.fn();
    const store = {
      getState: () => ({
        widgetSettings: {
          globalVisible: true,
          position: 'top',
          scale: 1,
          widgets: {
            action: {
              id: 'action',
              type: 'counter',
              icon: 'shield',
              label: 'Action',
              value: 3,
              visible: true,
              visibleToPlayers: true,
              order: 0,
            },
          },
        },
      }),
      subscribe: vi.fn(() => unsubscribe),
    };

    const settings = {
      get: preferenceReader({
        localPlayerView: () => ({ showWidgets: true }),
        tableTv: () => DEFAULT_TABLE_TV_SETTINGS,
        tableTvDevice: () => DEFAULT_TABLE_TV_DEVICE,
        initiativeLayout: () => ({ fromTurn: true, dock: 'right', edges: ['right'], facesPlayers: false }),
      }),
      onChange: () => vi.fn(),
    };
    const service = new PlayerWindowService({ workspace: { containerEl: document.body, on: () => ({}), offref: () => {} } } as any, store as any, settings as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const doc = attachFakePlayerWindow(service, { canvas: createEl('canvas'), store: store as any, withPlayerSafeFrame: vi.fn() });
    expect(doc.getElementById('atlas-player-widgets')?.textContent).toContain('Action');

    expect(PlayerWindowService.getInstance()).toBe(service);

    service.destroy();

    // The widget bar, the initiative list, the turn banner and the turn's camera each followed the store
    expect(unsubscribe).toHaveBeenCalledTimes(4);
    expect(PlayerWindowService.getInstance()).toBeNull();
  });
});
