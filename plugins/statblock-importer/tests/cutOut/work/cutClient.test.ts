import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUT_HANG_MS, CUT_IDLE_MS, CutClient, type CutWorkerLike } from '../../../src/cutOut/work/CutClient';
import type { CutAnswer, CutAnswerMessage, CutRequest, CutRequestMessage } from '../../../src/cutOut/work/cutProtocol';

class FakeWorker implements CutWorkerLike {
  readonly asked: CutRequestMessage[] = [];
  terminated = false;
  private readonly messages: ((event: MessageEvent<CutAnswerMessage>) => void)[] = [];
  private readonly errors: ((event: ErrorEvent) => void)[] = [];
  postMessage(message: CutRequestMessage): void { this.asked.push(message); }
  addEventListener(type: 'message' | 'error', listener: never): void { (type === 'message' ? this.messages : this.errors).push(listener); }
  terminate(): void { this.terminated = true; }
  answer(id: number, answer: CutAnswer): void { for (const listener of this.messages) listener({ data: { id, answer } } as MessageEvent<CutAnswerMessage>); }
  crash(message: string): void { for (const listener of this.errors) listener({ message } as ErrorEvent); }
}

const REQUEST: CutRequest = { key: 'a', strokes: [], wish: { kind: 'figure' } };

describe('the figure cutter\'s client', () => {
  let workers: FakeWorker[];
  let client: CutClient;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    workers = [];
    client = new CutClient(() => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    });
  });
  afterEach(() => {
    client.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts its worker with the first cut and gives each question its own answer', async () => {
    expect(workers).toHaveLength(0);
    const [first, second] = [client.ask(REQUEST), client.ask({ ...REQUEST, key: 'b' })];
    const [worker] = workers as [FakeWorker];
    worker.answer(worker.asked[1]!.id, { kind: 'gone' });
    worker.answer(worker.asked[0]!.id, { kind: 'figure', figure: null });
    expect(await Promise.all([first, second])).toEqual([{ kind: 'figure', figure: null }, { kind: 'gone' }]);
    expect(workers).toHaveLength(1);
  });

  it('lets the worker go once nothing was cut for a while, and starts another for the next cut', async () => {
    const cut = client.ask(REQUEST);
    workers[0]!.answer(1, { kind: 'gone' });
    await cut;
    vi.advanceTimersByTime(CUT_IDLE_MS - 1);
    expect(workers[0]!.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(workers[0]!.terminated).toBe(true);
    const life = client.life;
    void client.ask(REQUEST).catch(() => undefined);
    expect(workers).toHaveLength(2);
    expect(client.life).toBe(life + 1);
  });

  it('tells of a cut that hangs or crashes, and goes on with a new worker', async () => {
    const hung = expect(client.ask(REQUEST)).rejects.toThrow('gave no answer');
    vi.advanceTimersByTime(CUT_HANG_MS);
    await hung;
    const crashed = expect(client.ask(REQUEST)).rejects.toThrow('out of memory');
    workers[1]!.crash('out of memory');
    await crashed;
    const next = client.ask(REQUEST);
    workers[2]!.answer(3, { kind: 'gone' });
    expect(await next).toEqual({ kind: 'gone' });
  });

  it('tells a failed cut alone, and takes none once it is closed', async () => {
    const failed = expect(client.ask(REQUEST)).rejects.toThrow('No drawing surface');
    workers[0]!.answer(1, { kind: 'failed', message: 'No drawing surface' });
    await failed;
    expect(workers[0]!.terminated).toBe(false);
    client.dispose();
    expect(workers[0]!.terminated).toBe(true);
    await expect(client.ask(REQUEST)).rejects.toThrow('closed');
  });

  it('stays idle for ten minutes with nothing running, wakes once on return, and resets after a real cut', async () => {
    client.warm();
    expect(workers).toHaveLength(1);
    expect(client.needsWake()).toBe(false);
    workers[0]!.answer(1, { kind: 'warmed' });
    await Promise.resolve();

    // After 90 s the worker goes; for the next 10 minutes nothing runs or spawns.
    vi.advanceTimersByTime(CUT_IDLE_MS);
    expect(workers[0]!.terminated).toBe(true);
    expect(client.needsWake()).toBe(true);
    vi.advanceTimersByTime(600_000);
    expect(workers).toHaveLength(1);

    // First pointer return wakes the worker once.
    client.wake();
    expect(workers).toHaveLength(2);
    expect(client.needsWake()).toBe(false);
    workers[1]!.answer(2, { kind: 'warmed' });
    await Promise.resolve();

    // If nothing is cut, the worker goes again after 90 s and further wakes do not thrash it.
    vi.advanceTimersByTime(CUT_IDLE_MS);
    expect(workers[1]!.terminated).toBe(true);
    expect(client.needsWake()).toBe(false);
    client.wake();
    expect(workers).toHaveLength(2);

    // Once a real cut runs and goes idle, wake is armed again for the next return.
    const cut = client.ask(REQUEST);
    workers[2]!.answer(3, { kind: 'gone' });
    await cut;
    vi.advanceTimersByTime(CUT_IDLE_MS);
    expect(workers[2]!.terminated).toBe(true);
    expect(client.needsWake()).toBe(true);
    client.wake();
    expect(workers).toHaveLength(4);
  });

  it('times out a hung question per question even while other questions keep flowing', async () => {
    const hung = client.ask(REQUEST);
    const hungCheck = expect(hung).rejects.toThrow('gave no answer');
    vi.advanceTimersByTime(CUT_HANG_MS - 15_000);
    // Another question arrives and completes before the first question's deadline.
    const other = client.ask({ ...REQUEST, key: 'b' });
    workers[0]!.answer(2, { kind: 'gone' });
    await expect(other).resolves.toEqual({ kind: 'gone' });
    // Only 15 s remain on the first question's original 60 s budget; it must not be postponed.
    vi.advanceTimersByTime(15_000);
    await hungCheck;
    expect(workers[0]!.terminated).toBe(true);
  });
});
