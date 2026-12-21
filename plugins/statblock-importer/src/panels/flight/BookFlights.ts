import type { Rect } from '../panelGeometry';
import type { PanelRecord, PlaceEvent } from '../panelPlace';
import { CARD } from '../stashFan';
import { closeOnPages, openOnPages } from './coverHandover';
import type { CoverPictures } from './coverPictures';
import { aimAt, cardFlight, dropActive, fadeOutActive, GIVE_WAY_MS, reducedMotion, shareOf, waitPagesDrawn, watchPages, type Active } from './activeFlight';
import { flightFrames, wayShare, type FrameAt } from './flightFrames';
import { flightDuration, flightFrom, lookAt, poseAt, type EndLook, type FacePose, type Flight, type FlightEnd, type FlightFace } from './flightPath';
import { landingBox, landingPaper, pagesLook, stashEnd } from './flightPlaces';
import { FlightView } from './FlightView';

/** After a landing on the panel, how long the cover waits on the page to draw before it gives way all the same. */
export const HOLD_MS = 900;

/** What a layer's flights read of it and ask of it. */
export interface FlightHost {
  /** The layer's element: its frames and its stash. */
  readonly element: HTMLElement;
  record(id: number): PanelRecord | undefined;
  /** The frame of panel `id`, the element its page's host is in. */
  frameOf(id: number): HTMLElement | null;
  /** Where the frame of `record` stands in the window as laid out, whatever motion moves it now. */
  frameBox(record: PanelRecord): Rect;
  /** Shows the stash card a flight landed on, in the frame it lands in. */
  landed(id: number): void;
  /** Calls `listener` whenever a panel changes. */
  subscribe(listener: () => void): () => void;
}

/**
 * The flights of a layer's books, one per panel at most: open (from Atlas's card), minimize (into the stash) and
 * restore (out of it). A second flight of a panel goes on from where its face is. A flight onto a panel's pages ends
 * on the page its cover lands on, wherever that page goes meanwhile, and gives way to it there; onto two pages it hands
 * its cover to them as it comes down, to turn open (`coverHandover.ts`). Each ends with its face gone.
 */
export class BookFlights {
  private readonly flights = new Map<number, Active>();
  private readonly unwatch: () => void;

  constructor(private readonly host: FlightHost, private readonly pictures: CoverPictures) {
    this.unwatch = host.subscribe(() => {
      for (const id of this.flights.keys()) this.followSoon(id);
    });
  }

  private get doc(): Document {
    return this.host.element.ownerDocument;
  }

  /** Decodes a panel's cover ahead, so its first minimize can fly. */
  know(cover: string | null): void {
    if (cover) void this.pictures.decode(cover, this.doc);
  }

  /** Whether a book with `cover` can fly now: motion is not reduced, and its cover, where it has one, is decoded. */
  flies(cover: string | null): boolean {
    return !reducedMotion(this.doc) && (cover === null || this.pictures.ratio(cover) !== null);
  }

  /** The face for `cover` and its width over height; null where `cover` is not decoded, or motion is reduced. */
  private faceOfCover(cover: string | null, plain: number): { face: FlightFace; ratio: number } | null {
    if (!this.flies(cover)) return null;
    return cover ? { face: { kind: 'cover', src: cover }, ratio: this.pictures.ratio(cover) ?? plain } : { face: { kind: 'plain' }, ratio: plain };
  }

  private faceOf(record: PanelRecord, plain: number): { face: FlightFace; ratio: number } | null { return this.faceOfCover(record.cover, plain); }

  /** Where the face of panel `id` is now, and how it looks there; null where it does not fly. */
  private now(id: number): { pose: FacePose; look: EndLook } | null {
    const active = this.flights.get(id);
    if (!active) return null;
    const pose = poseAt(active.flight, wayShare(active.flight, shareOf(active)));
    return { pose, look: lookAt(active.flight, pose) };
  }

  /** The panel `id` just opened flies in from `from`, a cover on Atlas's Books tab that looks like `look`. */
  arrive(id: number, from: Rect, look: EndLook): void {
    const record = this.host.record(id);
    const frame = this.host.frameOf(id);
    const shown = record && this.faceOf(record, from.width / from.height);
    if (!record || !frame || !shown) return;
    const { box, end } = this.onPages(record, frame, shown.ratio);
    this.fly(id, { from: { rect: from, ...look }, to: end, face: shown.face, panel: 'to' }, { box, pages: end.rect }, shown.ratio, true);
  }

  /** Where a face of `ratio` ends on the pages of panel `record`, its frame `frame`, and where that frame stands. */
  private onPages(record: PanelRecord, frame: HTMLElement, ratio: number): { box: Rect; end: FlightEnd } {
    const box = this.host.frameBox(record);
    const shape = record.mode === 'floating' ? record.shaping?.shape ?? null : null;
    return { box, end: { rect: landingBox(frame, box, shape, ratio), ...pagesLook(frame, shape !== null) } };
  }

