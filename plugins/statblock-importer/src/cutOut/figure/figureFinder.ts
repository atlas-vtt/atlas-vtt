import type { RenderedImage } from '../../source/pdfTypes';
import type { FindFigure, Framed, Mask } from '../cutOut';
import { FigureEngine, type EngineOptions } from './figureEngine';
import { viewFigure, type FigureView } from './figureView';
import type { FigureMark, PlacedMark } from './marks';
import type { MaskDecoder } from './network/maskDecoder';
import { firstMask, markedMask } from './searchFigure';

/**
 * Finds the figure framed in a painted scene or a flattened page, where only its look tells, with a network that ships in
 * the plugin and runs in this thread: slow once for a square, then fast for each mark the user makes on the result.
 */
export interface FigureFinder {
  readonly findFigure: FindFigure;
  /** Looks at the square and keeps what was seen, so marks can put the result right. Close it when the user is done. */
  look(image: RenderedImage, framed: Framed): Promise<FigureSearch>;
  dispose(): void;
}

export interface FigureSearch {
  /** The figure as first found. */
  readonly mask: Mask;
  /**
   * The figure with the marks made since, all of them in order. A list that starts like the one before goes on from there,
   * and a shorter one takes marks back.
   */
  withMarks(marks: readonly FigureMark[]): Promise<Mask>;
  close(): void;
}

/** How long the card and the model are kept for the next square. */
const KEEP_MS = 60_000;

export function createFigureFinder(options: EngineOptions): FigureFinder {
  const engine = new FigureEngine(options);
  let open = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const closed = (): void => {
    open--;
    if (open === 0) resting = setTimeout(() => engine.rest(), KEEP_MS);
  };

  const look = async (image: RenderedImage, framed: Framed): Promise<FigureSearch> => {
    clearTimeout(resting);
    open++;
    try {
      return await Search.start(engine, viewFigure(image, framed), closed);
    } catch (error: unknown) {
      closed();
      throw error;
    }
  };
  return {
    look,
    async findFigure(image, framed): Promise<Mask> {
      const search = await look(image, framed);
      search.close();
      return search.mask;
    },
    dispose(): void {
      clearTimeout(resting);
      engine.dispose();
    },
  };
}

interface Step {
  readonly mark: FigureMark;
  readonly placed: PlacedMark;
  readonly logits: Float32Array;
}

class Search implements FigureSearch {
  readonly mask: Mask;
  private steps: readonly Step[] = [];
  private turn: Promise<unknown> = Promise.resolve();
  private isClosed = false;

  private constructor(private readonly engine: FigureEngine, private readonly view: FigureView, private decoder: MaskDecoder, private readonly first: Float32Array, private readonly closed: () => void) {
    this.mask = view.toMask(first);
  }

  static async start(engine: FigureEngine, view: FigureView, closed: () => void): Promise<Search> {
    const { made, decoder } = await answered(engine, view, await engine.decoderFor(view.pixels), (network) => firstMask(network, view.framed, view));
    return new Search(engine, view, decoder, made, closed);
  }

  withMarks(marks: readonly FigureMark[]): Promise<Mask> {
    const result = this.turn.then(() => this.follow(marks));
    this.turn = result.catch(() => undefined);
    return result;
  }

  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.turn = this.turn.then(() => this.decoder.free());
    this.closed();
  }

  private async follow(marks: readonly FigureMark[]): Promise<Mask> {
    if (this.isClosed) throw new Error('This search was closed.');
    const changed = this.steps.findIndex(({ mark }, index) => mark !== marks[index]);
    this.steps = this.steps.slice(0, changed < 0 ? marks.length : changed);
    for (const mark of marks.slice(this.steps.length)) {
      const placed: PlacedMark = { figure: mark.figure, points: mark.points.map(([x, y]) => this.view.toView(x, y)) };
      const before = this.steps[this.steps.length - 1]?.logits ?? this.first;
      const { made, decoder } = await answered(this.engine, this.view, this.decoder, (network) => markedMask(network, before, [...this.steps.map((step) => step.placed), placed], this.view.framed, this.view));
      this.decoder = decoder;
      this.steps = [...this.steps, { mark, placed, logits: made }];
    }
    return this.view.toMask(this.steps[this.steps.length - 1]?.logits ?? this.first);
  }
}

/** Asks `decoder`, or, where what it holds was lost, one made anew. */
async function answered(engine: FigureEngine, view: FigureView, decoder: MaskDecoder, ask: (network: MaskDecoder) => Promise<Float32Array>): Promise<{ readonly made: Float32Array; readonly decoder: MaskDecoder }> {
  let asked = decoder;
  for (;;) {
    try {
      return { made: await ask(asked), decoder: asked };
    } catch (error: unknown) {
      if (!engine.gaveUpOn(asked, error)) throw error;
      asked = await engine.decoderFor(view.pixels);
    }
  }
}
