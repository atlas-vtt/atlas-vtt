// @vitest-environment jsdom
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InitiativeEntry } from '../../src/app/types/initiativeTypes';

const state = vi.hoisted(() => ({
  objects: { tokens: {} as Record<string, unknown> },
  tokenSettings: { showInstanceBadges: true },
  selectedIds: [] as string[],
  levels: undefined as unknown,
}));

vi.mock('../../src/app/react/root/AtlasUIContext', async () => ({
  AtlasUIContext: (await import('react')).createContext(null),
  useAtlasUI: () => ({
    app: { vault: { adapter: { getResourcePath: (path: string) => `app://${path}` }, getAbstractFileByPath: () => null, on: () => ({}), offref: () => undefined } },
    view: null,
  }),
}));
vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useAtlasStore: (selector: (s: typeof state) => unknown) => selector(state),
  useViewStoreHook: () => ({ getState: () => state, subscribe: () => () => undefined }),
}));
vi.mock('../../src/app/pixi/utils/tokenHighlight', () => ({ zoomToTokenWithHighlight: vi.fn() }));
vi.mock('../../src/app/resources/useMapResources', () => ({ useMapResources: () => [] }));
vi.mock('../../src/app/react/hooks/useMapConditions', () => ({ useMapConditions: () => [] }));

import { InitiativeCard } from '../../src/app/react/components/InitiativeCard';

const entry: InitiativeEntry = {
  id: 'entry-1', tokenId: 't1', name: 'Troll', initiative: 12, initiativeModifier: 0,
  imagePath: 'tokens/troll.webp', isActive: false, isNPC: true, order: 0,
};

function renderCard(token: Record<string, unknown>, shown: InitiativeEntry = entry): HTMLElement {
  state.objects.tokens = { t1: { id: 't1', kind: 'character', name: 'Troll', imagePath: 'tokens/troll.webp', x: 0, y: 0, ...token } };
  return render(
    <InitiativeCard entry={shown} isHoveredForPreview={false}
      onContextMenu={vi.fn()} onHover={vi.fn()} />,
  ).container;
}

describe('InitiativeCard portrait', () => {
  it('fills the card with the token\'s art', () => {
    const card = renderCard({ ringColor: '#c0392b' });

    expect(card.querySelector<HTMLImageElement>('.atlas-initiative-card__art img')?.src).toBe('app://tokens/troll.webp');
    expect(card.querySelector('.atlas-initiative-card__art--whole')).toBeNull();
  });

  it('shows the art of a token without a ring whole, so nothing of the outline it brings is cut off', () => {
    const card = renderCard({ showRing: false });

    expect(card.querySelector('.atlas-initiative-card__art--whole img')).not.toBeNull();
    expect(renderCard({ look: { ring: null } }).querySelector('.atlas-initiative-card__art--whole img')).not.toBeNull();
  });

  it('shows the bare art of a look that has a whole picture, filling the card, with no ring', () => {
    const card = renderCard({ showRing: false, look: { ring: null, art: { picture: 'art/troll-whole.webp', scale: 1.4, x: 0, y: -0.1 } } });

    expect(card.querySelector<HTMLImageElement>('.atlas-initiative-card__art img')?.src).toBe('app://art/troll-whole.webp');
    expect(card.querySelector('.atlas-initiative-card__art--whole')).toBeNull();
    expect(card.querySelector('.atlas-token-ring')).toBeNull();
  });

  it('pulses its turn in its token\'s ring colour, else the accent', () => {
    const style = (card: HTMLElement): CSSStyleDeclaration => card.querySelector<HTMLElement>('.atlas-initiative-card')!.style;
    expect(style(renderCard({ ringColor: '#c0392b' })).getPropertyValue('--atlas-turn-color')).toBe('#c0392b');
    expect(style(renderCard({})).getPropertyValue('--atlas-turn-color')).toBe('');
  });

  it('marks its card while its token is selected on the map', () => {
    const selected = (): boolean => renderCard({}).querySelector('.atlas-initiative-card')!.classList.contains('atlas-initiative-card--selected');
    expect(selected()).toBe(false);
    state.selectedIds = ['t1'];
    expect(selected()).toBe(true);
    state.selectedIds = [];
  });

  it('keeps the icon for an entry without art', () => {
    const card = renderCard({}, { ...entry, imagePath: '' });

    expect(card.querySelector('.atlas-token-portrait')).toBeNull();
    expect(card.querySelector('.atlas-initiative-card__avatar svg')).not.toBeNull();
  });

  it('numbers a token among the look-alikes on its own level, as the map does', () => {
    state.levels = [
      { id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 }, background: null },
      { id: 'upper', name: 'Upper', elevation: { bottom: 10, top: 20 }, background: null },
    ];
    const twin = (level: string): Record<string, unknown> => ({ t2: { id: 't2', kind: 'character', name: 'Troll', imagePath: 'tokens/troll.webp', x: 0, y: 0, instanceNumber: 2, level } });
    const badge = (): string | null | undefined => {
      const card = render(
        <InitiativeCard entry={entry} isHoveredForPreview={false}
          onContextMenu={vi.fn()} onHover={vi.fn()} />,
      ).container;
      return card.querySelector('.atlas-initiative-card__instance-badge')?.textContent;
    };
    const troll = { id: 't1', kind: 'character', name: 'Troll', imagePath: 'tokens/troll.webp', x: 0, y: 0, instanceNumber: 1 };

    state.objects.tokens = { t1: troll, ...twin('upper') };
    expect(badge()).toBeUndefined();
    state.objects.tokens = { t1: troll, ...twin('ground') };
    expect(badge()).toBe('1');
    state.levels = undefined;
  });
});
