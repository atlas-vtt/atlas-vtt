import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BookDraft, Crop } from '../../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../../src/scanJob/book/draftReducer';
import { within } from '../../../src/cutOut/work/squarePlace';
import { NO_STEPS, touchUp } from '../../../src/ui/cut/touchUpState';
import { book } from '../../scanJob/bookSaveSupport';
import { CREATURES, shapeOf, standInBook, type StandInBook } from '../../support/standInBook';

/** What the GM sees of a square's figure. */
async function shown({ cuts }: StandInBook, crop: Crop): Promise<Uint8Array | null> {
  const figure = await cuts.figure(crop);
  if (!figure) return null;
  const { bitmap: { width, height, rgba }, area } = figure;
  return shapeOf({ width, height, rgba: rgba! }, within(crop.rect, { area, scale: width / (area[2] - area[0]) }));
}

/** What Atlas is handed of it. */
async function imported({ cuts }: StandInBook, crop: Crop): Promise<Uint8Array | null> {
  const made = await cuts.fineToken(crop, null, 500);
  return made && new Uint8Array(made.image);
}

const EDGE = 2;
/** How many places are of one figure and not of the other. */
const apart = (a: Uint8Array | null, b: Uint8Array | null): number => (a && b ? a.filter((value, at) => value !== b[at] && value !== EDGE && b[at] !== EDGE).length : a === b ? 0 : Infinity);
const filled = (shape: Uint8Array | null): number => shape?.filter((value) => value === 1).length ?? 0;
const smallDevice = (): void => void vi.stubGlobal('navigator', { deviceMemory: 4 });

afterEach(() => void vi.unstubAllGlobals());

describe('the figure of a square', () => {
  /** The second reading of a place on a creature is its left half, where the square alone shows all of it. */
  const AT = { x: 175, y: 105, turn: 1 };
  let drawn: Crop = { page: 0, rect: [0, 0, 1, 1], cut: {} };
  let clicked = drawn;
  beforeAll(async () => {
    drawn = { ...drawn, rect: (await standInBook().cuts.frameAt(0, AT, undefined, AT))! };
    clicked = { ...drawn, cut: { at: AT } };
  });

  it('is that of the place pointed at, or of the square alone, whichever was asked for first', async () => {
    const [one, other, fresh] = [standInBook(), standInBook(), standInBook()];
    const [square, place] = [await shown(one, drawn), await shown(one, clicked)];
    const [placeFirst, squareAfter] = [await shown(other, clicked), await shown(other, drawn)];
    expect(apart(square, place)).toBeGreaterThan(20);
    expect([apart(square, squareAfter), apart(place, placeFirst), apart(await imported(one, clicked), place), apart(await imported(one, drawn), square)]).toEqual([0, 0, 0, 0]);
    expect(apart(await imported(fresh, clicked), place)).toBe(0);
  });

  it('is asked for again by its place where the worker let go of it, for others or for good, also while the page is drawn', async () => {
    smallDevice();
    for (const lose of [(at: StandInBook) => at.pointElsewhere(64), (at: StandInBook) => at.loseWorker(), (at: StandInBook) => at.loseWorker('drawing')]) {
      const open = standInBook();
      await open.cuts.frameAt(0, AT, undefined, AT);
      const before = await shown(standInBook(), clicked);
      lose(open);
      await shown(open, { page: 0, rect: [400, 600, 500, 700], cut: {} });
      lose(open);
      expect(apart(await imported(open, clicked), before)).toBe(0);
    }
  });

  it('gives up on a worker that is let go each time the page is drawn, rather than show another figure', async () => {
    const open = standInBook();
    open.loseWorker('each drawing');
    await expect(open.cuts.figure(clicked)).rejects.toThrow();
  });

  it('is one and the same however often its strokes were made on it, or after its art was let go', async () => {
    const [x0, y0, x1] = drawn.rect;
    const marked: Crop = { ...drawn, cut: { marks: [{ keep: true, radius: 5, points: [(x0 + x1) / 2, y0 + 5] }, { keep: false, radius: 5, points: [(x0 + x1) / 2, 135] }] } };
    const open = standInBook();
    await shown(open, drawn);
    for (let each = 0; each < 5; each++) await shown(open, { page: 0, rect: [400 + each * 10, 600, 500 + each * 10, 700], cut: {} });
    expect(apart(await shown(open, marked), await shown(standInBook(), marked))).toBe(0);
  });

  it('is cut from the page as it shows, where a layer is turned while the page is drawn', async () => {
    const around: Crop = { page: 0, rect: [150, 70, 300, 220], cut: {} };
    const open = standInBook();
    const before = await shown(open, around);
    open.loseWorker();
    open.turnLayer('drawing');
    const after = await shown(open, around);
    expect(apart(after, before)).toBeGreaterThan(20);
    expect(apart(after, await shown(standInBook(open.layer()), around))).toBe(0);
    expect(apart(await imported(open, around), after)).toBe(0);
  });

  it('is looked for once where nothing was lost', async () => {
    const open = standInBook();
    await open.cuts.frameAt(0, AT, undefined, AT);
    await shown(open, clicked);
    await imported(open, clicked);
    await imported(open, clicked);
    expect(open.looks()).toBe(1);
  });
});

