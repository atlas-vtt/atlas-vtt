// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCardVellum, type CardLook } from '../../../src/app/ringPanel/vellum/cardVellum';
import { disposeVellumPictures } from '../../../src/app/ringPanel/vellum/disposeVellum';
import { KeptJobs } from '../../../src/app/ringPanel/vellum/keptJobs';
import { letGoOfUrl, useShownUrls } from '../../../src/app/ringPanel/vellum/shownUrls';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';

// Paints and readings wait until the test lets them go, and tell whether the card still wanted them.
const work = vi.hoisted(() => ({
  paints: [] as { art: string; signal?: AbortSignal; done: (ok: boolean) => void }[],
  reads: [] as { signal?: AbortSignal }[],
  alpha: 0,
  hold: false,
}));
vi.mock('../../../src/app/ringPanel/vellum/makeVellum', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/ringPanel/vellum/makeVellum')>(),
  vellumPicture: (order: { seed: string }, _size: unknown, signal?: AbortSignal) => new Promise((resolve, reject) => {
    work.paints.push({ art: order.seed, signal, done: (ok) => (ok ? resolve({ picture: new Blob([order.seed]), clear: 0.5 }) : reject(new Error('No workers'))) });
  }),
}));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  readArtSurface: (_still: Blob, _side: number, options: { signal?: AbortSignal }) => {
    work.reads.push({ signal: options.signal });
    const mask = { width: 1, height: 1, alpha: new Uint8Array([work.alpha]) };
    const read = { surface: 'see-through', copy: new Blob(), masks: { size: { width: 1, height: 1 }, alpha: mask, cut: null } };
    return work.hold ? new Promise(() => undefined) : Promise.resolve(read);
  },
}));
let made = 0;
const revoked = new Set<string>();

beforeEach(() => {
  work.paints = [];
  work.reads = [];
  work.alpha = 0;
  work.hold = false;
  URL.createObjectURL = vi.fn(() => `blob:vellum-${++made}`);
  URL.revokeObjectURL = vi.fn((url: string) => { revoked.add(url); });
});
afterEach(() => {
  cleanup();
  disposeVellumPictures();
  revoked.clear();
});

const figure = (art: string): CardLook => ({
  look: { shown: { ...resolveShownLook({}, null, IRON_RING_ID, shownBuiltInRing), art: { picture: { kind: 'vault', path: art }, scale: 1, x: 0, y: 0 } }, pictureUrl: () => null },
  art,
});

function Card({ art }: { art: string }): React.JSX.Element {
  const source = React.useMemo(() => ({ key: `read:${art}`, load: async () => ({ still: new Blob([art]), moving: false }) }), [art]);
  const { look } = useCardVellum(figure(art), { vellum: true, auto: true }, art, source);
  const background = look.shown.background;
  return <output data-testid="vellum">{background?.kind === 'picture' && background.picture.kind === 'vault' ? background.picture.path : 'none'}</output>;
}

const shown = (): string => screen.getByTestId('vellum').textContent ?? '';
const settle = (ms = 0): Promise<void> => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe('a card\'s quick vellum', () => {
  it('never shows the vellum of the picture it replaced, also where the new one cannot be painted', async () => {
    const { rerender } = render(<Card art="blob:goblin" />);
    await settle(20);
    await act(async () => work.paints[0]!.done(true));
    await settle();
    expect(shown()).toMatch(/^blob:vellum-/);
    rerender(<Card art="blob:orc" />);
    await settle(20);
    expect(shown()).toBe('none');
    await settle(400);
    await act(async () => work.paints.at(-1)!.done(false));
    await settle();
    expect(work.paints.at(-1)!.art).toBe('blob:orc');
    expect(shown()).toBe('none');
  });

  it('is none, and never painted, where the art covers the ring\'s opening', async () => {
    work.alpha = 255;
    render(<Card art="blob:wall" />);
    await settle(20);
    expect(work.reads).toHaveLength(1);
    expect(work.paints).toHaveLength(0);
    expect(shown()).toBe('none');
  });

  it('stops being read and painted once its card goes', async () => {
    work.hold = true;
    const reading = render(<Card art="blob:gone-before-read" />);
    await settle(20);
    reading.unmount();
    expect(work.reads[0]!.signal?.aborted).toBe(true);
    work.hold = false;
    const painting = render(<Card art="blob:gone-before-painted" />);
    await settle(20);
    painting.unmount();
    expect(work.paints[0]!.signal?.aborted).toBe(true);
  });

  it('leaves no picture behind once Atlas unloads', async () => {
    render(<Card art="blob:kept" />);
    await settle(20);
    await act(async () => work.paints[0]!.done(true));
    await settle();
    const url = shown();
    expect(revoked.has(url)).toBe(false);
    cleanup();
    disposeVellumPictures();
    expect(revoked.has(url)).toBe(true);
  });
});

describe('pictures kept for cards', () => {
  function Shows({ url }: { url: string }): null {
    useShownUrls(url);
    return null;
  }

  it('are never revoked while a card shows them, and once it no longer does', async () => {
    const jobs = new KeptJobs<string>(1, letGoOfUrl);
    await jobs.run('a', async () => 'blob:a');
    const card = render(<Shows url="blob:a" />);
    await jobs.run('b', async () => 'blob:b');
    expect(jobs.state('a')).toBeUndefined();
    expect(revoked.has('blob:a')).toBe(false);
    card.unmount();
    expect(revoked.has('blob:a')).toBe(true);
  });

  it('run once for all who ask, stop once none wants them, and run to the end for one who asked without a signal', async () => {
    const jobs = new KeptJobs<string>(10, () => undefined);
    const signals: AbortSignal[] = [];
    const start = (signal: AbortSignal): Promise<string> => { signals.push(signal); return new Promise(() => undefined); };
    const first = new AbortController();
    const second = new AbortController();
    void jobs.run('x', start, first.signal);
    void jobs.run('x', start, second.signal);
    expect(signals).toHaveLength(1);
    first.abort();
    expect(signals[0]!.aborted).toBe(false);
    second.abort();
    expect(signals[0]!.aborted).toBe(true);
    const wanted = new AbortController();
    void jobs.run('y', start, wanted.signal);
    void jobs.run('y', start);
    wanted.abort();
    expect(signals[1]!.aborted).toBe(false);
  });
});
