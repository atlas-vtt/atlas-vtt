import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { face, nextFrame, stage } from '../support/flightStage';

/**
 * A book closed while it flies in from Atlas's Books tab, in the real panel layer, frame by frame: the cover stops
 * where the close found it and fades out there, and the panel's frame neither moves nor shows more than it did.
 */

type Seen = { face: number[] | null; faceOpacity: number; frame: number[] | null; frameOpacity: number };
const rect = (element: Element | null): number[] | null => {
  if (!element) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left, top, width, height];
};
const moved = (a: number[], b: number[]): boolean => a.some((value, index) => Math.abs(value - b[index]!) > 0.5);

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

it('stops the cover where a close finds it mid-flight, fades it out there, and the panel never shows more', async () => {
  const at = stage({ x: 620, y: 90, width: 800, height: 820 });
  await at.pictures.decode(at.covers.light, document);
  const { left, top, width, height } = at.cards[1]!.getBoundingClientRect();
  const handle = at.layer.open(at.book('light', at.covers.light), { x: left, y: top, width, height });
  // Read anew each frame: the page, mounted once the flight's first frame is drawn, is laid out on the cover's way,
  // and the flight turns toward it, played anew on the same time.
  const moving = (): Animation | undefined => face()?.getAnimations()[0];
  if (!moving()) throw new Error('no flight');
  const duration = Number(moving()?.effect?.getTiming().duration);
  for (let frames = 0; frames < 60 && Number(moving()?.currentTime) < duration * 0.4; frames++) await nextFrame();
  handle.close();
  const seen: Seen[] = [];
  for (let frames = 0; frames < 30; frames++) {
    await nextFrame();
    const frame = document.querySelector('.asi-panel');
    seen.push({ face: rect(face()), faceOpacity: face() ? Number(getComputedStyle(face()!).opacity) : 0, frame: rect(frame), frameOpacity: frame ? Number(getComputedStyle(frame).opacity) : 0 });
  }
  const first = seen[0]!;
  expect(first.face, 'the cover is there as the close comes').not.toBeNull();
  const faceMoved = seen.filter((each) => each.face && moved(each.face, first.face!));
  expect(faceMoved, `the cover moved after the close from ${JSON.stringify(first.face)}`).toEqual([]);
  const frameMoved = seen.filter((each) => each.frame && first.frame && moved(each.frame, first.frame));
  expect(frameMoved, `the panel moved after the close from ${JSON.stringify(first.frame)}`).toEqual([]);
  const brighter = seen.slice(1).filter((each, index) => each.frameOpacity > seen[index]!.frameOpacity + 0.01 || each.faceOpacity > seen[index]!.faceOpacity + 0.01);
  expect(brighter, 'a frame after the close where the cover or the panel shows more than before').toEqual([]);
  expect(seen.at(-1)!.face, 'the cover is gone').toBeNull();
  expect(seen.at(-1)!.frame, 'the panel is gone').toBeNull();
});
