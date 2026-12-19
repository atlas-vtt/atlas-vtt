// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderPopover } from '../mocks/lightPopoverHarness';
import { genericLight } from '../mocks/lights';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(cleanup);

/** The popover of the torch with the torch, the lantern and a candle selected. */
function renderSelected(): ReturnType<typeof renderPopover> & { candle: string } {
  const rendered = renderPopover(false);
  const { store, torch, lantern } = rendered;
  let candle = '';
  act(() => {
    candle = store.getState().addObject('lights', { x: 500, y: 500, emission: { ...genericLight('candle'), kind: 'candle' } });
    store.getState().setSelection([torch, lantern, candle]);
    store.getState().openLightPopover(torch);
  });
  return { ...rendered, candle };
}

describe('the light popover on one of several selected lights', () => {
  it('names how many lights it edits and shows the light it was opened on', () => {
    renderSelected();
    const dialog = screen.getByRole('dialog', { name: '3 lights' });
    expect(dialog.textContent).toContain('3 lights');
    expect((screen.getByLabelText('Dim') as HTMLInputElement).value).toBe('40');
  });

  it('changes only the colour of every selected light, each keeping its ranges, and one undo takes it all back', () => {
    const { light, lantern, candle, steps, undo } = renderSelected();
    const before = [light(), light(lantern), light(candle)].map((one) => one.emission);
    const stepsBefore = steps();
    fireEvent.click(screen.getByRole('button', { name: 'Arcane blue' }));
    const after = [light(), light(lantern), light(candle)].map((one) => one.emission);
    const blue = after[0]!.color;
    expect(blue).not.toBe(before[0]!.color);
    after.forEach((emission, index) => {
      expect(emission).toEqual({ ...before[index], color: blue });
    });
    expect(steps()).toBe(stepsBefore + 1);
    undo();
    expect([light(), light(lantern), light(candle)].map((one) => one.emission)).toEqual(before);
  });

  it('makes every selected light the preset picked, also where the light it was opened on already shares some of its values', () => {
    const { light, lantern, candle, steps } = renderSelected();
    const stepsBefore = steps();
    fireEvent.click(screen.getByRole('button', { name: 'Lantern' }));
    for (const id of [undefined, lantern, candle]) expect(light(id).emission).toEqual(genericLight('lantern'));
    fireEvent.click(screen.getByRole('button', { name: 'Torch' }));
    fireEvent.click(screen.getByRole('button', { name: 'Torch' }));
    for (const id of [undefined, lantern, candle]) expect(light(id).emission).toEqual(genericLight('torch'));
    expect(steps()).toBe(stepsBefore + 3);
  });

  it('gives every selected light a colour the light it was opened on already has', () => {
    const { light, lantern, candle } = renderSelected();
    const torchColour = light().emission.color;
    expect(torchColour).toBe('#ff9a3c');
    fireEvent.click(screen.getByRole('button', { name: 'Torch orange' }));
    expect(light(lantern).emission).toEqual({ ...genericLight('lantern'), color: torchColour });
    expect(light(candle).emission).toEqual({ ...genericLight('candle'), color: torchColour });
  });

  it('pushes a light\'s dim range out with a bright range typed past it, as the one light\'s fields do', () => {
    const { light, lantern, candle } = renderSelected();
    const bright = screen.getByLabelText('Bright') as HTMLInputElement;
    fireEvent.change(bright, { target: { value: '45' } });
    fireEvent.keyDown(bright, { key: 'Enter' });
    expect(light().emission).toMatchObject({ bright: 45, dim: 45 });
    expect(light(lantern).emission).toMatchObject({ bright: 45, dim: 60 });
    expect(light(candle).emission).toMatchObject({ bright: 45, dim: 45 });
  });

  it('switches every selected light off and deletes them all, each as one undo step', () => {
    const { store, light, torch, lantern, candle, steps, undo } = renderSelected();
    const stepsBefore = steps();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect([light(), light(lantern), light(candle)].map((one) => one.hidden)).toEqual([true, true, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(store.getState().objects.lights).toEqual({});
    expect(steps()).toBe(stepsBefore + 2);
    undo();
    expect(Object.keys(store.getState().objects.lights).sort()).toEqual([torch, lantern, candle].sort());
  });

  it('edits a light opened outside the selection alone', () => {
    const { store, light, torch, lantern, candle } = renderSelected();
    const lanternColour = light(lantern).emission.color;
    act(() => {
      store.getState().setSelection([lantern, candle]);
      store.getState().openLightPopover(torch);
    });
    expect(screen.getByRole('dialog', { name: 'Light' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Arcane blue' }));
    expect(light(lantern).emission.color).toBe(lanternColour);
    expect(light().emission.color).not.toBe(lanternColour);
  });
});
