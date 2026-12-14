/**
 * Click-to-roll dice notation, routed through Atlas' own dice tool (toast, roll
 * log) or, without a map on screen, the surface the statblock is drawn on
 * (`statblockRolls.ts`).
 *
 * Two halves, deliberately separate:
 *
 * - `linkDiceIn` rewrites text nodes into clickable spans. It must ONLY be used
 *   on static DOM that Atlas produced and owns — the output of Obsidian's
 *   MarkdownRenderer (a note's text included, `noteDice/`) and the DOM a
 *   layout's `javascript` block returns, both rebuilt wholesale on every render.
 *   Never point it at DOM owned by React or Svelte: those frameworks hold
 *   references to the text nodes it replaces, and throw on their next update.
 * - `attachDiceRolling` only listens for clicks, so it is safe on any container.
 *
 * A click rolls; Shift-click rolls with advantage and Alt-click (Option) with
 * disadvantage, both at once cancel. A right-click offers the three, the
 * advantage ones only where the dice set has a rule for them and the roll
 * holds its dice.
 */

import type { App } from 'obsidian';
import { rollStatblockDice, statblockRollingDice, type DiceRollSource, type OffMapRolls } from './statblockRolls';
import { advantageSide, advantageSidesFor } from '../tools/diceAdvantage';
import type { AdvantageSide } from '../types/diceSetTypes';
import { t } from '../i18n';
import { BONUS_ID_ATTRIBUTE } from '../statblocks/rollBonuses/armedBonuses';
import { splitDiceSegments, toRollFormula } from './statblockDiceText';
import type { RollReading } from '../tools/textRolls';
import { isHitDice, markOwnDiceLink } from './ownDiceLinks';

const LINK_CLASS = 'atlas-dice-link';

/** Elements whose text must never be rewritten. */
const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'BUTTON']);

/** Receives clicks on hit dice, in place of the ordinary roll. */
export type HitPointsRollHandler = (formula: string, abilityName: string | undefined) => void;

/** One choice of a roll link's menu: a roll, with advantage, or with disadvantage (`side`). */
export interface RollChoice {
  label: string;
  side: AdvantageSide | null;
  roll: () => void;
}

/**
 * Opens a roll link's menu at a point in the link's document; `link` takes
 * focus back where the menu was opened from the keyboard.
 */
export type RollMenuOpener = (choices: readonly RollChoice[], at: { x: number; y: number }, link: HTMLElement) => void;

const SIDE_LABELS: Record<AdvantageSide, () => string> = {
  advantage: () => t('dice.rollWithAdvantage'),
  disadvantage: () => t('dice.rollWithDisadvantage'),
};

/** Nearest heading-ish label above the roll, used to title the dice toast. */
function abilityNameFor(node: Node): string | undefined {
  // A table cell holds no label of its own: its column names the roll
  const column = node.parentElement?.closest<HTMLElement>('[data-roll-name]')?.dataset.rollName;
  if (column) return column;

  const el = node.parentElement?.closest<HTMLElement>(
    '.atlas-sb-trait, .atlas-sb-property, .atlas-sb-labelled, li, p, tr',
  );
  const name = el?.querySelector<HTMLElement>(
    '.atlas-sb-trait-name, .atlas-sb-property-name, .atlas-sb-label, strong, em, b, i',
  )?.textContent;
  return name?.trim().replace(/[:.]$/, '') || undefined;
}

function isSkipped(node: Node, skip: string | undefined): boolean {
  const parent = node.parentElement;
  if (!parent) return true;
  if (parent.closest(`.${LINK_CLASS}`)) return true;
  if (skip && parent.closest(skip)) return true;
  return SKIPPED_TAGS.has(parent.tagName);
}

/** A clickable span that rolls `formula`, showing `text`. */
export function createDiceLink(text: string, formula: string): HTMLElement {
  const link = createSpan({ cls: LINK_CLASS, text });
  link.dataset.formula = formula;
  link.setAttribute('role', 'button');
  link.setAttribute('tabindex', '0');
  link.setAttribute('aria-label', t('dice.rollFormula', { formula }));
  markOwnDiceLink(link);
  return link;
}

/** Whether the text node held a roll, now linked. */
function linkTextNode(textNode: Text, reading: RollReading): boolean {
  const text = textNode.nodeValue ?? '';
  const segments = splitDiceSegments(text, reading);
  if (!segments.some((segment) => segment.dice)) return false;

  const fragment = createFragment();
  for (const { text: matched, dice } of segments) {
    fragment.append(dice ? createDiceLink(matched, toRollFormula(matched)) : matched);
  }
  textNode.replaceWith(fragment);
  return true;
}

