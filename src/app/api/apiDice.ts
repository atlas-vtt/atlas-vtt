import type { App } from 'obsidian';
import { rollStatblockDice, type DiceRollSource, type OffMapRolls } from '../services/statblockRolls';
import { writtenRoll } from '../tools/textRolls';
import { getActiveWorkspaceLeaf } from '../utils/embeddedLeafFocus';
import { isRecord } from '../utils/guards';

/** Returns the off-map dice roller for a given window document. */
export type RollOffMap = (doc: Document) => OffMapRolls;

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value.trim() || undefined : undefined);

/**
 * `dice.roll`: rolls `formula` through Atlas's open map dice tool (else off-map in the caller's window)
 * and shows it in `options.document` where no map on screen there shows it. Returns `false` when the
 * formula is refused or nothing can roll it.
 */
export function rollApiDice(app: App, rollOffMap: RollOffMap | undefined, formula: unknown, options?: unknown): boolean {
  const normalized = typeof formula === 'string' ? writtenRoll(formula) : null;
  if (normalized === null) return false;
  const opts = isRecord(options) ? options : null;
  const tokenName = text(opts?.label);
  const abilityName = text(opts?.abilityName);
  const adv = opts?.advantage === 'advantage' || opts?.advantage === 'disadvantage' ? opts.advantage : undefined;
  const source: DiceRollSource = { ...(tokenName && { tokenName }), ...(abilityName && { abilityName }) };
  const rawDoc = opts?.document;
  const doc = rollOffMap
    ? (isRecord(rawDoc) && rawDoc.nodeType === 9 && typeof rawDoc.createElement === 'function' ? rawDoc as unknown as Document : null)
      ?? getActiveWorkspaceLeaf(app.workspace)?.view.containerEl.ownerDocument
      ?? (typeof activeDocument !== 'undefined' ? activeDocument : null)
    : null;
  return rollStatblockDice(app, normalized, source, rollOffMap && doc ? rollOffMap(doc) : null, adv) !== null;
}
