import { Container, type Ticker } from 'pixi.js';
import type { StoreApi } from 'zustand';
import type { MeasurementSettings } from '../../../grid/measurementFormat';
import type { ResourceDefinition } from '../../../resources/resourceTypes';
import type { ViewAtlasState } from '../../../storeFactory';
import type { BaseToken, Character } from '../../../types';
import type { ConditionDefinition } from '../../../types/collectionSettingsTypes';
import { TokenUIRenderer } from '../../TokenUIRenderer';
import { MAP_LAYER_Z } from '../../mapLayerOrder';
import { destroyTree } from '../../utils/destroyTree';
import { HudRoom } from './HudRoom';
import type { PanelReach } from './panelSide';

/** What players may read of the tokens (`AtlasSettings.localPlayerView`); null for the GM, who may read all. */
export type PlayersMayRead = { readonly showTokenNameplates: boolean } | null;

/**
 * What a view says of itself and its tokens. It holds facts alone: how large its map is drawn, what a token
 * has, whose pointer it is. There is nothing here to choose a look by, and none may be added: every view
 * shows tokens alike because none of them can say how.
 */
export interface TokenHudView {
  readonly store: StoreApi<ViewAtlasState>;
  readonly ticker: Ticker | null;
  readonly doc?: Document;
  /** Screen pixels to a world unit. */
  zoom(): number;
  resources(tokenId: string): readonly ResourceDefinition[];
  conditions(tokenId: string): ConditionDefinition[];
  /** What the map measures in, for the tokens' heights; null where the view tells none. */
  measurement(): MeasurementSettings | null;
  /** The pointer is a finger. */
  finger(): boolean;
  /** Whether the view has no room for the panel of the token at `y` below it. */
  standsOver(y: number, reach: PanelReach): boolean;
  /** Hears of each token's HUD as it is made, for what else the view hangs on it (its controls). */
  made?(tokenId: string, ui: TokenUIRenderer): void;
}

interface Hud {
  readonly ui: TokenUIRenderer;
  x: number;
  y: number;
}

/**
 * The names, bars, gauges, conditions and heights of a view's tokens. The GM's map, the players' window and
 * the online players' page each have one, and nothing else in Atlas draws a token's HUD (lint:
 * `atlas/token-hud-layer`), so whatever is decided about it, here or in what this draws with, holds in all of them.
 */
export class TokenHudLayer {
  private readonly huds = new Map<string, Hud>();
  /** Each token's place in the pile, also before it has a HUD. */
  private readonly piled = new Map<string, number>();
  private readonly room = new HudRoom(() => [...this.huds].flatMap(([tokenId, hud]) => (this.unseen.has(tokenId) ? [] : [{ ...hud, place: this.piled.get(tokenId) ?? 0 }])));
  /** The token the pointer is on, and whether with the key held. */
  private pointed: { readonly tokenId: string; readonly withModifier: boolean } | null = null;
  /** The tokens the viewer does not see, also before they have a HUD. */
  private readonly unseen = new Set<string>();
  /**
   * Where the HUD of a token being read lies while the pointer is on it: a view with buttons of its own over its
   * tokens puts this above them. In a view that does not, it stays with the others.
   */
  readonly front = new Container({ label: 'readTokenHud', isRenderGroup: true, sortableChildren: true, zIndex: MAP_LAYER_Z.readTokenHud, eventMode: 'none', interactiveChildren: false });

  constructor(readonly container: Container, private readonly view: TokenHudView) {
    container.sortableChildren = true;
  }

  /** The tokens that have a HUD here. */
  get ids(): string[] {
    return [...this.huds.keys()];
  }

  /** Each token's id with its HUD. */
  entries(): [string, TokenUIRenderer][] {
    return [...this.huds].map(([tokenId, { ui }]) => [tokenId, ui]);
  }

  /** A token's HUD, for the controls that work it; undefined for a token without. */
  of(tokenId: string): TokenUIRenderer | undefined {
    return this.huds.get(tokenId)?.ui;
  }

