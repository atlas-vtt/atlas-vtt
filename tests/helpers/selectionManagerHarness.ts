import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { Container, Sprite, type FederatedPointerEvent } from 'pixi.js';
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { DEFAULT_DRAW_TOOL } from '../../src/app/annotations/annotationTypes';
import { SelectionManager, type AnnotationSelectionHost, type TokenFinder } from '../../src/app/pixi/SelectionManager';
import type { DrawingStroke, TextElement } from '../../src/app/types';

export type ScreenPoint = [number, number];

export interface SelectionHarness {
  store: { getState: () => { selectedIds: string[] }; setState: (patch: Record<string, unknown>) => void };
  /** How many selected things the canvas highlights now. */
  highlighted: () => number;
  /** Presses at `from`, moves through `via` to `to` and releases there. */
  drag: (from: ScreenPoint, to: ScreenPoint, via?: ScreenPoint[]) => void;
}

export interface SelectionScene {
  selectionMode?: 'box' | 'lasso';
  /** Token groups by id, as the token renderer hands them over. */
  tokens: Record<string, Container>;
  /** Token sizes in cells by id, on a 70 px grid; a token not named is medium. */
  tokenSizes?: Record<string, number>;
  drawings?: Record<string, DrawingStroke>;
  texts?: Record<string, TextElement>;
  /** The tool in hand; the select tool unless named. `'draw'` is the Draw tool, which draws no marquee. */
  tool?: 'select' | 'move' | 'draw';
  /** What the view's drawings and texts tell the selection; unset, nothing. */
  annotations?: AnnotationSelectionHost;
  /** The tokens the token renderer's index finds where a marquee or lasso reaches (`TokenFinder.tokensNear`); unset, every token. */
  near?: TokenFinder['tokensNear'];
}

/** A token group at (x, y) with art 70 px wide; the canvas shows it or hides it, as with the GM view switch off. */
export function tokenSprite(x: number, y: number, visible: boolean): Container {
  const group = new Container();
  const sprite = group.addChild(new Sprite());
  sprite.width = 70;
  sprite.height = 70;
  group.position.set(x, y);
  group.visible = visible;
  return group;
}

/** A pen stroke through `points`, 2 px wide. */
export function penStroke(id: string, points: Array<{ x: number; y: number }>): DrawingStroke {
  return { id, kind: 'drawing', timestamp: 0, type: 'pen', points, color: '#000000', width: 2, opacity: 1 };
}

/**
 * A `SelectionManager` with the select tool, on a viewport whose world
 * coordinates are its screen coordinates, over the given tokens and drawings.
 */
export function selectionHarness({ selectionMode = 'box', tokens, tokenSizes = {}, drawings = {}, texts = {}, tool = 'select', annotations, near }: SelectionScene): SelectionHarness {
  const viewport = Object.assign(new Container(), { toWorld: (point: { x: number; y: number }) => ({ x: point.x, y: point.y }) });
  const tokenRecords = Object.fromEntries(Object.keys(tokens).map((id) => [id, { id, size: tokenSizes[id] }]));
  const store = createStore(subscribeWithSelector(() => ({
    selectedIds: [] as string[],
    activeTool: tool,
    drawTool: { ...DEFAULT_DRAW_TOOL, mode: 'select' },
    selectionMode,
    grid: { size: 70 },
    objects: { tokens: tokenRecords, drawings, texts },
    setSelection(ids: string[]) { store.setState({ selectedIds: ids }); },
  })));
  const manager = new SelectionManager(viewport as never, () => tokens, store as never, new EventEmitter());
  manager.setTokenFinder({ hitTestTokens: () => null, tokensNear: near ?? ((): string[] => Object.keys(tokens)) });
  if (annotations) manager.setAnnotationHost(annotations);
  const event = ([x, y]: ScreenPoint): FederatedPointerEvent => ({ button: 0, global: { x, y }, stopPropagation: () => undefined }) as unknown as FederatedPointerEvent;
  const layer = manager.getPlayerViewLayers()[0]!.layer as Container;
  return {
    store: store as never,
    highlighted: () => layer.children.filter((child) => child.label === 'selectionHighlight').length,
    drag: (from, to, via = []) => {
      viewport.emit('pointerdown', event(from));
      for (const point of [...via, to]) viewport.emit('pointermove', event(point));
      viewport.emit('pointerup', event(to));
    },
  };
}
