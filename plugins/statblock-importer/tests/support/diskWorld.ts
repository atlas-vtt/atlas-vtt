import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, vi } from 'vitest';
import { App, Notice } from 'obsidian';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import type { FileStamp } from '../../src/library/knownPdfs';
import type { LibraryVault, PdfChange } from '../../src/library/libraryVault';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { PdfWorkerClient, type WorkerLike } from '../../src/worker/PdfWorkerClient';
import type { RequestMessage, ResponseMessage } from '../../src/worker/protocol';
import { HostError, WorkerHost } from '../../src/worker/workerHost';
import { atlasWith, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { BookStore } from '../../src/store/bookStore';
import { setAsideText } from '../../src/plugin/unopenedText';
import { importerRig, vaultFile, type ImporterRig } from './importerRig';
import { unloadAfterTest } from './unloadAfterTest';

// The importer over a vault folder on disk and the PDF worker's host in this process: MuPDF reads the files as it does in
// Obsidian, by their paths, and sees them change.

const dirs: string[] = [];

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  // A book's cover is drawn as it is added.
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  vi.stubGlobal('OffscreenCanvas', class {
    getContext(): object {
      return { putImageData: () => undefined, drawImage: () => undefined };
    }

    convertToBlob(): Promise<Blob> {
      return Promise.resolve(new Blob(['png']));
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The PDF worker as the plugin starts it, its host answering in this process, in the order it was asked. */
function hostWorker(): WorkerLike {
  const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (bytes) => Promise.resolve(sha256(bytes)) });
  const listeners: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
  const reply = (data: ResponseMessage): void => listeners.forEach((listener) => listener(new MessageEvent('message', { data })));
  let queue = Promise.resolve();
  return {
    postMessage: ({ id, request }: RequestMessage) => {
      queue = queue.then(async () => {
        reply({ id, started: true });
        try {
          reply({ id, ok: true, result: (await host.handle(request, undefined, (read, total) => reply({ id, read, total }))).result });
        } catch (error: unknown) {
          reply({ id, ok: false, kind: error instanceof HostError ? error.kind : 'internal', message: String(error) });
        }
      });
    },
    addEventListener: (type: string, listener: (event: MessageEvent<ResponseMessage>) => void) => {
      if (type === 'message') listeners.push(listener);
    },
    terminate: () => undefined,
  } as WorkerLike;
}

export interface DiskWorld extends ImporterRig {
  readonly dir: string;
  /** Writes a vault file, a later time on it, and says so as Obsidian does. */
  readonly write: (file: string, bytes: Uint8Array) => void;
  /** The vault's files below `folder`, hidden ones included, as the disk holds them. */
  readonly files: (folder: string) => string[];
  /** The importer as the next start of Obsidian makes it, over the same vault and the importer's files; its library is read. */
  readonly restart: () => Promise<ImporterRig>;
  /** The importer's own files, by their paths in the vault's adapter; a test may put one there. */
  readonly kept: Map<string, string>;
}

/** The importer as `main.ts` puts it together over a vault folder on disk, with Atlas's views; its library is read. */
export async function diskWorld(): Promise<DiskWorld> {
  const dir = mkdtempSync(path.join(tmpdir(), 'asi-disk-'));
  dirs.push(dir);
  const full = (file: string): string => path.join(dir, file);
  const listeners = new Set<(change: PdfChange) => void>();
  const created = new Set<(file: { path: string }) => void>();
  const isFile = (file: string): boolean => existsSync(full(file)) && statSync(full(file)).isFile();
  const app = new App();
  const fileAt = (file: string): ReturnType<typeof vaultFile> | null => (isFile(file) ? Object.assign(vaultFile(file), { stat: { size: statSync(full(file)).size, mtime: statSync(full(file)).mtimeMs, ctime: 0 } }) : null);
  // Obsidian lists every file under its path in composed form (`normalizePath`), whichever form its name has on disk.
  const listedAt = (file: string): ReturnType<typeof fileAt> => (file === file.normalize('NFC') ? fileAt(file) ?? fileAt(file.normalize('NFD')) : null);
  app.vault = {
    // Obsidian's desktop adapter says where a vault file lies on disk.
    adapter: { getFullPath: full, getBasePath: () => dir },
    getFileByPath: listedAt,
    getAbstractFileByPath: (file: string) => (existsSync(full(file)) ? fileAt(file) ?? { path: file } : null),
    createFolder: async (folder: string) => void mkdirSync(full(folder), { recursive: true }),
    readBinary: async (file: { path: string }) => new Uint8Array(readFileSync(full(file.path))).buffer,
    on: (_name: 'create', listener: (file: { path: string }) => void) => {
      created.add(listener);
      return listener;
    },
    offref: (listener: (file: { path: string }) => void) => created.delete(listener),
  } as unknown as App['vault'];
  app.fileManager = { trashFile: async (file: { path: string }) => rmSync(full(file.path)) } as unknown as App['fileManager'];
  const pdfFiles = (folder: string): string[] => (existsSync(full(folder)) ? readdirSync(full(folder), { recursive: true, encoding: 'utf8' }).map((name) => `${folder}/${name}`).filter((file) => file.endsWith('.pdf') && isFile(file)) : []);
  const vault: LibraryVault = {
    pdfs: () => pdfFiles('Books').concat(pdfFiles('atlas-vtt')).map((file) => ({ path: file, name: path.basename(file), size: statSync(full(file)).size })),
    has: isFile,
    read: async (file) => (isFile(file) ? new Uint8Array(readFileSync(full(file))).buffer : null),
    ready: () => Promise.resolve(),
    onPdfChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let clock = Date.now();
  const write = (file: string, bytes: Uint8Array): void => {
    mkdirSync(path.dirname(full(file)), { recursive: true });
    writeFileSync(full(file), bytes);
    clock += 5_000;
    utimesSync(full(file), new Date(clock), new Date(clock));
    for (const listener of listeners) listener({ kind: 'written', path: file });
  };
  const workers: PdfWorkers = { create: () => new PdfWorkerClient(hostWorker), release: (client) => client.dispose() };
  const stampOf = (file: string): FileStamp | null => (isFile(file) ? { path: file, size: statSync(full(file)).size, mtime: statSync(full(file)).mtimeMs } : null);
  const disk = memoryAdapter();
  const start = async (): Promise<ImporterRig> => {
    // The store tells the user of a file set aside at once, in `main.ts`'s words; when, as a view shows the book, is `setAsideTold.test.ts`'s.
    const store = new BookStore(disk, PLUGIN_DIR, { setAside: (pdf, part) => new Notice(setAsideText(part, pdf)) });
    const rig = importerRig({ app, store, workers, vault, atlas: atlasSource(atlasWith({ views: { overlayHost: async () => null } })), stampOf });
    unloadAfterTest(rig.importer, rig.library, rig.sessions);
    await rig.library.load();
    return rig;
  };
  const rig = await start();
  const files = (folder: string): string[] => (existsSync(full(folder)) ? readdirSync(full(folder), { recursive: true, encoding: 'utf8' }).filter((name) => isFile(`${folder}/${name}`)).sort() : []);
  return { ...rig, dir, write, files, restart: start, kept: disk.files };
}
