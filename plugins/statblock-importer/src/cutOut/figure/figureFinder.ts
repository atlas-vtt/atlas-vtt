import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Framed, Mask } from '../cutOut';
import { compact, spread, type CompactMask } from '../work/compactMask';
import type { Stroke } from '../work/cutProtocol';
import { FigureEngine, type EngineOptions } from './figureEngine';
import { logitsOfMask, maskOfLogits, pixelsOfView, viewAround, viewOfAll, type FigureView } from './figureView';
import { runsOut } from './gridMask';
import type { MaskDecoder } from './network/maskDecoder';
import { pointedFigures, type Place, type PointedFigures } from './pointedFigure';
import { besidePrint, printBlocks } from './printBlocks';
import { correctedMask, firstMask, seenAgain } from './searchFigure';
import { changedMask, drawStrokes, reachesPast } from './strokes';

/**
 * Finds the figure framed in a painted scene or a flattened page, where only its look tells, with a network that ships in
 * the plugin and runs in this thread: slow once for a square, then fast for each stroke the user makes on the result.
 */
export interface FigureFinder {
  /** Nothing is looked for until it is asked for. `print`: where the page's lines of type lie (`PageArt`). `found`: the figure, where it is known. */
  prepare(image: RenderedImage, framed: Framed, print?: readonly Rect[], found?: Mask | null): PreparedFigure;
  /** What a place of an image may mean, the creature it most likely does first; `null` where there is print, or nothing that looks like one. */
  pointed(image: RenderedImage, at: Place, print?: readonly Rect[]): Promise<PointedFigures | null>;
  dispose(): void;
}

export interface PreparedFigure {
  /** The figure as the network finds it; found once. */
  mask(): Promise<Mask>;
  /**
   * `from`, or else `mask()`, with all strokes made on it, in order. A list that starts as the one before goes on from
   * there, and a shorter one takes strokes back.
   */
  steer(strokes: readonly Stroke[], from?: Mask): Promise<Mask>;
}

/** Pictures the network keeps in mind: more would fill a small card, and one forgotten is only looked at again. */
const REMEMBERED = 2;
/** Only the most recent brush steps keep raw masks and logits; older steps keep only compact masks and expand on undo. */
const KEPT_RECENT = 3;

export function createFigureFinder(options: EngineOptions): FigureFinder {
  const engine = new FigureEngine(options);
  const sights = new Sights(engine);
  return {
    prepare: (image, framed, print = [], found = null) => new Prepared(sights, image, framed, print, found),
    pointed: (image, at, print = []) => pointedFigures(image, at, print, (view, question) => sights.ask(image, view, question)),
    dispose: () => engine.dispose(),
  };
}

/** What the network has seen of late, by the view it saw. */
class Sights {
  private readonly decoders = new Map<FigureView, MaskDecoder>();
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly engine: FigureEngine) {}

  /** Asks about a view, one question after the other. Where what the network kept of a view was lost, it looks again. */
  ask(image: RenderedImage, view: FigureView, question: (network: MaskDecoder) => Promise<Float32Array>): Promise<Float32Array> {
    const answer = this.turn.then(() => this.answer(image, view, question));
    this.turn = answer.catch(() => undefined);
    return answer;
  }

  private async answer(image: RenderedImage, view: FigureView, question: (network: MaskDecoder) => Promise<Float32Array>): Promise<Float32Array> {
    for (;;) {
      const decoder = this.decoders.get(view) ?? await this.engine.decoderFor(pixelsOfView(image, view));
      this.decoders.delete(view);
      this.decoders.set(view, decoder);
      this.forget();
      try {
        return await question(decoder);
      } catch (error: unknown) {
        this.decoders.delete(view);
        if (!this.engine.gaveUpOn(decoder, error)) throw error;
      }
    }
  }

  private forget(): void {
    for (const [view, decoder] of this.decoders) {
      if (this.decoders.size <= REMEMBERED) return;
      this.decoders.delete(view);
      decoder.free();
    }
  }
}

interface Step {
  readonly mask: CompactMask;
  /** Unpacked mask kept for the last `KEPT_RECENT` steps (preserving identity on short undo) and expanded from `mask` otherwise. */
  raw: Mask | null;
  readonly view: FigureView;
  /** `mask` as the network sees it in `view`, kept for the first and the last `KEPT_RECENT` steps and recomputed otherwise. */
  logits: Float32Array | null;
  /** Whether the outline is the book's own, not the network's. */
  readonly exact: boolean;
  /** The stroke that led here, written out; the first step has none. */
  readonly stroke: string;
}

const rawOf = (step: Step): Mask => (step.raw ??= spread(step.mask));

