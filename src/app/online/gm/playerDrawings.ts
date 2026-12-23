import {
  type DrawMine, type DrawOwn, type DrawRefusal, type PlayerDrawAdd, type PlayerDrawChange, type PlayerDrawErase, type PlayerDrawMessage,
  type PlayerDrawRemove, type PlayerDrawText, type PlayerStroke,
} from '../protocol/index.ts';
import { annotationList, annotationRoom, readDrawing } from '../../annotations/annotationList';
import { orderOnTop } from '../../annotations/annotationStack';
import { placedBy } from '../../annotations/annotationTransform';
import type { Annotation, AnnotationPlace } from '../../annotations/annotationTypes';
import { drawCell } from '../../annotations/drawSizes';
import type { LiveDrawing } from '../../annotations/madeDrawing';
import { madeText } from '../../annotations/madeText';
import { levelObjects } from '../../levels/levelObjects';
import { placedOnViewedLevel } from '../../levels/sceneLevels';
import { styleWrites, type StyleWrite } from '../../packages/components/toolbar/drawStyle';
import { changeDrawing, changeText, newAnnotationId, newDrawing } from '../../stores/annotationWrites';
import { removeObjectsIn } from '../../stores/sceneObjectWrites';
import { isStampIcon } from '../../pixi/mapIcons';
import type { DrawingStroke, TextElement } from '../../types';
import { playable, type SceneStore } from './atlasView.ts';
import { seeThroughWeight } from './drawCost.ts';
import { allNearEdge, drawingPoints, maxWrap, nearEdge, playerDrawing, playerStamp, playerUse, pointsOf, styleChoice, textChoices, transformOf, withinUse } from './drawCheck.ts';
import { JoinedSteps } from './joinedSteps.ts';
import { MoveRate } from './moveCheck.ts';
import {
  applyStyle, changedAnnotations, erasedUse, isOwn, namedOwn, ownAnchors, placeAllowed, placeFieldsOf, shapesAllowed, TEXT_PLACE_FIELDS, useAfter, wordsPlace, WORDS_FIELDS,
} from './playerDrawingRules.ts';
import { PlayerAliases, PointsAhead, RequestNumbers, RequestRates, type DrawRequest, type PlayerDrawingPorts } from './playerDrawingState.ts';
import { PlayerErasing } from './playerErasing.ts';

/** The scene's drawings and texts players are told, by their ids in the GM's scene, as the `annotations` message lists those above the tokens. */
export interface ToldIds {
  readonly drawings: readonly string[];
  readonly texts: readonly string[];
}

/** Refusals a player is told: a burst, then two a second; one over that rate is still counted as dealt with. */
const REFUSAL_BURST = 10;
const REFUSALS_PER_SECOND = 2;

/** What a refused request is answered with; a taken one is answered by what the scene then holds. */
type Verdict = DrawRefusal | null;

/**
 * Players' own drawings and texts on one floor of the shared scene. A player's page asks; this
 * decides and writes, each taken request as one write of the GM's store and so one undo step.
 *
 * Every request is refused unless the GM lets players draw now, its sender sits at the table and
 * names the scene of the floor they see, the map is loaded, and the sender is within the rate of
 * its kind: drawings made, erasings, and every other write (`drawCheck.ts`).
 * A drawing is made here from what the gesture made and the tool's own words for its look
 * (`playerDrawing`, `madeText`): its width, opacity and size are the GM's tool's, never numbers a
 * page names, and it is one that is cheap to build, draw and cut whatever the page sent. It must
 * lie on the map or near its edge (`nearEdge`) and leave its maker within
 * what one player may have (`withinUse`). A change, a removal and an erasing reach only what the
 * sender made (`by`), is shown to players, lies above the tokens and is not locked, named by the
 * ids this player was told (`mine`): never the scene's own ids, never another player's. An eraser
 * is told as its sweep, and what it cuts is worked out here by the rule the GM's own eraser cuts
 * by, over the sender's drawings alone (`PlayerErasing`): nothing a page says can remove or
 * reshape anything else. Changes to the same drawings that follow each other closely are one
 * undo step of the GM's (`JoinedSteps`).
 * While a gesture has an undo step open a request waits (`WaitingWrites`), and is checked again when its
 * turn comes; until then it is not told as dealt with, so its page goes on drawing it.
 * Who sees a drawing, its layer, its lock, its group and its order are never taken from a player.
 */