  /** Follows panel `id`'s pages at the next frame, once what moved them is laid out. */
  private followSoon(id: number): void {
    const win = this.doc.defaultView;
    const active = this.flights.get(id);
    if (!win || !active?.onto || active.following) return;
    active.following = true;
    const frame = win.requestAnimationFrame(() => {
      active.following = false;
      this.follow(id);
    });
    active.stops.push(() => win.cancelAnimationFrame(frame));
  }

  /**
   * A flight onto pages that moved since it set out (book only giving the panel their shape, the reader laying them out,
   * the view resizing) heads for where they are now (`aimAt`).
   */
  private follow(id: number): void {
    const active = this.flights.get(id);
    const record = this.host.record(id);
    const frame = this.host.frameOf(id);
    if (!active?.onto || !record || !frame) return;
    const { box, end } = this.onPages(record, frame, active.ratio);
    if (aimAt(active, frame, box, end)) this.onLanding(id, active);
  }

  /**
   * Readies the flight of panel `id`'s move to `event`, read before it moves; what it returns starts the flight once
   * the move is drawn. Null where the move is the plain one: no flight, or a close, whose face fades where it is. A
   * panel shown again `from` a cover on Atlas's Books tab flies from there, else from its stash card.
   */
  prepare(id: number, event: PlaceEvent, from: FlightEnd | null = null): (() => void) | null {
    const record = this.host.record(id);
    if (!record) return null;
    if (event === 'stash' && record.place !== 'stashed') return this.minimize(record);
    if (event === 'show' && record.place === 'stashed') return this.restore(record, from);
    if (event === 'close') this.fadeOut(id);
    else if (event !== 'show' && this.flights.get(id)?.onto) return () => this.follow(id);
    else if (event !== 'show') this.drop(id);
    return null;
  }

  private minimize(record: PanelRecord): (() => void) | null {
    const { id } = record;
    const frame = this.host.frameOf(id);
    const shown = this.faceOf(record, CARD.width / CARD.height);
    if (!frame || !shown || this.stashHidden()) return this.dropped(id);
    const { box, end } = this.onPages(record, frame, shown.ratio);
    const now = this.now(id);
    const pages = this.flights.get(id)?.frameAt?.pages ?? end.rect;
    return () => {
      const card = stashEnd(this.host.element, id);
      if (!card) {
        this.drop(id);
        this.host.landed(id);
        return;
      }
      const to: FlightEnd = { rect: card.rect, ...card.look };
      const flight = now ? flightFrom(now.pose, now.look, to, shown.face, 'from') : { from: end, to, face: shown.face, panel: 'from' as const };
      this.fly(id, flight, { box, pages }, shown.ratio, false, () => {
        this.host.landed(id);
        this.drop(id);
      });
      const active = this.flights.get(id);
      if (active) closeOnPages(active, frame);
    };
  }

  private restore(record: PanelRecord, from: FlightEnd | null): (() => void) | null {
    const { id } = record;
    const shown = this.faceOf(record, CARD.width / CARD.height);
    const now = this.now(id);
    const card = now || from || this.stashHidden() ? null : stashEnd(this.host.element, id);
    const start: FlightEnd | null = from ?? (card && { rect: card.rect, ...card.look });
    if (!shown || (!now && !start)) return this.dropped(id);
    return () => {
      const frame = this.host.frameOf(id);
      const moved = this.host.record(id);
      if (!frame || !moved) return;
      const { box, end } = this.onPages(moved, frame, shown.ratio);
      const flight = now ? flightFrom(now.pose, now.look, end, shown.face, 'to') : start && { from: start, to: end, face: shown.face, panel: 'to' as const };
      if (flight) this.fly(id, flight, { box, pages: end.rect }, shown.ratio, true);
    };
  }

  /** Flies an external stash card (e.g. a pinned book-page preview) from `from` into its stash card `id`. */
  flyCardIn(id: number, cover: string | null, from: Rect, corner: number | null, onLanded: () => void): boolean {
    const shown = this.faceOfCover(cover, from.width / from.height);
    const card = shown && !this.stashHidden() ? stashEnd(this.host.element, id) : null;
    const flight = shown ? cardFlight('from', shown.face, from, corner, card, this.now(id)) : null;
    if (!shown || !flight) { this.drop(id); return false; }
    this.fly(id, flight, null, shown.ratio, false, () => { onLanded(); this.drop(id); });
    return true;
  }

