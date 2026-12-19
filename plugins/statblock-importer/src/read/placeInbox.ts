import type { BookPlace } from './readerTypes';

/**
 * A place a link asked a book's panel to show, kept until the reader takes it: a link may be followed before the
 * book's job has opened, or while a tool's own view covers the reader.
 */
export class PlaceInbox {
  private place: BookPlace | null = null;
  private readonly listeners = new Set<() => void>();

  send(place: BookPlace): void {
    this.place = place;
    for (const listener of this.listeners) listener();
  }

  /** The place waiting, which is taken: a second call gives `null`. */
  take(): BookPlace | null {
    const place = this.place;
    this.place = null;
    return place;
  }

  get waiting(): boolean {
    return this.place !== null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
