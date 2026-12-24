// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteCounterWriter, type CounterWrite } from '../../../src/app/recovery/restWrites';
import { COALESCE_MS } from '../../../src/app/statblocks/notes/NoteFieldWriter';
import { TFile } from '../../mocks/obsidian';
import { noteHarness } from '../statblocks/notes/noteHarness';
import { FIELDS } from './restFixtures';

/** A rest is over once Obsidian reads what it wrote: the next one, which may change the same note for an ally, starts from there. */
describe('the counters a rest writes', () => {
  const NOTE = '---\nuses: 1\n---\n';
  const write = (base: number, next: number): CounterWrite[] => [{ field: FIELDS[0]!, base, next, patches: [{ op: 'set', path: ['uses'], base, next }] }];

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function lagging(): { app: ReturnType<typeof noteHarness>['app']; read: () => void } {
    const harness = noteHarness({ 'Mira.md': NOTE });
    const listeners: ((file: TFile) => void)[] = [];
    // Obsidian reads a written note a moment after the write is done
    harness.app.metadataCache.on = vi.fn((_name: string, listener: (file: TFile) => void) => (listeners.push(listener), listener)) as never;
    harness.app.metadataCache.offref = vi.fn((ref: unknown) => void listeners.splice(listeners.indexOf(ref as never), 1)) as never;
    return { app: harness.app, read: () => [...listeners].forEach((listener) => listener(new TFile('Mira.md'))) };
  }

  it('are written only once the note reads so', async () => {
    const { app, read } = lagging();
    let over = false;
    const written = noteCounterWriter(app, 'Mira.md')(write(1, 0)).then((problem) => {
      over = true;
      return problem;
    });
    await vi.advanceTimersByTimeAsync(COALESCE_MS + 50);
    expect(over).toBe(false);
    read();
    expect(await written).toBeNull();
  });

  it('hold no rest up for long, nor where nothing was written', async () => {
    const { app } = lagging();
    const slow = noteCounterWriter(app, 'Mira.md')(write(1, 0));
    await vi.advanceTimersByTimeAsync(COALESCE_MS + 1_100);
    expect(await slow).toBeNull();
    const stale = noteCounterWriter(app, 'Mira.md')(write(7, 6));
    await vi.advanceTimersByTimeAsync(COALESCE_MS + 10);
    expect(await stale).not.toBeNull();
  });
});
