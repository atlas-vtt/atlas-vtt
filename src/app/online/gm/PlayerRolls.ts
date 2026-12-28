import type { DiceRules } from '../../types/diceRulesTypes';
import type { AdvantageSide, DiceSet, RollingDice } from '../../types/diceSetTypes';
import { completeFormula } from '../../tools/completeFormula';
import { withoutConstantLabels } from '../../tools/namedModifiers';
import { diceRollProblem, type RollOptions } from '../../tools/DiceTool';
import type { GmMessage, PlayerRoll, RollAnswer, RollMode, RollRefusal, RollRequestAnswer, SharedRoll } from '../protocol/index.ts';
import { rollableFormula } from '../../tools/rollableFormula';
import { isRollFormula } from '../../tools/textRolls';
import { changedBeforeSide, writtenSide } from '../../tools/writtenAdvantage';
import type { TokenEntity } from '../../types';
import type { DiceRollResult } from '../../types/diceTypes';
import type { DiceSource } from './atlasDice.ts';
import { designedRollFormula, type DesignedRoll } from './diceRowShare.ts';
import { presetSet } from '../../react/components/dice/presetLook';
import { tokenLabel } from './atlasView.ts';
import type { LoggedRoll, RollRequest } from './log/TableLog.ts';
import { rollFaceOf } from './log/logEntries.ts';
import { MoveRate } from './moveCheck.ts';
import { playerSide } from './rollAdvantage.ts';
import type { RollNotes } from './RollShare.ts';
import type { PlayerInitiative, PlayersRoll } from './PlayerInitiative.ts';
import { t } from '../../i18n';
import { hiddenFromPlayers } from '../../perception/framePerception';

/**
 * Who is shown a private roll whole besides its roller: the GM (`gm`, and `blind`, where the roller
 * is not), or nobody else (`self`). A `gm` roll answering a button in a whisper is shown to the
 * whisper's people instead (`whisper`): the GM sees it only where the whisper was the GM's too.
 */
export function rollAudience(mode: Exclude<RollMode, 'public'>, who: string, whisper?: readonly string[]): readonly string[] {
  if (mode === 'self') return [who];
  if (mode === 'blind' || whisper === undefined) return ['gm'];
  const to = whisper.filter((id) => id !== who);
  return to.length === 0 ? [who] : to;
}

/** The mode a roll button is rolled in: as its author set it, but never in the open from a whisper. */
export function buttonMode(request: RollRequest): RollMode {
  return request.to !== undefined && request.mode === 'public' ? 'gm' : request.mode;
}

/** Rolls a player may make: a burst of `ROLL_BURST`, then `ROLLS_PER_SECOND`. */
export const ROLL_BURST = 3;
export const ROLLS_PER_SECOND = 1;

/** What a player's roll is checked against. */
export interface RollContext {
  /** The shared scene whose token list players were last sent, or null while none is. */
  readonly scene: string | null;
  readonly mapPath: string | null;
  /** The GM id of a token in that list, by the id players know it by. */
  listedToken(alias: string): string | undefined;
  ownerOf(tokenId: string): string | undefined;
  readonly tokens: Readonly<Record<string, TokenEntity>>;
  /** The character of a player with no token in the scene, whose name the GM's log shows and whose dice their rolls take; players are told of no token. */
  readonly character?: TokenEntity | null;
}

/** How a private roll is made besides its formula: the whisper a roll button stood in, the set, its dice's look and the side of advantage. */
interface PrivateRoll {
  readonly whisper: readonly string[] | undefined;
  readonly set: DiceSet | undefined;
  readonly setAppearance: true | undefined;
  readonly advantage: AdvantageSide | undefined;
}

export type RollVerdict = { readonly ok: true; readonly tokenId: string | null } | { readonly ok: false; readonly reason: RollRefusal };

/**
 * Whether a player's formula is rolled: one with dice (`rollableFormula`), or a bonus from their sheet
 * as a page sends it, signed and without spaces but in a label (`+2`, `+4+1`, `+4+3[Str mod]`, a roll
 * by `isRollFormula`), which the map's dice complete as they complete a bonus clicked on a statblock
 * (`1d20+2`, `2d12+5`). Either may end with a side written after one space (`+4 adv`).
 */
export function playerFormula(formula: string): boolean {
  if (rollableFormula(formula)) return true;
  const bonus = writtenSide(formula).formula;
  return !/\s(?![^[]*\])/.test(bonus) && isRollFormula(bonus);
}

/**
 * A player's formula as it is rolled by `rules`: as sent (a labelled bonus, `+4[Agility]`, completed
 * with the map's dice as a plain one is: `completeFormula`), or without the labels of its constants
 * where only those keep the dice tool from rolling it (a completed formula past its length), so a
 * roll that names its numbers is never refused where the plain one rolls. A side written last stays last.
 */
export function rolledFormula(formula: string, rules: DiceRules | RollingDice | undefined): string {
  if (rules === undefined) return formula;
  return changedBeforeSide(formula, (written) => {
    if (completeFormula(written, rules).ok) return written;
    const plain = withoutConstantLabels(written);
    return plain !== written && completeFormula(plain, rules).ok ? plain : written;
  });
}