export class PlayerDrawings {
  private scene: string | null = null;
  private readonly aliases = new PlayerAliases();
  private readonly numbers = new RequestNumbers();
  /** Whether a player's own request is being written now: what goes then, they removed themselves. */
  dealing = false;
  private readonly ahead = new PointsAhead();
  private readonly rates = new RequestRates();
  private readonly erasing: PlayerErasing;
  private readonly steps: JoinedSteps;
  private readonly refusalRate = new MoveRate(REFUSAL_BURST, REFUSALS_PER_SECOND);

  constructor(private readonly store: SceneStore, private readonly ports: PlayerDrawingPorts) {
    this.erasing = new PlayerErasing(() => ports.now());
    this.steps = new JoinedSteps(store);
  }

  /** The shared scene of this floor; another one knows none of the ids and requests of the last. */
  setScene(scene: string | null): void {
    if (scene === this.scene) return;
    this.scene = scene;
    this.aliases.clear();
    this.numbers.clear();
    this.ahead.clear();
    this.erasing.clear();
    this.steps.clear();
  }

  /** A player left the table or this floor: what they sent ahead goes, and their next page counts its requests anew. */
  playerLeft(player: string): void {
    this.ahead.playerLeft(player);
    this.erasing.playerLeft(player);
    this.numbers.playerLeft(player);
  }

  /**
   * What `player` is told is theirs of the drawings and texts players are told (`told`, in the
   * `annotations` message's order): each by its place there and the id the player names it by.
   * A locked one is not among them: its lock is against its maker too.
   */
  mine(player: string, told: ToldIds): Pick<DrawMine, 'drawings' | 'texts' | 'seen'> {
    const { drawings, texts } = levelObjects(this.store.getState());
    // An id of what is on the level no more is forgotten: a player is told none for it again.
    this.aliases.keep(player, (id) => drawings[id] !== undefined || texts[id] !== undefined);
    const own = (ids: readonly string[], records: Readonly<Record<string, DrawingStroke | TextElement>>): DrawOwn[] =>
      ids.flatMap((id, at) => (isOwn(records[id], player) ? [{ at, id: this.aliases.of(player, id), ...ownAnchors(records[id]) }] : []));
    return { drawings: own(told.drawings, drawings), texts: own(told.texts, texts), seen: this.numbers.seen(player) };
  }

  /** A message of a player's Draw tool, but the drawing under way, which is no request. */
  receive(from: string, message: Exclude<PlayerDrawMessage, PlayerStroke>): void {
    if (message.t === 'draw-points') {
      if (this.refusal(from, message.scene) === null && this.numbers.isNew(from, message.n)) this.ahead.take(from, message, this.ports.now());
      return;
    }
    // One that came before, sent again: it was answered then, or waits.
    if (!this.numbers.came(from, message.n)) return;
    const points = this.ahead.whole(from, message);
    const refused = this.refusal(from, message.scene) ?? (this.rates.take(from, message, this.ports.now()) ? null : 'rate');
    if (refused !== null) return this.answer(from, message, () => refused);
    this.ports.writes.take({ from, write: () => this.answer(from, message, () => this.deal(from, message, points)), missed: () => this.answer(from, message, () => 'busy') });
  }

  private answer(from: string, message: DrawRequest, deal: () => Verdict): void {
    // Before the write: the store's own listeners tell players of it at once, and a page told the drawing without its answer cannot tell that it is the one it asked for.
    this.numbers.dealt(from, message.n);
    this.dealing = true;
    let verdict: Verdict;
    try {
      verdict = deal();
    } finally {
      this.dealing = false;
    }
    if (message.t === 'draw-add') this.ports.strokeEnded?.(from, message.n, verdict === null);
    if (verdict !== null && this.refusalRate.take(from, this.ports.now())) this.ports.send({ t: 'draw-refused', scene: message.scene, n: message.n, reason: verdict }, from);
    this.ports.changed();
  }

