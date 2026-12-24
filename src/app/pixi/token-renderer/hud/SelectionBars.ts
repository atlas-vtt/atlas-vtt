import { t } from '../../../i18n';
import { levelObjects } from '../../../levels/levelObjects';
import type { ResourceDefsProvider } from '../../../resources/resourceTypes';
import type { ViewAtlasStore } from '../../../storeFactory';
import { mapTokens } from '../../../tokens/offMap';
import type { TokenUIRenderer } from '../../TokenUIRenderer';

/** How far from the bar pressed its editor may open, in screen pixels: the eyes are there. */
const NEAR_PRESS = 260;

/**
 * The bars of several selected tokens, which change together: the resource under the pointer, or the
 * one being changed, is lit on every one of them, and a chip says what a press on it changes.
 */
export class SelectionBars {
  private hovered: string | null = null;
  private active: string | null = null;
  /** The token whose bar the pointer was last found on. */
  private under: string | null = null;

  constructor(private readonly store: ViewAtlasStore, private readonly uis: () => Readonly<Record<string, TokenUIRenderer>>, private readonly definitions: ResourceDefsProvider) {}

  /** The resource the pointer is on in a selection of two or more. */
  hover(key: string | null): void {
    if (this.hovered === key) return;
    this.hovered = key;
    this.mark();
  }

  /** The resource whose change for the selection is open; it stays lit until it closes. */
  setActive(key: string | null): void {
    this.active = key;
    this.mark();
  }

  /** The key of the resource one of `tokenIds` draws at `point` on the screen, or null. */
  at(tokenIds: readonly string[], point: { x: number; y: number }): string | null {
    for (const tokenId of tokenIds) {
      const key = this.uis()[tokenId]?.resourceAt(point);
      if (!key) continue;
      this.under = tokenId;
      return key;
    }
    return null;
  }

  /** Where the change is typed, on the screen: under the middle of the group, or, where that is far from the press, under the bars of the token pressed. */
  foot(): { x: number; y: number } | null {
    const pressed = this.under === null ? null : this.uis()[this.under]?.stackFoot() ?? null;
    if (!pressed) return null;
    const feet = this.store.getState().selectedIds.flatMap((id) => this.uis()[id]?.stackFoot() ?? []);
    const xs = feet.map(({ x }) => x);
    const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...feet.map(({ y }) => y)) };
    return Math.hypot(middle.x - pressed.x, middle.y - pressed.y) <= NEAR_PRESS ? middle : pressed;
  }

  /** Lights what is hovered or changed on the tokens selected now. */
  mark(): void {
    const { selectedIds } = this.store.getState();
    const lit = new Set(selectedIds.length > 1 ? selectedIds : []);
    const key = this.active ?? this.hovered;
    for (const [tokenId, ui] of Object.entries(this.uis())) {
      ui.markResource(lit.has(tokenId) ? key : null, this.active !== null);
      const said = key !== null && lit.has(tokenId) && tokenId === this.under && this.active === null ? this.hint(key, selectedIds) : null;
      ui.sayUnderBars(said);
    }
  }

  private hint(key: string, selectedIds: readonly string[]): { text: string; color: string } | null {
    const definition = this.definitions().find((candidate) => candidate.key === key);
    const tokens = mapTokens(levelObjects(this.store.getState()));
    const count = selectedIds.filter((id) => tokens[id]?.resources?.[key]).length;
    return definition ? { text: t('resource.changeSelection', { label: definition.name, count }), color: definition.color } : null;
  }
}