/**
 * Wraps dice notation in `root` with clickable spans, leaving the text inside elements that match
 * `skip` alone, read as `reading` says (a statblock's text links its table calls, a note's none).
 * Whether any was linked.
 * Only safe on static, Atlas-owned DOM — see the note at the top of this file.
 */
export function linkDiceIn(root: HTMLElement, skip?: string, reading: RollReading = {}): boolean {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      isSkipped(node, skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });

  const targets: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    targets.push(current as Text);
    current = walker.nextNode();
  }

  return targets.map((textNode) => linkTextNode(textNode, reading)).some(Boolean);
}

/** What a container's roll links do beyond rolling. */
export interface DiceRollingOptions {
  /** Receives dice on the hit-points line in place of the ordinary roll, without advantage. */
  onRollHitPoints?: HitPointsRollHandler | undefined;
  /** Read at each roll: where it shows rolls no map on screen shows. */
  offMap?: (() => OffMapRolls | null) | undefined;
  /** Shows a roll link's right-click menu. */
  openMenu?: RollMenuOpener | undefined;
  /**
   * Links inside an element this matches are left to the surface around it, which rolls them as its
   * own: a note's text drawn inside a statblock leaves its links to the statblock.
   */
  leaves?: string | undefined;
}

/**
 * Wires click-to-roll into a container. Listens only — the dice spans
 * themselves are produced by the renderer (or by `linkDiceIn` on static DOM),
 * so this never mutates the container. Returns a disposer.
 *
 * See `DiceRollingOptions` for hit dice, rolls shown off the map, the menu and
 * links left to another surface.
 */
export function attachDiceRolling(
  el: HTMLElement,
  app: App,
  getSource: () => DiceRollSource,
  { onRollHitPoints, offMap, openMenu, leaves }: DiceRollingOptions = {},
): () => void {
  const hitDice = (link: HTMLElement): boolean => onRollHitPoints !== undefined && isHitDice(link);

  const roll = (link: HTMLElement, side: AdvantageSide | null): void => {
    const formula = link.dataset.formula;
    if (!formula) return;

    const abilityName = abilityNameFor(link);
    if (hitDice(link)) {
      onRollHitPoints?.(formula, abilityName);
      return;
    }

    // A value that adds to rolls, rolled from its own number, is in the roll once: as the number clicked.
    const rolledBonus = link.closest<HTMLElement>(`[${BONUS_ID_ATTRIBUTE}]`)?.getAttribute(BONUS_ID_ATTRIBUTE) ?? undefined;
    rollStatblockDice(app, formula, { ...getSource(), abilityName, rolledBonus }, offMap?.(), side);
  };

  const linkOf = (event: Event): HTMLElement | null => {
    const link = (event.target as HTMLElement | null)?.closest<HTMLElement>(`.${LINK_CLASS}`) ?? null;
    return link && leaves && link.closest(leaves) ? null : link;
  };

  const onClick = (event: MouseEvent): void => {
    const link = linkOf(event);
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    roll(link, advantageSide(event.shiftKey, event.altKey));
  };

  // Enter and Space roll a focused die; the editing around it never sees the key.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const link = linkOf(event);
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    roll(link, advantageSide(event.shiftKey, event.altKey));
  };

  const onContextMenu = (event: MouseEvent): void => {
    const link = linkOf(event);
    const formula = link?.dataset.formula;
    if (!openMenu || !link || !formula || hitDice(link)) return;
    event.preventDefault();
    event.stopPropagation();
    const rules = statblockRollingDice(app, getSource(), offMap?.());
    const sides = rules ? advantageSidesFor(formula, rules) : [];
    const choices: RollChoice[] = [
      { label: t('dice.roll'), side: null, roll: () => roll(link, null) },
      ...sides.map((side): RollChoice => ({ label: SIDE_LABELS[side](), side, roll: () => roll(link, side) })),
    ];
    // A menu key or Shift+F10 is no right button: the menu hangs from the link.
    const box = link.getBoundingClientRect();
    openMenu(choices, event.button === 2 ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom }, link);
  };

  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('contextmenu', onContextMenu);

  return () => {
    el.removeEventListener('click', onClick);
    el.removeEventListener('keydown', onKeyDown);
    el.removeEventListener('contextmenu', onContextMenu);
  };
}

/** Shared attributes for a clickable dice span, used by DOM and React paths. */
export function diceLinkProps(matched: string): {
  className: string;
  'data-formula': string;
  role: string;
  tabIndex: number;
  'aria-label': string;
  ref: (link: HTMLElement | null) => void;
} {
  const formula = toRollFormula(matched);
  return {
    className: LINK_CLASS,
    'data-formula': formula,
    role: 'button',
    tabIndex: 0,
    'aria-label': t('dice.rollFormula', { formula }),
    ref: markOwnDiceLink,
  };
}