  /** Whether the GM takes anything of `from` in `scene` now, and why not. */
  refusal(from: string, scene: string): Verdict {
    if (!this.ports.allowed()) return 'off';
    if (this.scene === null || scene !== this.scene || !this.ports.seated(from)) return 'scene';
    const state = this.store.getState();
    return !playable(state) ? 'busy' : null;
  }

  private deal(from: string, message: DrawRequest, points: DrawingStroke['points'] | null): Verdict {
    const refusal = this.refusal(from, message.scene);
    if (refusal !== null) return refusal;
    switch (message.t) {
      case 'draw-erase': return this.erase(from, message);
      case 'draw-add': return this.add(from, message, points);
      case 'draw-stamp': return this.keep(from, playerStamp(message, drawCell(this.store.getState().grid)), drawCell(this.store.getState().grid));
      case 'draw-text': return this.addText(from, message);
      case 'draw-change': return this.change(from, message, points);
      case 'draw-remove': return this.remove(from, message);
    }
  }

  private add(from: string, message: PlayerDrawAdd, points: DrawingStroke['points'] | null): Verdict {
    const cell = drawCell(this.store.getState().grid);
    if (points === null) return 'shape';
    return this.keep(from, playerDrawing(message.mode, points, message.closed === true, message.look, cell), cell);
  }

  /** Writes what the GM's tool made of a request (null: nothing it makes), within the map's edge and what one player may have. */
  private keep(from: string, drawing: LiveDrawing | null, cell: number): Verdict {
    if (drawing === null) return 'shape';
    const state = this.store.getState();
    if (!allNearEdge(drawing.points, this.ports.map(), cell)) return 'place';
    const objects = levelObjects(state);
    const record = newDrawing(state, { ...drawing, points: [...drawing.points], by: from }, orderOnTop(state));
    const read = readDrawing(record.id, record);
    if (read === null) return 'shape';
    const use = playerUse(annotationList(objects), from);
    use.drawings += 1;
    use.points += drawingPoints(drawing);
    use.seeThrough += seeThroughWeight(read);
    if (!withinUse(use) || annotationRoom(objects).drawings <= 0) return 'full';
    this.store.setState((draft) => {
      draft.objects.drawings[record.id] = record;
    });
    return null;
  }

  private addText(from: string, message: PlayerDrawText): Verdict {
    const state = this.store.getState();
    const cell = drawCell(state.grid);
    const map = this.ports.map();
    if (!nearEdge(message, map, cell)) return 'place';
    const made = madeText(message.text, message, textChoices(message.look), cell);
    const { wrap, breaks } = message;
    if (wrap !== undefined && (wrap < made.fontSize || wrap > maxWrap(map, cell))) return 'shape';
    const objects = levelObjects(state);
    const use = playerUse(annotationList(objects), from);
    use.texts += 1;
    if (!withinUse(use) || annotationRoom(objects).texts <= 0) return 'full';
    const id = newAnnotationId('text');
    const record: TextElement = {
      id, kind: 'text', ...made,
      ...(wrap !== undefined && { width: wrap }), ...(wrap !== undefined && breaks !== undefined && { breaks: [...breaks] }),
      order: orderOnTop(state), by: from, ...placedOnViewedLevel(state),
    };
    this.store.setState((draft) => {
      draft.objects.texts[id] = record;
    });
    return null;
  }

