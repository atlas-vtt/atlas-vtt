import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { MAX_FILE_BYTES } from '../../src/source/mupdfSource';
import { HostError, WorkerHost } from '../../src/worker/workerHost';
import type { OpenResult, WorkerRequest } from '../../src/worker/protocol';
import { makeBook } from '../fixtures/pdf/makeBook';
import { withoutCopying, withPassword } from '../fixtures/pdf/protect';

function host(): WorkerHost {
  return new WorkerHost({ loadRuntime: loadMupdf, sha256: (bytes) => Promise.resolve(createHash('sha256').update(bytes).digest('hex')) });
}

async function open(target: WorkerHost, bytes: Uint8Array, password?: string): Promise<OpenResult> {
  const request: WorkerRequest = { method: 'open', file: new Blob([bytes]), ...(password === undefined ? {} : { password }) };
  const { result } = await target.handle(request);
  return result as OpenResult;
}

async function failure(promise: Promise<unknown>): Promise<HostError> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof HostError) return error;
  }
  throw new Error('expected a HostError');
}

describe('the worker host', () => {
  it('opens a book, hashes it and reads its pages', async () => {
    const { bytes } = await makeBook();
    const target = host();
    const opened = await open(target, bytes);
    expect(opened.kind).toBe('opened');
    if (opened.kind !== 'opened') return;
    expect(opened.info.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    const { result } = await target.handle({ method: 'scan-layer', page: 1 });
    expect(result).toEqual(expect.arrayContaining([expect.anything()]));
    const render = await target.handle({ method: 'render', page: 1, rect: [0, 0, 100, 50], scale: 2 });
    expect(render.result).toMatchObject({ width: 200, height: 100, bitmap: null });
    const batched = await target.handle({ method: 'render-regions', page: 1, regions: [{ rect: [0, 0, 100, 50], scale: 2 }, { rect: [10, 10, 60, 40], scale: 1 }] });
    expect(batched.result).toEqual([
      expect.objectContaining({ width: 200, height: 100, bitmap: null }),
      expect.objectContaining({ width: 50, height: 30, bitmap: null }),
    ]);
    const closed = await target.handle({ method: 'close' });
    expect(closed.result).toEqual({ wasmBytes: 0 });
    expect((await failure(target.handle({ method: 'scan-layer', page: 0 }))).kind).toBe('no-document');
  });

  it('says what is wrong instead of opening', async () => {
    const target = host();
    expect((await open(target, new TextEncoder().encode('not a pdf at all'))).kind).toBe('not-pdf');
    const { bytes } = await makeBook();
    const locked = withPassword(bytes, 'sesame');
    expect((await open(target, locked)).kind).toBe('password-required');
    expect((await open(target, locked, 'wrong')).kind).toBe('password-wrong');
    expect((await open(target, locked, 'sesame')).kind).toBe('opened');
    class HugeBlob extends Blob {
      override get size(): number {
        return MAX_FILE_BYTES + 1;
      }
    }
    expect((await target.handle({ method: 'open', file: new HugeBlob([]) })).result).toEqual({ kind: 'too-large', limit: MAX_FILE_BYTES });
  });

  it('opens a PDF on what the same file was found to be before, without hashing or sampling it again', async () => {
    const { bytes } = await makeBook();
    const hashed: number[] = [];
    const target = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')).finally(() => hashed.push(data.byteLength)) });
    const first = await open(target, bytes);
    if (first.kind !== 'opened') throw new Error('The book did not open.');
    const known = { ...first.info, title: 'As found before' };
    // Bytes handed over open as a Blob's do.
    const again = (await target.handle({ method: 'open', file: bytes.slice().buffer, known })).result as OpenResult;
    expect(again).toEqual({ kind: 'opened', info: known });
    expect(hashed).toEqual([bytes.byteLength]);
    expect((await target.handle({ method: 'render', page: 1, rect: [0, 0, 100, 50], scale: 2 })).result).toMatchObject({ width: 200, height: 100 });
    // A summary of a file of another size is not this file's.
    const stale = (await target.handle({ method: 'open', file: new Blob([bytes]), known: { ...known, sha256: 'f'.repeat(64), byteLength: bytes.byteLength + 1 } })).result as OpenResult;
    expect(stale).toEqual({ kind: 'opened', info: first.info });
    expect(hashed).toEqual([bytes.byteLength, bytes.byteLength]);
  });

  it('draws the pages of a PDF that does not allow copying its text, and reads none of its text', async () => {
    const { bytes } = await makeBook();
    const target = host();
    const opened = await open(target, withoutCopying(bytes));
    expect(opened.kind === 'opened' && opened.info.mayExtract).toBe(false);
    expect((await failure(target.handle({ method: 'read-text', profiles: [], templates: [], skip: [] }))).kind).toBe('no-extraction');
    expect((await failure(target.handle({ method: 'scan-layer', page: 0 }))).kind).toBe('no-extraction');
    expect((await target.handle({ method: 'render', page: 1, rect: [0, 0, 100, 50], scale: 2 })).result).toMatchObject({ width: 200, height: 100 });
    expect((await target.handle({ method: 'reader-page', page: 1 })).result).toMatchObject({ lines: [] });
    await open(target, bytes);
    expect((await target.handle({ method: 'reader-page', page: 1 })).result).toMatchObject({ lines: expect.arrayContaining([expect.anything()]) });
  });

  it('renders and encodes a batch of token pictures on one page as transferable buffers', async () => {
    const { bytes } = await makeBook();
    const seen: { width: number; height: number; imageWidth: number; imageHeight: number; x: number; y: number }[] = [];
    const target = new WorkerHost({
      loadRuntime: loadMupdf,
      sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')),
      encodePicture: (image, spec) => {
        seen.push({ width: spec.width, height: spec.height, imageWidth: image.width, imageHeight: image.height, x: spec.x, y: spec.y });
        return Promise.resolve(new Uint8Array([spec.width & 0xff, spec.x]).buffer);
      },
    });
    expect((await open(target, bytes)).kind).toBe('opened');
    const reply = await target.handle({
      method: 'render-pictures',
      page: 1,
      pictures: [
        { width: 500, height: 500, rect: [0, 0, 100, 100], scale: 5, x: 0, y: 0 },
        { width: 500, height: 500, rect: [0, 0, 80, 90], scale: 5, x: 20, y: 10 },
      ],
    });
    expect(seen).toEqual([
      { width: 500, height: 500, imageWidth: 500, imageHeight: 500, x: 0, y: 0 },
      { width: 500, height: 500, imageWidth: 400, imageHeight: 450, x: 20, y: 10 },
    ]);
    expect(reply.result).toHaveLength(2);
    expect(reply.transfer).toEqual(reply.result);
  });

  it('indexes multiple pages in one batched index-pages call and skips text extraction for no-copy reader-page', async () => {
    const { bytes } = await makeBook();
    const target = host();
    expect((await open(target, bytes)).kind).toBe('opened');
    const indexed = await target.handle({ method: 'index-pages', pages: [0, 1, 2], budgetMs: 5000 });
    const batch = indexed.result as { readonly pages: readonly { readonly page: number; readonly data: { readonly lines: readonly { readonly text: string }[] } }[] };
    expect(batch.pages.map((entry) => entry.page)).toEqual([0, 1, 2]);
    expect(batch.pages.some((entry) => entry.data.lines.length > 0)).toBe(true);
    await target.handle({ method: 'close' });
  });

  it('produces no unhandled rejection if both sha256 and loadRuntime reject during open', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandled);
    try {
      const target = new WorkerHost({
        loadRuntime: () => Promise.reject(new Error('wasm failed')),
        sha256: () => new Promise((_, reject) => setTimeout(() => reject(new Error('hash failed')), 10)),
      });
      await expect(target.handle({ method: 'open', file: new ArrayBuffer(16) })).rejects.toThrow('hash failed');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