  /** Readies the restore flight of an external stash card `id` out of the stash onto `to`; calls `onReveal` on landing and `onDone` after crossfade. */
  prepareCardOut(id: number, cover: string | null, to: Rect, corner: number | null, onReveal: () => void, onDone: () => void): (() => void) | null {
    const shown = this.faceOfCover(cover, to.width / to.height);
    const now = this.now(id);
    const card = now || this.stashHidden() ? null : stashEnd(this.host.element, id);
    const flight = shown ? cardFlight('to', shown.face, to, corner, card, now) : null;
    if (!shown || !flight) return this.dropped(id);
    return () => {
      this.fly(id, flight, null, shown.ratio, false, () => {
        onReveal();
        const active = this.flights.get(id);
        if (!active) { onDone(); return; }
        void active.view.giveWay(to, GIVE_WAY_MS).finished.then(() => {
          if (this.flights.get(id) === active) { this.drop(id); onDone(); }
        }, () => undefined);
      });
    };
  }

  /**
   * Plays `flight` for panel `id`, going on from the face it has, and moves its frame from `frameAt` with it; `landed`
   * once it lands, else the face waits on the page. Onto the panel's pages, it follows them as they move.
   */
  private fly(id: number, flight: Flight, frameAt: FrameAt | null, ratio: number, onto: boolean, landed?: () => void): void {
    const before = this.flights.get(id);
    for (const stop of before?.stops.splice(0) ?? []) stop();
    before?.frameMoving?.cancel();
    const end = flight.panel === 'to' ? flight.to.rect : flight.from.rect;
    const view = before?.view ?? new FlightView(this.doc, flight.face, { width: end.width, height: end.height }, flight.face.kind === 'cover' ? this.pictures.picture(flight.face.src) : null);
    view.dress(flight.from, flight.from.rect, flight.to, flight.to.rect);
    const frames = flightFrames(flight, view.size, frameAt);
    const duration = flightDuration(flight);
    const frame = this.host.frameOf(id);
    const frameMoving = frame && frames.frame ? frame.animate(frames.frame, { duration, easing: 'linear' }) : null;
    const active: Active = { flight, view, moving: view.play(frames, duration), duration, frameAt, frameMoving, ratio, onto, ...(landed && { landed }), stops: [], following: false };
    this.flights.set(id, active);
    if (onto && frame) watchPages(active, frame, () => this.followSoon(id));
    const picture = onto && flight.face.kind === 'cover' ? this.pictures.picture(flight.face.src) : null;
    if (frame && picture) openOnPages(active, frame, picture, () => this.handed(id, active));
    this.onLanding(id, active);
  }

  /** Two pages took the cover of `active` to turn open: the face is gone, the frame comes to rest as it was going. */
  private handed(id: number, active: Active): void {
    if (this.flights.get(id) !== active) return;
    this.flights.delete(id);
    for (const stop of active.stops.splice(0)) stop();
    active.view.remove();
    const landed = (): void => this.host.landed(id);
    if (active.frameMoving) void active.frameMoving.finished.then(landed, landed);
    else landed();
  }

  /** Once `active`'s face lands, unless its way changed meanwhile: what it does there, or it waits on the page. */
  private onLanding(id: number, active: Active): void {
    const moving = active.moving;
    moving.finished.then(() => {
      if (this.flights.get(id) !== active || active.moving !== moving) return;
      if (active.landed) active.landed();
      else this.settle(id, active);
    }, () => undefined);
  }

  /** The face lies on the panel's pages: it waits for the page to draw what it shows, at most `HOLD_MS`, then gives way to it. */
  private settle(id: number, active: Active): void {
    // Two pages laid out only as it lands take its cover now: they turn it open whether or not they are drawn yet.
    if (active.handOver?.()) return;
    const host = this.host.frameOf(id)?.querySelector<HTMLElement>(':scope > .asi-panel__host');
    const go = (): void => this.giveWay(id, active);
    if (!host) { go(); return; }
    waitPagesDrawn(active, host, this.doc, HOLD_MS, go);
  }

  /** The face fades where the page it lies on is, showing it; then it is gone, and the panel moves as it did. */
  private giveWay(id: number, active: Active): void {
    if (this.flights.get(id) !== active || active.handOver?.()) return;
    for (const stop of active.stops.splice(0)) stop();
    const record = this.host.record(id);
    const frame = this.host.frameOf(id);
    const onto = record && frame ? this.onPages(record, frame, active.ratio).end.rect : active.flight.to.rect;
    void active.view.giveWay(onto, GIVE_WAY_MS, frame && landingPaper(frame)).finished.then(() => {
      if (this.flights.get(id) !== active) return;
      this.drop(id);
      this.host.landed(id);
    }, () => undefined);
  }

  /** A panel closed while its book flies: the face stops and fades out where it is. */
  private fadeOut(id: number): void {
    const active = this.flights.get(id);
    if (!active) return;
    this.flights.delete(id);
    fadeOutActive(active);
  }

  private dropped(id: number): null { this.drop(id); return null; }
  private stashHidden(): boolean { return this.host.element.parentElement?.hasAttribute('data-atlas-corner-busy') ?? false; }
  drop(id: number): void { const active = this.flights.get(id); if (!active) return; this.flights.delete(id); dropActive(active); }
  dispose(): void { this.unwatch(); for (const id of [...this.flights.keys()]) this.drop(id); }
}