/** The same numbers for the same seed. */
function dice(seed: number): (sides: number) => number {
  let state = seed * 7919 + 1;
  return (sides) => {
    state = (state * 48271) % 2147483647;
    return state % sides;
  };
}

/** A GM at work, in an order nobody thought of. Whatever a square once showed, it shows and is handed over as ever after. */
class Session {
  private open = standInBook();
  private draft: BookDraft = book();
  private readonly seen = new Map<string, Uint8Array | null>();
  private readonly done: string[] = [];

  constructor(private readonly roll: (sides: number) => number) {}

  private edit(action: DraftAction): void {
    this.draft = draftReducer(this.draft, action);
  }

  private get token(): BookDraft['tokens'][number] | undefined {
    return this.draft.tokens[this.roll(Math.max(1, this.draft.tokens.length))];
  }

  private place(): { readonly x: number; readonly y: number } {
    const creature = CREATURES[this.roll(CREATURES.length)]!;
    return { x: creature[0] + 5 + this.roll(6) * 10, y: creature[1] + 5 + this.roll(8) * 10 };
  }

  private async check(crop: Crop | undefined, get: typeof shown): Promise<void> {
    if (!crop) return;
    const shape = await get(this.open, crop);
    const name = `${this.open.layer()} ${JSON.stringify(crop)}`;
    const before = this.seen.get(name);
    if (before === undefined) this.seen.set(name, shape);
    else expect(apart(shape, before), `${this.done.join(', ')}: ${name}`).toBe(0);
  }

  private async add(crop: Crop): Promise<void> {
    this.edit({ type: 'addToken', name: 'Token', crop });
    if (this.roll(4)) await this.check(crop, shown);
  }

  private async click(turn: number): Promise<void> {
    const at = this.place();
    const rect = await this.open.cuts.frameAt(0, at, undefined, { turn });
    if (rect) await this.add({ page: 0, rect, cut: { at: turn ? { ...at, turn } : at } });
  }

  private readonly steps: Readonly<Record<string, () => void | Promise<void>>> = {
    draw: () => {
      const [x, y] = [this.roll(30) * 10, this.roll(60) * 10];
      const side = [80, 140, 200][this.roll(3)]!;
      return this.add({ page: 0, rect: [x, y, x + side, y + side], cut: {} });
    },
    click: () => this.click(0),
    clickAgain: () => this.click(1 + this.roll(3)),
    // The square of a token, drawn by hand once more: the same square, and no place.
    drawOver: () => (this.draft.tokens.length > 0 ? this.add({ page: 0, rect: this.token!.crop.rect, cut: {} }) : undefined),
    move: () => {
      const { token } = this;
      const [dx, dy] = [(this.roll(9) - 4) * 10, (this.roll(9) - 4) * 10];
      if (token) this.edit({ type: 'moveToken', id: token.id, rect: [token.crop.rect[0] + dx, token.crop.rect[1] + dy, token.crop.rect[2] + dx, token.crop.rect[3] + dy] });
    },
    remove: () => {
      const { token } = this;
      if (token) this.edit({ type: 'removeToken', id: token.id });
    },
    brush: () => {
      const { token } = this;
      const { x, y } = this.place();
      const next = token && touchUp(token.crop.cut, NO_STEPS, this.roll(4) === 0 ? { type: 'undo' } : { type: 'stroke', mark: { keep: this.roll(2) === 0, radius: 5, points: [x, y] } });
      if (token && next) this.edit({ type: 'cutTokens', ids: [token.id], cut: next.cut });
    },
    look: () => this.check(this.token?.crop, shown),
    import: () => this.check(this.token?.crop, imported),
    workerLost: () => this.open.loseWorker(this.roll(2) ? 'now' : 'drawing'),
    others: () => this.open.pointElsewhere(200),
    layer: () => this.open.turnLayer(this.roll(2) ? 'now' : 'drawing'),
    reopen: () => {
      this.draft = parseDraft(JSON.stringify(draftFile(this.draft)), this.draft.pdf.sha256)!;
      this.open = standInBook(this.open.layer());
    },
  };

  async step(name: string): Promise<void> {
    this.done.push(name);
    await this.steps[name]!();
  }

  async work(steps: number): Promise<void> {
    const names = Object.keys(this.steps);
    for (let step = 0; step < steps; step++) await this.step(names[this.roll(names.length)]!);
  }

  async all(get: typeof shown): Promise<void> {
    for (const { crop } of this.draft.tokens) await this.check(crop, get);
  }
}

describe('whatever was done before', () => {
  const seeds = Array.from({ length: Number(process.env.CUT_SEEDS ?? 10) }, (_, at) => at + 1);

  it.each(seeds)('what the GM sees is what Atlas is handed, now and after the book is opened again (order %i)', async (seed) => {
    if (seed % 2) smallDevice();
    const session = new Session(dice(seed));
    await session.work(20);
    await session.all(shown);
    await session.all(imported);
    await session.step('reopen');
    await session.all(imported);
    await session.all(shown);
  });
});
