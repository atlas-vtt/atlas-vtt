// @vitest-environment jsdom
import '../../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { watchInput } from '../../../src/app/packages/components/primitives/lastInput';
import { hudLayout } from '../../../src/app/pixi/token-renderer/hud/hudLayout';
import { FINGER_STEPPER_SIZE, PANEL } from '../../../src/app/pixi/token-renderer/hud/panelSize';
import type { ResourceSlot } from '../../../src/app/pixi/token-renderer/resources/ResourceStack';
import { stepperLayout, type StepperLayout } from '../../../src/app/pixi/token-renderer/resources/stepperLayout';
import { wheelSlot } from '../../../src/app/pixi/token-renderer/resources/wheelGeometry';
import { SELECTED_TOKEN_UI_SCREEN_SCALE } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { HandleHitArea } from '../../../src/app/pixi/utils/handleHitArea';
import { emptyViewRoot } from '../../../src/app/platform/viewRoot';

function use(kind: 'mouse' | 'touch'): void {
  const event = new Event('pointerdown', { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: kind });
  document.body.dispatchEvent(event);
}

let stopWatching: () => void = () => undefined;
beforeEach(() => {
  stopWatching = watchInput(document);
  use('mouse');
});
afterEach(() => {
  use('mouse');
  stopWatching();
});

describe('a handle on a token\'s ring', () => {
  /** A token 80 px across on screen with handles of radius 10 on its ring, at the right and at the top. */
  function token(radius = 40): { right: Container; top: Container; hits: (handle: Container, x: number, y: number) => boolean } {
    const group = new Container();
    const make = (x: number, y: number): Container => {
      const handle = new Container({ label: 'tokenHandle' });
      handle.position.set(x, y);
      handle.hitArea = new HandleHitArea(handle, 10, 'tokenHandle');
      group.addChild(handle);
      return handle;
    };
    const right = make(radius, 0);
    const top = make(0, -radius);
    group.updateLocalTransform();
    for (const handle of [right, top]) {
      handle.updateLocalTransform();
      handle.worldTransform.copyFrom(handle.localTransform);
    }
    // A point of the token's own space, asked of a handle in the handle's
    const hits = (handle: Container, x: number, y: number): boolean => handle.hitArea!.contains(x - handle.x, y - handle.y);
    return { right, top, hits };
  }

  it('takes a mouse only where it is drawn', () => {
    const { right, hits } = token();
    expect(hits(right, 49, 0)).toBe(true);
    expect(hits(right, 52, 0)).toBe(false);
    expect(hits(right, 28, 0)).toBe(false);
  });

  it('takes a finger 22 px from its middle outside the token, and inside it only as far as the token\'s middle is farther', () => {
    const { right, hits } = token();
    use('touch');
    expect(hits(right, 61, 0)).toBe(true);
    expect(hits(right, 63, 0)).toBe(false);
    // Inside the token: 19 px from the handle, 21 from the token's middle
    expect(hits(right, 21, 0)).toBe(true);
    // 21 px from the handle, 19 from the middle: clearly on the token
    expect(hits(right, 19, 0)).toBe(false);
  });

  it('leaves a smaller token its middle: the handle\'s wider reach ends halfway to it', () => {
    const { right, hits } = token(30);
    use('touch');
    // 13 px from the handle's middle, 17 from the token's
    expect(hits(right, 17, 0)).toBe(true);
    // 17 px from the handle's middle, within a finger's reach of it, yet 13 from the token's
    expect(hits(right, 13, 0)).toBe(false);
    // What is drawn is the handle's, whatever lies under it
    expect(hits(token(16).right, 7, 0)).toBe(true);
  });

  it('gives a finger between two handles of a small token the nearer one', () => {
    const { right, top, hits } = token(16);
    use('touch');
    // On the ring between the two, a little nearer the right one
    expect(hits(right, 13, -9)).toBe(true);
    expect(hits(top, 13, -9)).toBe(false);
    expect(hits(top, 9, -13)).toBe(true);
    expect(hits(right, 9, -13)).toBe(false);
  });
});