  /** Draws the HUD of `token`, whose art is `size` world units wide, as `players` may read it, or whole. */
  draw(token: BaseToken & Partial<Character>, size: number, players: PlayersMayRead): TokenUIRenderer {
    const { ui } = this.huds.get(token.id) ?? this.make(token.id);
    if (players ? ui.update(token, size, players) : ui.update(token, size)) this.room.changed();
    return ui;
  }

  /** A token is drawn at a place on the map. */
  place(tokenId: string, x: number, y: number): void {
    const hud = this.huds.get(tokenId);
    if (!hud) return;
    hud.ui.getContainer().position.set(x, y);
    if (hud.x === x && hud.y === y) return;
    hud.x = x;
    hud.y = y;
    this.room.changed();
  }

  /** The viewer sees a token, or does not: its HUD goes with it, however often it is drawn, and it makes nobody give way. */
  show(tokenId: string, shown: boolean): void {
    if (shown === !this.unseen.has(tokenId)) return;
    if (shown) this.unseen.delete(tokenId);
    else this.unseen.add(tokenId);
    this.of(tokenId)?.setHiddenWithToken(!shown);
    this.room.changed();
  }

  /** A token's place in the pile it lies in: the HUD of the one on top is on top. */
  pile(tokenId: string, place: number): void {
    if (this.piled.get(tokenId) === place) return;
    this.piled.set(tokenId, place);
    this.of(tokenId)?.setPilePlace(place);
    this.room.changed();
  }

  /** The pointer is on a token, or, with null, on none; `withModifier`: held with the key that asks for its statblock. */
  point(tokenId: string | null, withModifier = false): void {
    const before = this.pointed;
    if (before?.tokenId === (tokenId ?? undefined) && (before?.withModifier ?? false) === withModifier) return;
    this.pointed = tokenId === null ? null : { tokenId, withModifier };
    if (before && before.tokenId !== tokenId) this.of(before.tokenId)?.setHoverState(false);
    if (tokenId !== null) this.of(tokenId)?.setHoverState(true, withModifier);
  }

  /** The map is drawn at another size. */
  zoomed(): void {
    for (const { ui } of this.huds.values()) ui.refreshScale();
  }

  /** The tokens changed in a way that says who stands below whom. */
  settle(): void {
    this.room.changed();
  }

  remove(tokenId: string): void {
    this.piled.delete(tokenId);
    this.unseen.delete(tokenId);
    if (this.pointed?.tokenId === tokenId) this.pointed = null;
    const hud = this.huds.get(tokenId);
    if (!hud) return;
    this.huds.delete(tokenId);
    hud.ui.getContainer().removeFromParent();
    hud.ui.destroy();
    this.room.changed();
  }

  clear(): void {
    for (const tokenId of this.ids) this.remove(tokenId);
  }

  destroy(): void {
    this.clear();
    this.room.destroy();
    this.container.removeFromParent();
    destroyTree(this.container);
    destroyTree(this.front);
  }

  private make(tokenId: string): Hud {
    const { view } = this;
    const ui = new TokenUIRenderer(view.store, view.ticker, view.doc);
    const hud: Hud = { ui, x: 0, y: 0 };
    ui.resourceDefsProvider = () => view.resources(tokenId);
    ui.conditionDefsProvider = () => view.conditions(tokenId);
    ui.measurementProvider = () => view.measurement();
    ui.zoomProvider = () => view.zoom();
    ui.finger = () => view.finger();
    ui.standsOver = (reach) => view.standsOver(hud.y, reach);
    ui.onRead = (above) => {
      const container = ui.getContainer();
      // One the view has lent to a layer of its own is that layer's to place
      if (this.front.parent && (container.parent === this.container || container.parent === this.front)) (above ? this.front : this.container).addChild(container);
    };
    ui.setPilePlace(this.piled.get(tokenId) ?? 0);
    view.made?.(tokenId, ui);
    this.huds.set(tokenId, hud);
    this.container.addChild(ui.getContainer());
    ui.setHiddenWithToken(this.unseen.has(tokenId));
    if (this.pointed?.tokenId === tokenId) ui.setHoverState(true, this.pointed.withModifier);
    return hud;
  }
}