/**
 * Whether the GM rolls a player's formula: it names the shared scene and is rollable. It names its
 * token only when that token is in the list players see, not hidden now and the sender's (by the id
 * the relay stamped); any other token is left out and the roll names nobody.
 */
export function checkRoll(from: string, message: PlayerRoll, context: RollContext): RollVerdict {
  if (context.scene === null || context.mapPath === null || message.scene !== context.scene) return { ok: false, reason: 'scene' };
  if (!playerFormula(message.formula)) return { ok: false, reason: 'formula' };
  const tokenId = message.token === null ? undefined : context.listedToken(message.token);
  const token = tokenId === undefined ? undefined : context.tokens[tokenId];
  const named = tokenId !== undefined && token !== undefined && !hiddenFromPlayers(token) && context.ownerOf(tokenId) === from;
  return { ok: true, tokenId: named ? tokenId : null };
}

type RollSource = NonNullable<DiceRollResult['source']>;

/** What a player's roll is for ("Longsword") names it wherever it shows, as a statblock's roll names its ability. */
function sourceOf(tokenId: string | null, token: TokenEntity | undefined, { flavor }: RollNotes): RollSource {
  return {
    type: 'toolbar',
    // The artwork goes along for a GM whose view shows a scene without the token
    ...(token !== undefined && { ...(tokenId !== null && { tokenId }), tokenName: tokenLabel(token), ...(token.imagePath && { tokenImagePath: token.imagePath }) }),
    ...(flavor !== undefined && { abilityName: flavor }),
  };
}

export interface PlayerRollsPorts {
  /** What a roll of player `from` is checked against: their floor's list where the scene has several. */
  context(from: string): RollContext;
  /** The shared tab's dice, or null when it has none. */
  dice(): DiceSource | null;
  /** Runs a roll as `who`'s, so the roll's announcement goes to players as theirs (`RollShare.rollAs`). */
  rollAs(who: string, run: () => void, notes: RollNotes): void;
  /** A formula rolled by the shared map's rules without a throw, for a private roll; null where it does not roll. */
  quietRoll(formula: string, set?: DiceSet, setAppearance?: true, advantage?: AdvantageSide): SharedRoll | null;
  /** The roll button of the log a roll answers, as its presser may roll it; null where there is none. */
  request(from: string, answer: RollRequestAnswer): RollRequest | null;
  /** The designed roll pinned to the GM's dice row by this id, which players may roll; null for any other. */
  pinnedRoll?(id: string): DesignedRoll | null;
  /** Players' initiative rolls and the GM's tracker; without it no roll gives a combatant a number. */
  readonly initiative?: Pick<PlayerInitiative, 'ask' | 'answered' | 'rolled'> | undefined;
  /** Takes a private roll into the table's log. */
  logged(roll: LoggedRoll): void;
  /** The id players know a token by; null for one that lies on no map. */
  alias(tokenId: string): string | null;
  send(body: GmMessage, to?: string): void;
  now(): number;
}

/**
 * Players' rolls, made by the GM's own Atlas: the shared tab's dice tool rolls the formula by the map's
 * rules (criticals, exploding dice), throws it on the GM's screen and logs it, for the player's token
 * when the check lets it name one. A roll that asks for advantage or disadvantage takes it where the
 * dice it is rolled with rule that side for it (`playerSide`), and is rolled plain elsewhere. A roll
 * that is not made is refused to its sender alone.
 */
export class PlayerRolls {
  private readonly rate = new MoveRate(ROLL_BURST, ROLLS_PER_SECOND);
  private readonly ports: PlayerRollsPorts;

  constructor(ports: PlayerRollsPorts) {
    this.ports = ports;
  }