describe('where the +/- buttons stand', () => {
  /** Two bars and the panel they lie on, as `finger` or a mouse has them. */
  function panelOf(finger: boolean): { slots: ResourceSlot[]; panel: Box } {
    const { barTops, panel } = hudLayout({ bars: 2, named: false, restingName: 0, panel: 1, buttons: 1, scale: 1, restingScale: 1, finger, clearance: PANEL.clearance, above: null, tuck: 0 });
    const { x, y, width, height } = panel!;
    return {
      slots: barTops.map((top, index) => ({ key: `bar-${index}`, kind: 'bar', left: -PANEL.barWidth / 2, top, width: PANEL.barWidth, height: PANEL.row })),
      panel: { left: x, top: y, right: x + width, bottom: y + height },
    };
  }
  interface Box { left: number; top: number; right: number; bottom: number }
  const boxes = ({ size, minusX, minusY, plusX, plusY }: StepperLayout): Box[] =>
    [[minusX, minusY], [plusX, plusY]].map(([x, y]) => ({ left: x! - size / 2, top: y! - size / 2, right: x! + size / 2, bottom: y! + size / 2 }));
  const slotBox = (slot: ResourceSlot): Box => ({ left: slot.left, top: slot.top, right: slot.left + slot.width, bottom: slot.top + slot.height });
  const meet = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it.each([false, true])('is at both ends of its bar, level with it, on the panel and off each other (finger: %s)', (finger) => {
    const { slots, panel } = panelOf(finger);
    const all = slots.flatMap((slot) => {
      const layout = stepperLayout(slot, finger);
      expect(layout.minusX).toBe(-layout.plusX);
      expect(layout.minusY).toBeCloseTo(slot.top + slot.height / 2);
      expect(layout.plusY).toBe(layout.minusY);
      return boxes(layout);
    });
    for (const box of all) {
      for (const slot of slots) expect(meet(box, slotBox(slot))).toBe(false);
      expect(box.left).toBeGreaterThan(panel.left);
      expect(box.right).toBeLessThan(panel.right);
      expect(box.top).toBeGreaterThan(panel.top);
      expect(box.bottom).toBeLessThan(panel.bottom);
    }
    all.forEach((box, i) => all.forEach((other, j) => { if (i < j) expect(meet(box, other)).toBe(false); }));
  });

  it('is a finger\'s size for a finger: 45 px on screen at a selected token\'s least scale', () => {
    expect(FINGER_STEPPER_SIZE * SELECTED_TOKEN_UI_SCREEN_SCALE).toBeGreaterThanOrEqual(44);
    expect(stepperLayout(panelOf(true).slots[0]!, true).size).toBe(FINGER_STEPPER_SIZE);
  });

  it('has a mouse\'s + above its - on the outer side of either wheel, clear of it', () => {
    for (const slot of [wheelSlot('right', 2), wheelSlot('left', 4)]) {
      const layout = stepperLayout(slot, false);
      const outward = slot.kind === 'wheel-left' ? -1 : 1;
      expect(layout.plusX).toBe(layout.minusX);
      expect(Math.sign(layout.plusX - (slot.left + slot.width / 2))).toBe(outward);
      expect(layout.plusY).toBeLessThan(layout.minusY);
      const [minus, plus] = boxes(layout) as [Box, Box];
      expect(meet(minus, plus)).toBe(false);
      for (const box of [minus, plus]) expect(meet(box, slotBox(slot))).toBe(false);
    }
  });
});

describe('the leaf a view takes over', () => {
  function leaf(): HTMLElement {
    const root = document.body.createDiv();
    root.createDiv({ cls: 'view-header' });
    root.createDiv({ cls: 'view-content' });
    root.createEl('canvas');
    return root;
  }

  it('is emptied whole on desktop, Obsidian\'s header with it', () => {
    const root = leaf();
    emptyViewRoot(root, false);
    expect(root.children).toHaveLength(0);
    root.remove();
  });

  it('keeps Obsidian\'s header on mobile and nothing else', () => {
    const root = leaf();
    emptyViewRoot(root, true);
    expect(Array.from(root.children).map((child) => child.className)).toEqual(['view-header']);
    // Opened again, the header is still the one Obsidian made
    root.createDiv({ cls: 'atlas-react-ui-container' });
    emptyViewRoot(root, true);
    expect(Array.from(root.children).map((child) => child.className)).toEqual(['view-header']);
    root.remove();
  });
});
