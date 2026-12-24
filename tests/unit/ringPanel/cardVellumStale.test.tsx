// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { forgetQuickVellums, useCardVellum, VELLUM_REST_MS, type CardLook } from '../../../src/app/ringPanel/vellum/cardVellum';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { Vellum } from '../../../src/app/tokenLooks/lookTypes';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';

// Each quick vellum waits until the test lets it go, so a newer one can come back before an older one.
const jobs = vi.hoisted(() => ({ waiting: [] as { scale: number; done: (url: Blob) => void }[] }));
vi.mock('../../../src/app/ringPanel/vellum/makeVellum', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/ringPanel/vellum/makeVellum')>(),
  vellumPicture: (order: { shown: { art: { scale: number } } }) => new Promise((resolve) => {
    jobs.waiting.push({ scale: order.shown.art.scale, done: (picture) => resolve({ picture, clear: 0.4 }) });
  }),
}));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  readArtSurface: async () => ({ surface: 'see-through', copy: new Blob(), masks: { size: { width: 1, height: 1 }, alpha: { width: 1, height: 1, alpha: new Uint8Array([0]) }, cut: null } }),
}));
let made = 0;
URL.createObjectURL = vi.fn(() => `blob:vellum-${++made}`);
URL.revokeObjectURL = vi.fn();
// jsdom decodes no pictures: each is ready at once, but for the test that holds one back.
const decode = vi.fn(() => Promise.resolve());
HTMLImageElement.prototype.decode = decode;

afterEach(() => {
  cleanup();
  forgetQuickVellums();
  jobs.waiting.length = 0;
});

const figure = (scale: number, art = 'blob:art'): CardLook => ({
  look: { shown: { ...resolveShownLook({}, null, IRON_RING_ID, shownBuiltInRing), art: { picture: { kind: 'vault', path: art }, scale, x: 0, y: 0 } }, pictureUrl: () => null },
  art,
});
const source = { key: 'stale-art', load: async () => ({ still: new Blob(['art']), moving: false }) };

function Probe({ scale, vellum = true, art }: { scale: number; vellum?: Vellum | null; art?: string }): React.JSX.Element {
  const { look } = useCardVellum(figure(scale, art), vellum === null ? null : { vellum, auto: vellum === true }, 'Imp', source);
  const background = look.shown.background;
  return <output data-testid="vellum">{background?.kind === 'picture' && background.picture.kind === 'vault' ? background.picture.path : 'none'}</output>;
}

const shown = (): string => screen.getByTestId('vellum').textContent ?? '';
const settle = (ms = 0): Promise<void> => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

it('shows the first quick vellum at once, keeps it while the hand moves, and never lets an older job overwrite a newer choice', async () => {
  const { rerender } = render(<Probe scale={1} />);
  await settle(20);
  expect(jobs.waiting.map((job) => job.scale)).toEqual([1]);
  await act(async () => jobs.waiting[0]!.done(new Blob(['one'])));
  await settle();
  expect(shown()).toBe('blob:vellum-1');

  // Two changes while the hand moves: nothing is painted until it rests, and the first vellum stays meanwhile.
  rerender(<Probe scale={1.2} />);
  rerender(<Probe scale={1.4} />);
  await settle(VELLUM_REST_MS / 2);
  expect(jobs.waiting).toHaveLength(1);
  expect(shown()).toBe('blob:vellum-1');
  await settle(VELLUM_REST_MS);
  expect(jobs.waiting.map((job) => job.scale)).toEqual([1, 1.4]);

  // A further change paints again; the job for 1.4 comes back after it and is dropped.
  rerender(<Probe scale={1.6} />);
  await settle(VELLUM_REST_MS + 20);
  expect(jobs.waiting.map((job) => job.scale)).toEqual([1, 1.4, 1.6]);
  await act(async () => jobs.waiting[2]!.done(new Blob(['newest'])));
  await settle();
  const newest = shown();
  await act(async () => jobs.waiting[1]!.done(new Blob(['older'])));
  await settle();
  expect(shown()).toBe(newest);
  expect(newest).not.toBe('blob:vellum-1');
});

it('keeps the vellum it shows until one in a newly chosen colour is painted, which starts at once', async () => {
  const { rerender } = render(<Probe scale={1} />);
  await settle(20);
  await act(async () => jobs.waiting[0]!.done(new Blob(['own colour'])));
  await settle();
  const before = shown();
  expect(before).toMatch(/^blob:/);

  rerender(<Probe scale={1} vellum="#c4a064" />);
  expect(shown()).toBe(before);
  await settle();
  expect(jobs.waiting).toHaveLength(2);
  expect(shown()).toBe(before);
  await act(async () => jobs.waiting[1]!.done(new Blob(['ochre'])));
  await settle();
  expect(shown()).toMatch(/^blob:/);
  expect(shown()).not.toBe(before);
});

it('never shows the vellum of the art before behind new art', async () => {
  const { rerender } = render(<Probe scale={1} />);
  await settle(20);
  await act(async () => jobs.waiting[0]!.done(new Blob(['first art'])));
  await settle();
  expect(shown()).toMatch(/^blob:/);
  rerender(<Probe scale={1} art="blob:other-art" />);
  expect(shown()).toBe('none');
});

it('shows none after None until the next colour is painted, not the vellum from before None', async () => {
  const { rerender } = render(<Probe scale={1} />);
  await settle(20);
  await act(async () => jobs.waiting[0]!.done(new Blob(['own colour'])));
  await settle();
  rerender(<Probe scale={1} vellum={null} />);
  await settle();
  rerender(<Probe scale={1} vellum="#c4a064" />);
  await settle();
  expect(shown()).toBe('none');
});

it('switches to a new vellum only once its picture is decoded', async () => {
  const { rerender } = render(<Probe scale={1} />);
  await settle(20);
  await act(async () => jobs.waiting[0]!.done(new Blob(['own colour'])));
  await settle();
  const before = shown();
  let decoded = (): void => undefined;
  decode.mockImplementationOnce(() => new Promise<void>((resolve) => { decoded = resolve; }));
  rerender(<Probe scale={1} vellum="#c4a064" />);
  await settle();
  await act(async () => jobs.waiting[1]!.done(new Blob(['ochre'])));
  await settle();
  expect(shown()).toBe(before);
  await act(async () => decoded());
  await settle();
  expect(shown()).not.toBe(before);
  expect(shown()).toMatch(/^blob:/);
});