  /**
   * A roll answering a roll button of the log is rolled as the button says (its formula and the
   * mode its author set), not as sent. A private roll is rolled quietly: Atlas's dice tool would
   * throw it on the GM's screen and on Atlas's own player window.
   */
  receive(from: string, sent: PlayerRoll): void {
    if (!this.rate.take(from, this.ports.now())) return this.refuse('rate', from);
    const asked = sent.request;
    const request = asked === undefined ? undefined : this.ports.request(from, asked);
    if (request === null) return this.refuse('formula', from);
    // A designed roll of the dice row is rolled as the GM's tray rolls it: its own dice, names, colours and rules.
    const pinned = request !== undefined || sent.preset === undefined ? undefined : this.ports.pinnedRoll?.(sent.preset) ?? null;
    if (pinned === null) return this.refuse('formula', from);
    const plain: PlayerRoll = request !== undefined ? { ...sent, formula: request.formula, mode: buttonMode(request) }
      : pinned !== undefined ? { ...sent, formula: designedRollFormula(pinned), setAppearance: true } : sent;
    const context = this.ports.context(from);
    const verdict = checkRoll(from, plain, context);
    if (!verdict.ok) return this.refuse(verdict.reason, from);
    const { tokenId } = verdict;
    const token = tokenId === null ? context.character ?? undefined : context.tokens[tokenId];
    const notes: RollNotes = request !== undefined && asked !== undefined
      ? { flavor: request.label, request: { id: asked.id, label: request.label } }
      : plain.flavor === undefined ? {} : { flavor: plain.flavor };
    const source = sourceOf(tokenId, token, notes);
    const mode = plain.mode ?? 'public';
    const dice = this.ports.dice();
    const set = pinned === undefined ? (token === undefined ? undefined : dice?.setFor?.(token)) : presetSet(pinned) ?? undefined;
    const setAppearance = request === undefined ? plain.setAppearance : undefined;
    const rules = set ?? dice?.rules();
    const formula = rolledFormula(plain.formula, rules);
    const advantage = rules === undefined ? undefined : playerSide(formula, rules, plain.advantage);
    // Refused here, not by the dice tool, which would tell the GM with a notice (a written side the dice cannot take)
    if (rules !== undefined && diceRollProblem(formula, rules, advantage) !== null) return this.refuse('formula', from);
    if (mode !== 'public') return this.rollPrivately(from, formula, mode, tokenId, source, context, notes, { whisper: request?.to, set, setAppearance, advantage });
    const rolled = this.rollInTheOpen(from, formula, tokenId, source, context, notes, { ...(set && { set }), ...(setAppearance && { setAppearance }), ...(advantage && { advantage }) });
    if (rolled !== null) this.tellInitiative(from, tokenId, rolled, notes);
  }

  /**
   * A player answers the initiative the GM asks for: what the GM asked is rolled, in the open, for the
   * token it was asked for. An ask that no longer stands, or is another's, rolls nothing: which stand,
   * each player is told (`mine.asks`).
   */
  answer(from: string, { scene, ask: id }: RollAnswer): void {
    if (!this.rate.take(from, this.ports.now())) return this.refuse('rate', from);
    const context = this.ports.context(from);
    if (context.scene === null || scene !== context.scene) return this.refuse('scene', from);
    const ask = this.ports.initiative?.ask(id) ?? null;
    if (ask === null || context.ownerOf(ask.tokenId) !== from) return;
    const token = context.tokens[ask.tokenId];
    const notes: RollNotes = { flavor: t('initiative.total') };
    const set = token === undefined ? undefined : this.ports.dice()?.setFor?.(token);
    const rolled = this.rollInTheOpen(from, ask.formula, ask.tokenId, sourceOf(ask.tokenId, token, notes), context, notes, set === undefined ? {} : { set });
    if (rolled !== null) this.ports.initiative?.answered(from, id, rolled);
  }

  /** Throws a player's roll on the GM's screen, for everyone; null where it was refused. */
  private rollInTheOpen(from: string, formula: string, tokenId: string | null, source: RollSource, context: RollContext, notes: RollNotes, options: RollOptions): DiceRollResult | null {
    const dice = this.ports.dice();
    let rolled: DiceRollResult | null = null;
    if (dice !== null && context.mapPath !== null) {
      const origin = tokenId === null ? undefined : { viewId: dice.viewId, mapPath: context.mapPath, tokenId };
      this.ports.rollAs(from, () => {
        rolled = dice.rollDice(formula, source, origin, options);
      }, notes);
    }
    if (rolled === null) this.refuse('unavailable', from);
    return rolled;
  }

  /** A private roll: into the log for its audience, and thrown on the roller's page unless it is blind. */
  private rollPrivately(from: string, formula: string, mode: Exclude<RollMode, 'public'>, tokenId: string | null, source: RollSource, context: RollContext, notes: RollNotes, how: PrivateRoll): void {
    const { whisper, set, setAppearance, advantage } = how;
    const quiet = this.ports.quietRoll(formula, set, setAppearance, advantage);
    if (quiet === null) return this.refuse('formula', from);
    const roll: SharedRoll = notes.flavor === undefined ? quiet : { ...quiet, source: { type: 'toolbar', abilityName: notes.flavor } };
    const token = tokenId === null ? null : this.ports.alias(tokenId);
    this.ports.logged({ who: from, roll, token, shared: true, mode, to: rollAudience(mode, from, whisper), ...notes, ...rollFaceOf(source, context.tokens) });
    if (mode !== 'blind') this.ports.send({ t: 'roll', who: from, result: roll, token }, from);
    // A roll the GM is not shown says nothing in the GM's tracker either
    if (rollAudience(mode, from, whisper).includes('gm')) this.tellInitiative(from, tokenId, quiet, notes);
  }

  /** A roll made for a player's own token may be its initiative (`PlayerInitiative`). */
  private tellInitiative(from: string, tokenId: string | null, roll: PlayersRoll, notes: RollNotes): void {
    if (tokenId !== null && notes.flavor !== undefined) this.ports.initiative?.rolled(from, tokenId, notes.flavor, roll);
  }

  private refuse(reason: RollRefusal, to: string): void {
    this.ports.send({ t: 'roll-refused', reason }, to);
  }
}
