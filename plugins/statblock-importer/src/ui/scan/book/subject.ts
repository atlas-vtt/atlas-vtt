import { shownQuestion, type CheckItem } from './checkQueue';
import type { FollowUp, ViewerState } from './viewerState';

/** One value of one statblock. */
export interface ValueOf {
  readonly statblockId: string;
  readonly key: string;
}

export type Subject =
  /** A value the user armed (`followUp` null), or whose drag left `followUp` open. */
  | ({ readonly kind: 'own'; readonly followUp: FollowUp | null } & ValueOf)
  /** The question teaching asks of the statblock shown, whether it is one. */
  | { readonly kind: 'box'; readonly statblockId: string }
  /** The value question of the statblock shown. */
  | ({ readonly kind: 'value' } & ValueOf);

/** What the screen's subject is worked out from. */
export interface SubjectGround {
  readonly viewer: Pick<ViewerState, 'mode' | 'tool' | 'card'>;
  /** The statblock the strip shows. */
  readonly shownId: string | null;
  /** What teaching asks, as the screen puts it, and every question left (`checks`). */
  readonly asked: CheckItem | null;
  readonly items: readonly CheckItem[];
  /** The book is read by its own print: a doubt is said on its value, and no question is put about it. */
  readonly own?: boolean;
}

/**
 * The screen is about one thing at a time, its subject, and asks one question, the subject's: (a) a value the user armed,
 * or whose drag left something open, the user's own until they turn to something else or it is answered; else, of the
 * statblock the strip shows, (b) whether it is one, where teaching asks that, or (c) its value teaching asks about, else its first
 * value in doubt. A question about a statblock the strip does not show waits until the user goes to it. Nothing is
 * asked while a box is drawn, and only the user arms a value. Pure.
 */
export function subjectOf({ viewer, shownId, asked, items, own = false }: SubjectGround): Subject | null {
  if (viewer.mode !== 'statblocks') return null;
  const { tool, card } = viewer;
  if (card) return { kind: 'own', ...card };
  if (tool.kind === 'point') return { kind: 'own', statblockId: tool.statblockId, key: tool.key, followUp: null };
  if (tool.kind === 'box' || shownId === null) return null;
  if (asked?.statblockId === shownId && asked.key === null) return { kind: 'box', statblockId: shownId };
  const key = own ? null : shownQuestion(items, asked, shownId);
  return key === null ? null : { kind: 'value', statblockId: shownId, key };
}

/** The value the page is armed for while `subject` is the subject. */
export function armedValue(subject: Subject | null): ValueOf | null {
  return subject?.kind === 'own' && subject.followUp === null ? { statblockId: subject.statblockId, key: subject.key } : null;
}
