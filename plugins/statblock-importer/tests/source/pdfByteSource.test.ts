import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { HostError, WorkerHost } from '../../src/worker/workerHost';
import type { OpenResult, PageBitmap } from '../../src/worker/protocol';
import { makeBook } from '../fixtures/pdf/makeBook';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'asi-range-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function makeHost(): WorkerHost {
  return new WorkerHost({ loadRuntime: loadMupdf, sha256: (bytes) => Promise.resolve(sha256(bytes)) });
}

describe('range-based PDF reading', () => {
  it('reads and hashes by path in an older Electron worker with self.require and no window', async () => {
    const { bytes } = await makeBook();
    const pdfPath = path.join(tempDir(), 'book.pdf');
    writeFileSync(pdfPath, bytes);
    const host = makeHost();
    const progress: number[] = [];
    vi.stubGlobal('process', Object.assign(Object.create(process) as object, { getBuiltinModule: undefined }));
    vi.stubGlobal('self', { require: createRequire(import.meta.url) });
    try {
      const opened = await host.handle({ method: 'open', file: { kind: 'path', path: pdfPath } }, undefined, (read) => progress.push(read));
      expect(opened.result).toMatchObject({ kind: 'opened', info: { sha256: sha256(bytes) } });
      expect(progress.at(-1)).toBe(bytes.length);
    } finally {
      vi.unstubAllGlobals();
      await host.handle({ method: 'close' });
    }
  });

  it('opens a PDF from a local path with identical info, text and rendered pixels as whole-file memory bytes', async () => {
    const { bytes } = await makeBook();
    const pdfPath = path.join(tempDir(), 'book.pdf');
    writeFileSync(pdfPath, bytes);

    const byPath = makeHost();
    const byMem = makeHost();
    const openedPath = (await byPath.handle({ method: 'open', file: { kind: 'path', path: pdfPath } })).result as OpenResult;
    const openedMem = (await byMem.handle({ method: 'open', file: bytes.slice().buffer })).result as OpenResult;
    expect(openedPath).toEqual(openedMem);

    const renderPath = (await byPath.handle({ method: 'render', page: 1, rect: null, scale: 1 })).result as PageBitmap;
    const renderMem = (await byMem.handle({ method: 'render', page: 1, rect: null, scale: 1 })).result as PageBitmap;
    expect(renderPath.width).toBe(renderMem.width);
    expect(renderPath.height).toBe(renderMem.height);
    expect(sha256(new Uint8Array(renderPath.rgba ?? []))).toBe(sha256(new Uint8Array(renderMem.rgba ?? [])));

    const textPath = (await byPath.handle({ method: 'reader-page', page: 1 })).result;
    const textMem = (await byMem.handle({ method: 'reader-page', page: 1 })).result;
    expect(textPath).toEqual(textMem);

    await byPath.handle({ method: 'close' });
    await byMem.handle({ method: 'close' });
  });

  it('reports file-gone when the path disappears or changes on disk under an open book', async () => {
    const { bytes } = await makeBook();
    const dir = tempDir();
    const pdfPath = path.join(dir, 'live.pdf');
    writeFileSync(pdfPath, bytes);

    const host = makeHost();
    const opened = (await host.handle({ method: 'open', file: { kind: 'path', path: pdfPath } })).result as OpenResult;
    expect(opened.kind).toBe('opened');

    // Replace file with different size/mtime on disk
    writeFileSync(pdfPath, Buffer.concat([bytes, Buffer.from('\n%changed\n')]));
    const now = new Date(Date.now() + 5000);
    utimesSync(pdfPath, now, now);
    await expect(host.handle({ method: 'render', page: 0, rect: null, scale: 1 })).rejects.toMatchObject({ kind: 'file-gone' } satisfies Partial<HostError>);

    // Reopen fresh, then delete the file
    const reopened = (await host.handle({ method: 'open', file: { kind: 'path', path: pdfPath } })).result as OpenResult;
    expect(reopened.kind).toBe('opened');
    unlinkSync(pdfPath);
    await expect(host.handle({ method: 'reader-page', page: 0 })).rejects.toMatchObject({ kind: 'file-gone' } satisfies Partial<HostError>);
    await host.handle({ method: 'close' });
  });

  it('handles a damaged PDF (broken xref) via path the same as via memory bytes', async () => {
    const { bytes } = await makeBook();
    const broken = bytes.slice();
    const xrefPos = Buffer.from(broken).lastIndexOf('xref');
    if (xrefPos > 0) broken.fill(0x20, xrefPos, Math.min(broken.length, xrefPos + 40));
    const pdfPath = path.join(tempDir(), 'broken-xref.pdf');
    writeFileSync(pdfPath, broken);

    const byPath = makeHost();
    const byMem = makeHost();
    const resPath = (await byPath.handle({ method: 'open', file: { kind: 'path', path: pdfPath } })).result as OpenResult;
    const resMem = (await byMem.handle({ method: 'open', file: broken.slice().buffer })).result as OpenResult;
    expect(resPath.kind).toBe(resMem.kind);
    if (resPath.kind === 'opened' && resMem.kind === 'opened') {
      expect(resPath.info).toEqual(resMem.info);
      const rPath = (await byPath.handle({ method: 'render', page: 0, rect: null, scale: 1 })).result as PageBitmap;
      const rMem = (await byMem.handle({ method: 'render', page: 0, rect: null, scale: 1 })).result as PageBitmap;
      expect(sha256(new Uint8Array(rPath.rgba ?? []))).toBe(sha256(new Uint8Array(rMem.rgba ?? [])));
    }
    await byPath.handle({ method: 'close' });
    await byMem.handle({ method: 'close' });
  });

  it('reads a Blob/File in ranges via FileReaderSync when available', async () => {
    const { bytes } = await makeBook();
    const sliceReads: number[] = [];
    class FakeFileReaderSync {
      readAsArrayBuffer(blob: Blob): ArrayBuffer {
        sliceReads.push(blob.size);
        const start = (blob as unknown as { __start?: number }).__start ?? 0;
        const end = (blob as unknown as { __end?: number }).__end ?? bytes.byteLength;
        return bytes.slice(start, end).buffer;
      }
    }
    const origSlice = Blob.prototype.slice;
    const blob = new Blob([bytes]);
    blob.slice = function (start?: number, end?: number): Blob {
      const sliced = origSlice.call(this, start, end);
      Object.assign(sliced, { __start: start ?? 0, __end: end ?? bytes.byteLength });
      return sliced;
    };
    const prevSelf = (globalThis as { self?: unknown }).self;
    (globalThis as { self?: unknown }).self = { FileReaderSync: FakeFileReaderSync };
    try {
      const host = makeHost();
      const opened = (await host.handle({ method: 'open', file: blob })).result as OpenResult;
      expect(opened.kind).toBe('opened');
      if (opened.kind === 'opened') expect(opened.info.sha256).toBe(sha256(bytes));
      expect(sliceReads.length).toBeGreaterThan(0);
      await host.handle({ method: 'close' });
    } finally {
      if (prevSelf === undefined) delete (globalThis as { self?: unknown }).self;
      else (globalThis as { self?: unknown }).self = prevSelf;
    }
  });

  it('skips textCoverage sampling when sampleText is false and resamples if an extracting open requires it', async () => {
    const { bytes } = await makeBook();
    const host = makeHost();
    const quick = (await host.handle({ method: 'open', file: bytes.slice().buffer, sampleText: false })).result as OpenResult;
    expect(quick.kind).toBe('opened');
    if (quick.kind !== 'opened') return;
    expect(quick.info.textCoverage.sampled).toEqual([]);
    expect(quick.info.pages.length).toBeGreaterThan(0);

    // Passing that unsampled summary to an extracting open (sampleText: true) resamples instead of trusting empty sampled[]
    const full = (await host.handle({ method: 'open', file: bytes.slice().buffer, known: quick.info, sampleText: true })).result as OpenResult;
    expect(full.kind).toBe('opened');
    if (full.kind !== 'opened') return;
    expect(full.info.textCoverage.sampled.length).toBeGreaterThan(0);
    expect(full.info.pages).toEqual(quick.info.pages);
    await host.handle({ method: 'close' });
  });
});
