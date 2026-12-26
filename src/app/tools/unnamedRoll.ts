/** What of a roll can carry the names its statblock gave it. */
interface NamedRoll {
  readonly formula: string;
  readonly rolls: readonly { readonly label?: string }[];
  readonly namedModifiers?: readonly unknown[] | undefined;
  readonly source?: { readonly type: 'toolbar' | 'statblock'; readonly abilityName?: string } | undefined;
}

/** A formula, or a line that quotes one and may be cut within a label, without the labels in it. */
export function withoutLabels(formula: string): string {
  return formula.replace(/\[[^\]]*(?:\]|$)/g, '');
}

/**
 * A roll as players are told it where they may not know what it was rolled for: without its ability
 * and without every label its statblock gave it (a bare bonus named after the ability, a value armed
 * for it, a reference filled into it, a term of dice), in the formula as on the dice and the constants.
 * Its dice, sum and total stay, and so do a dice set's names and colours, which every roll of that set
 * shows alike. A toolbar roll, or one without a source, is as its roller wrote it for the table.
 */
export function unnamedRoll<Roll extends NamedRoll>(roll: Roll): Roll {
  const source = roll.source;
  if (source === undefined || source.type === 'toolbar') return roll;
  const { namedModifiers: _named, ...rest } = roll;
  const unnamed: NamedRoll = {
    formula: withoutLabels(roll.formula),
    rolls: roll.rolls.map(({ label: _label, ...die }) => die),
    source: { type: source.type },
  };
  // Only fields `NamedRoll` names are replaced, each by a value of its own type
  return { ...rest, ...unnamed } as Roll;
}
