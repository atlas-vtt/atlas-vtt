import { t } from '../../../../i18n';
import type { Mood } from '../../../../sound/soundTypes';
import type { SoundDirector } from '../../../../soundDirector/SoundDirector';
import type { PlayersCopy } from '../../../../soundDirector/tableClock';
import type { MoodProblem } from '../../../../soundDirector/moodReadiness';
import type { MoodStore } from '../../../../soundLibrary/MoodStore';
import { confirmAction } from '../../../../ui/confirmDialog';
import type { ContextMenuEntry } from '../../context-menu/AtlasContextMenu';
import type { MissingSound } from './library/relinkSound';

export const NO_PROBLEMS: readonly MoodProblem[] = [];

/** Equal problems say the same on the tile and name the same records for its Relink. */
export const sameProblems = (a: readonly MoodProblem[], b: readonly MoodProblem[]): boolean =>
  a.length === b.length && a.every((problem, index) => {
    const other = b[index];
    return other !== undefined && JSON.stringify({ ...problem, record: undefined }) === JSON.stringify({ ...other, record: undefined })
      && (problem.kind !== 'missing' || (other.kind === 'missing' && problem.record === other.record));
  });

export const samePlayers = (a: PlayersCopy | null, b: PlayersCopy | null): boolean => JSON.stringify(a) === JSON.stringify(b);

export const moodMix = ({ id: _id, order: _order, ...mix }: Mood): Omit<Mood, 'id' | 'order'> => mix;

/** A Relink for each track of the mood whose file is not found, where the mood's own menu is. */
export function relinkEntries(problems: readonly MoodProblem[], relink: (sound: MissingSound) => void): ContextMenuEntry[] {
  return problems.flatMap((problem): ContextMenuEntry[] => (problem.kind === 'missing'
    ? [{ type: 'item', label: t('audio.mood.relink', { name: problem.name }), icon: 'file-search', onClick: () => relink(problem.record) }]
    : []));
}

export function firstTrackName(mood: Mood, director: SoundDirector): string | null {
  const first = typeof mood.music === 'object' ? mood.music.tracks[0] : undefined;
  return first === undefined ? null : (director.shelf.recordOf(first)?.name ?? null);
}

export function withLink(sound: { mood?: string; combatMood?: string } | null, key: 'mood' | 'combatMood', id: string): { mood?: string; combatMood?: string } | null {
  const { [key]: current, ...rest } = sound ?? {};
  return current === id ? rest : { ...rest, [key]: id };
}

export async function confirmDelete(store: MoodStore, mood: Mood): Promise<void> {
  const sure = await confirmAction({
    title: t('audio.mood.deleteTitle', { name: mood.name }),
    message: [t('audio.mood.deleteMessage')],
    confirmLabel: t('audio.mood.delete'),
    destructive: true,
  });
  if (sure) store.removeMood(mood.id);
}
