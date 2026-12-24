// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { libraryRig, type LibraryRig } from '../../helpers/libraryRig';

let rig: LibraryRig;
let host: HTMLElement;

beforeEach(async () => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  rig = await libraryRig({ local: { music: '/m' } });
  rig.locations.music.addFile('a.mp3');
  host = document.body.createDiv();
  rig.mount(host);
  await waitFor(() => expect(host.querySelector('[role="gridcell"] .atlas-sound-lib__more')).not.toBeNull());
});

afterEach(() => {
  rig.unmount();
  cleanup();
  host.remove();
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
});

const loudness = (): HTMLElement | undefined =>
  [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.startsWith('Loudness'));
const stepper = (): HTMLElement | null => document.body.querySelector<HTMLElement>('.atlas-ctx-stepper');
const storedTrim = (): number | undefined => rig.records.all()[0]?.trimDb;

describe('a track\'s Loudness in its menu', () => {
  it('steps on with every press while the menu stays open, and shows the loudness as it stands', async () => {
    fireEvent.click(host.querySelector<HTMLElement>('[role="gridcell"] .atlas-sound-lib__more')!);
    await waitFor(() => expect(loudness()).toBeDefined());
    fireEvent.click(loudness()!);
    await waitFor(() => expect(stepper()).not.toBeNull());
    for (const db of [1, 2, 3]) {
      await act(async () => {
        fireEvent.click(stepper()!.querySelectorAll('button')[1]!);
      });
      await waitFor(() => expect(storedTrim()).toBe(db));
      expect(stepper()!.querySelector('.atlas-ctx-stepper__value')?.textContent).toBe(`+${db} dB`);
    }
    fireEvent.click(stepper()!.querySelectorAll('button')[0]!);
    await waitFor(() => expect(storedTrim()).toBe(2));
  });
});