class Prepared implements PreparedFigure {
  /** The square and a little around it, and all of the image. */
  private readonly near: FigureView;
  private readonly all: FigureView;
  private found: Promise<Step> | null = null;
  /** The mask the user's strokes were last made on, where it is not the network's. */
  private given: { readonly raw: Mask; readonly step: Step } | null = null;
  private steps: readonly Step[] = [];
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly sights: Sights, private readonly image: RenderedImage, framed: Framed, print: readonly Rect[], found: Mask | null) {
    const blocks = printBlocks(print);
    const pictured = besidePrint(framed, blocks, image);
    this.near = viewAround(image, pictured, blocks);
    this.all = viewOfAll(image, pictured, blocks);
    if (found) this.found = Promise.resolve(this.known(found));
  }

  async mask(): Promise<Mask> {
    return rawOf(await this.first());
  }

  steer(strokes: readonly Stroke[], from?: Mask): Promise<Mask> {
    const result = this.turn.then(() => this.follow(strokes, from));
    this.turn = result.catch(() => undefined);
    return result;
  }

  private first(): Promise<Step> {
    this.found ??= this.look().catch((error: unknown) => {
      this.found = null;
      throw error;
    });
    return this.found;
  }

  private async look(): Promise<Step> {
    const { image, sights, near, all } = this;
    const logits = await sights.ask(image, near, (network) => firstMask(network, near));
    const initial = maskOfLogits(image, near, logits);
    if (!runsOut(logits, near, near.area, image)) return { mask: compact(initial), raw: initial, view: near, logits, exact: false, stroke: '' };
    // The figure goes on where the network did not look: it looks at all there is, and is told what it has.
    const part = logitsOfMask(all, initial);
    const whole = await sights.ask(image, all, (network) => seenAgain(network, part, all));
    const wholeMask = maskOfLogits(image, all, whole);
    return { mask: compact(wholeMask), raw: wholeMask, view: all, logits: whole, exact: false, stroke: '' };
  }

  /** A figure found before, in the view that holds all of it. */
  private known(mask: Mask): Step {
    const near = logitsOfMask(this.near, mask);
    const view = runsOut(near, this.near, this.near.area, this.image) ? this.all : this.near;
    return { mask: compact(mask), raw: mask, view, logits: view === this.near ? near : logitsOfMask(view, mask), exact: false, stroke: '' };
  }

  private start(from: Mask): Step {
    if (this.given?.raw !== from) {
      this.given = { raw: from, step: { mask: compact(from), raw: from, view: this.near, logits: logitsOfMask(this.near, from), exact: true, stroke: '' } };
    }
    return this.given.step;
  }

  private async follow(strokes: readonly Stroke[], from?: Mask): Promise<Mask> {
    const start = from ? this.start(from) : await this.first();
    if (this.steps[0] !== start) this.steps = [start];
    const written = strokes.map((stroke) => JSON.stringify(stroke));
    const other = written.findIndex((stroke, index) => this.steps[index + 1]?.stroke !== stroke);
    this.steps = this.steps.slice(0, (other < 0 ? strokes.length : other) + 1);
    let last = this.steps[this.steps.length - 1] ?? start;
    for (let count = this.steps.length; count <= strokes.length; count++) {
      last = { ...await this.step(last, strokes.slice(0, count)), stroke: written[count - 1] ?? '' };
      this.steps = [...this.steps, last];
      if (this.steps.length > KEPT_RECENT) {
        const old = this.steps[this.steps.length - KEPT_RECENT - 1]!;
        old.raw = null;
        // What the network said itself is more than its mask tells: strokes made on that would come to another figure.
        if (old !== start) old.logits = null;
      }
    }
    return rawOf(last);
  }

  /** The last of `strokes`, made on what the ones before it left. */
  private async step(before: Step, strokes: readonly Stroke[]): Promise<Omit<Step, 'stroke'>> {
    const { image } = this;
    const stroke = strokes[strokes.length - 1];
    if (!stroke) return before;
    const beforeMask = rawOf(before);
    const past = before.view !== this.all && reachesPast(stroke, before.view);
    const view = past ? this.all : before.view;
    const was = past || before.logits === null ? logitsOfMask(view, beforeMask) : before.logits;
    const is = await this.sights.ask(image, view, (network) => correctedMask(network, was, strokes, view));
    const mask = drawStrokes(changedMask(beforeMask, maskOfLogits(image, view, is), stroke, was, is, view, before.exact), strokes);
    return { mask: compact(mask), raw: mask, view, logits: logitsOfMask(view, mask), exact: before.exact };
  }
}
