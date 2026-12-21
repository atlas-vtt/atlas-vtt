import type { Candidate } from '../../../textReader/teach/boxes/boxTypes';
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
  /** The question teaching asks, whether a box is a statblock. */
  | { readonly kind: 'box'; readonly candidate: Candidate }
  /** The value question of the statblock shown; `asked`: it is the one teaching asks. */
  | ({ readonly kind: 'value'; readonly asked: boolean } & ValueOf);

/** What the screen's subject is worked out from. */
export interface SubjectGround {
  readonly viewer: Pick<ViewerState, 'mode' | 'tool' | 'card'>;
  /** The pages in view. */
  readonly pages: readonly number[];
  /** The statblock the strip shows. */
  readonly shownId: string | null;
  /** The box teaching asks whether it is a statblock. */
  readonly box: Candidate | null;
  /** What teaching asks, as the screen puts it, and every question left (`checks`). */
  readonly asked: CheckItem | null;
  readonly items: readonly CheckItem[];
}

/**
 * The screen is about one thing at a time, its subject, and shows one card, the subject's: (a) a value the user armed, or
 * whose drag left something open, the user's own until they turn to something else or it is answered; else (b) the box
 * question teaching asks, while its page is in view; else (c) the value question of the statblock shown, teaching's where
 * it asks about that statblock, else its first value in doubt. A value is armed only while it is the subject: the user's
 * own with nothing left open, or (c) where it is teaching's question, which teaching arms only when the user has no
 * subject of their own. While a box is drawn only the box question stands; the one boxed anew stands not even so. Pure.
 */
export function subjectOf({ viewer, pages, shownId, box, asked, items }: SubjectGround): Subject | null {
  if (viewer.mode !== 'statblocks') return null;
  const { tool, card } = viewer;
  if (card) return { kind: 'own', ...card };
  if (tool.kind === 'point' && tool.by === 'user') return { kind: 'own', statblockId: tool.statblockId, key: tool.key, followUp: null };
  const page = box?.parts[0]?.page;
  const adjusting = tool.kind === 'box' && tool.for === 'adjust';
  if (box && page !== undefined && pages.includes(page) && !adjusting) return { kind: 'box', candidate: box };
  const key = tool.kind === 'box' ? null : shownQuestion(items, asked, shownId);
  return shownId !== null && key !== null ? { kind: 'value', statblockId: shownId, key, asked: asked?.statblockId === shownId && asked.key === key } : null;
}

/** The value the page is armed for while `subject` is the subject. */
export function armedValue(subject: Subject | null): ValueOf | null {
  if (subject?.kind === 'own' && subject.followUp === null) return { statblockId: subject.statblockId, key: subject.key };
  return subject?.kind === 'value' && subject.asked ? { statblockId: subject.statblockId, key: subject.key } : null;
}