  private change(from: string, message: PlayerDrawChange, points: DrawingStroke['points'] | null): Verdict {
    const state = this.store.getState();
    const own = namedOwn((alias) => this.aliases.idOf(from, alias), from, message.ids, state);
    if (own === null) return 'gone';
    const cell = drawCell(state.grid);
    const map = this.ports.map();
    let places: Record<string, AnnotationPlace> = {};
    let writes: StyleWrite[] = [];
    if ('map' in message) {
      const transform = transformOf(message.map);
      for (const annotation of own) places[annotation.id] = placedBy(annotation, transform);
    } else if ('style' in message) {
      if ('icon' in message.style && !isStampIcon(message.style.icon)) return 'shape';
      const { field, value } = styleChoice(message.style);
      writes = styleWrites(field, value, own, cell);
      // A pick that styles none of them changes nothing: there is nothing to refuse.
      if (writes.length === 0) return null;
    } else if ('line' in message) {
      const place = this.linePlace(own[0], message.line, points);
      if (place === null) return 'shape';
      places = { [own[0]!.id]: place };
    } else {
      const place = wordsPlace(own[0], message.words, maxWrap(map, cell));
      if (place === null) return 'shape';
      places = { [own[0]!.id]: place };
    }
    for (const write of writes) if (write.kind === 'place') places = { ...places, ...write.places };
    const words = 'words' in message;
    const after = changedAnnotations(own, places, writes, words);
    // Points and a fill set anew are held to what a drawing may be made as; so is a line made a curve or straight again.
    const remade = 'line' in message || ('style' in message && 'curved' in message.style);
    if (after === null || !shapesAllowed(own, after, remade)) return 'shape';
    if (!after.every((annotation) => placeAllowed(annotation, map, cell))) return 'place';
    if (!withinUse(useAfter(annotationList(levelObjects(state)), from, own, after))) return 'full';
    this.steps.write(from, own.map(({ id }) => id), this.ports.now(), () => this.store.setState((draft) => {
      for (const [id, place] of Object.entries(places)) {
        const drawing = draft.objects.drawings[id];
        const text = draft.objects.texts[id];
        if (drawing) changeDrawing(drawing, place, placeFieldsOf(drawing));
        if (text) changeText(text, place, words ? WORDS_FIELDS : TEXT_PLACE_FIELDS);
      }
      for (const write of writes) applyStyle(draft, write);
    }));
    return null;
  }

  /** A line's points set anew as a place; null for anything but a drawing with a line, or points that are none. */
  private linePlace(annotation: Annotation | undefined, line: Extract<PlayerDrawChange, { line: unknown }>['line'], points: DrawingStroke['points'] | null): AnnotationPlace | null {
    if (annotation?.kind !== 'drawing' || annotation.shape === 'stamp') return null;
    if (points === null || points.length === 0) return null;
    // A drawing without the points it was clicked with is a line with corners; the reader drops anchors that do not lie on the line.
    return { points, anchors: line.anchors === undefined ? undefined : pointsOf(line.anchors) };
  }

  private remove(from: string, message: PlayerDrawRemove): Verdict {
    const own = namedOwn((alias) => this.aliases.idOf(from, alias), from, message.ids, this.store.getState());
    if (own === null) return 'gone';
    this.store.setState((draft) => removeObjectsIn(draft, own.map(({ id }) => id), 'go'));
    return null;
  }

  private erase(from: string, message: PlayerDrawErase): Verdict {
    const state = this.store.getState();
    const objects = levelObjects(state);
    const list = annotationList(objects);
    // The sweep is run over the sender's own alone: nothing else can be reached by it.
    const own = list.filter((annotation) => isOwn(annotation.record, from));
    const erasing = this.erasing.cut(from, message, own, drawCell(state.grid), this.ports.map());
    if ('refused' in erasing) return erasing.refused;
    const { change } = erasing;
    // A sweep that reaches nothing of theirs changes nothing.
    if (change === null) return null;
    // A cut leaves more drawings than it takes: where the level or the player cannot hold them, nothing is cut.
    const use = erasedUse(playerUse(list, from), own, change.removed, change.added);
    if (!withinUse(use) || change.added.length - change.removed.length > annotationRoom(objects).drawings) return 'full';
    const added = change.added.map((piece) => newDrawing(state, piece, undefined));
    const gone = new Set([...change.removed, ...change.texts]);
    this.store.setState((draft) => {
      removeObjectsIn(draft, gone, 'go');
      for (const piece of added) draft.objects.drawings[piece.id] = piece;
    });
    return null;
  }
}
