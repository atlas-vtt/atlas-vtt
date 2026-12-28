import { App, TFile } from 'obsidian';
import { propertiesOf } from './statblockNotes.ts';

/*
 * A vault of Markdown notes as the companion reads them: text, what the metadata cache holds of it
 * (properties, headings) and links found as Obsidian finds them, by path or by the note's name alone.
 */

interface CachedHeading {
  readonly heading: string;
  readonly level: number;
  readonly position: { readonly start: { readonly line: number; readonly offset: number }; readonly end: { readonly line: number; readonly offset: number } };
}

function headingsOf(text: string): CachedHeading[] {
  let offset = 0;
  return text.split('\n').flatMap((line, index) => {
    const start = offset;
    offset += line.length + 1;
    const found = /^(#+) ([^\r]*)\r?$/.exec(line);
    return found === null ? [] : [{ heading: found[2] ?? '', level: found[1]?.length ?? 1, position: { start: { line: index, offset: start }, end: { line: index, offset: start + line.length } } }];
  });
}

export class FakeNotes {
  readonly app = new App();
  private readonly notes = new Map<string, { readonly file: TFile; text: string }>();
  private readonly listeners = new Set<(file: TFile) => void>();
  /** What reads of a path wait for (`hang`). */
  private readonly hung = new Map<string, Promise<void>>();

  constructor(notes: Readonly<Record<string, string>> = {}) {
    for (const [path, text] of Object.entries(notes)) this.notes.set(path, { file: new TFile(path), text });
    const files = (): TFile[] => [...this.notes.values()].map((note) => note.file);
    const listen = (_name: string, listener: (file: TFile) => void): unknown => {
      this.listeners.add(listener);
      return listener;
    };
    const unlisten = (listener: (file: TFile) => void): void => void this.listeners.delete(listener);
    this.app.vault = {
      getAbstractFileByPath: (path: string) => this.notes.get(path)?.file ?? null,
      getFileByPath: (path: string) => this.notes.get(path)?.file ?? null,
      cachedRead: (file: TFile) => {
        const text = (): string => this.notes.get(file.path)?.text ?? '';
        return this.hung.get(file.path)?.then(text) ?? Promise.resolve(text());
      },
      readBinary: () => Promise.reject(new Error('no images')),
      on: listen,
      offref: unlisten,
    } as unknown as App['vault'];
    this.app.metadataCache = {
      getFileCache: (file: TFile) => {
        const text = this.notes.get(file.path)?.text;
        return text === undefined || file.extension !== 'md' ? null : { frontmatter: propertiesOf(text) ?? undefined, headings: headingsOf(text) };
      },
      getFirstLinkpathDest: (link: string) => files().find((file) => [file.path, file.name, file.basename].some((name) => name.toLowerCase() === link.toLowerCase()) || file.path.toLowerCase() === `${link.toLowerCase()}.md`) ?? null,
      on: listen,
      offref: unlisten,
    } as unknown as App['metadataCache'];
  }

  /** Writes a note, new or known; the cache reads it at once. */
  put(path: string, text: string): void {
    const file = this.notes.get(path)?.file ?? new TFile(path);
    this.notes.set(path, { file, text });
    for (const listener of [...this.listeners]) listener(file);
  }

  /** Reads of `path` wait from now on, as a vault read that hangs, until the returned function is called. */
  hang(path: string): () => void {
    let release = (): void => undefined;
    this.hung.set(path, new Promise((resolve) => (release = resolve)));
    return () => {
      this.hung.delete(path);
      release();
    };
  }

  remove(path: string): void {
    const file = this.notes.get(path)?.file;
    this.notes.delete(path);
    if (file !== undefined) for (const listener of [...this.listeners]) listener(file);
  }

  rename(from: string, to: string): void {
    const note = this.notes.get(from);
    if (note === undefined) throw new Error(`no note ${from}`);
    this.notes.delete(from);
    this.put(to, note.text);
  }
}
