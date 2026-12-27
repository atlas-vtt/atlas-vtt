import React, { useCallback, useId, useMemo, useState } from 'react';
import { Folder } from 'lucide-react';
import { noteLines, wordsOf } from '../../../campaigns/playerNotes/noteText';
import type { SharedText } from '../../../campaigns/playerNotes/sharedTexts';
import { t } from '../../../i18n';
import { Select } from '../../../packages/components/primitives/Select';
import { foldText } from '../../../utils/foldText';
import { EVERYTHING, KindStrip } from '../inventory/KindStrip';
import { SearchField } from '../inventory/SearchField';
import { SectionHeading } from '../inventory/SectionHeading';
import { nameOf, SharedNoteCard, type SharedNote } from './SharedNoteCard';
import { SharedNoteDialog } from './SharedNoteDialog';

type NoteOrder = 'changed' | 'name' | 'own';
const ORDERS: readonly { readonly value: NoteOrder; readonly label: string }[] = [
  { value: 'changed', label: t('playerNotes.sort.changed') },
  { value: 'name', label: t('inventory.name') },
  { value: 'own', label: t('playerNotes.sort.own') },
];
const IN_ORDER: Readonly<Record<NoteOrder, (a: SharedNote, b: SharedNote) => number>> = {
  changed: (a, b) => (b.at ?? 0) - (a.at ?? 0),
  // One without a title stands after the named ones.
  name: (a, b) => Number(a.title === '') - Number(b.title === '') || a.name.localeCompare(b.name, undefined, { numeric: true }),
  own: (a, b) => (a.place ?? 0) - (b.place ?? 0),
};
/** The order chosen last, for every note's tab until Obsidian closes: the tab is made anew each time it is opened. */
let lastOrder: NoteOrder = 'changed';

interface Opened {
  readonly key: string;
  readonly open: boolean;
  /** The card it was opened from, which has the focus again afterwards. */
  readonly card: HTMLElement;
}

/** What one player shares, laid out as their own notes are on their page: searched, by folder and in an order, each note a card that opens it. Their pins stand below. */
export function SharedNotesList({ shared }: { readonly shared: readonly SharedText[] }): React.JSX.Element {
  const id = useId();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(EVERYTHING);
  const [order, setOrder] = useState(lastOrder);
  const [opened, setOpened] = useState<Opened | null>(null);
  const notes = useMemo(() => shared.map((entry): SharedNote => ({ ...entry, key: `${entry.pin === undefined ? 'note' : 'pin'}:${entry.id}`, name: nameOf(entry), lines: noteLines(entry.body) })), [shared]);
  const found = useMemo(() => {
    const sought = foldText(query.trim());
    return notes.filter(({ name, quest = '', folder = '', lines }) => foldText([name, quest, folder, wordsOf(lines)].join('\n')).includes(sought));
  }, [notes, query]);
  const folders = useMemo(() => [...new Set(notes.flatMap(({ folder }) => folder ?? []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((kind) => ({ kind, count: found.filter(({ folder }) => folder === kind).length, rarities: [] })), [notes, found]);
  // The last note of a folder went elsewhere: every note shows, and does later.
  if (picked.kind !== null && !folders.some(({ kind }) => kind === picked.kind)) setPicked(EVERYTHING);
  const shown = useMemo(() => found.filter(({ folder }) => picked.kind === null || folder === picked.kind).sort(IN_ORDER[order]), [found, picked, order]);
  const written = shown.filter(({ pin }) => pin === undefined);
  const pins = shown.filter(({ pin }) => pin !== undefined);

  const open = useCallback(({ key }: SharedNote, card: HTMLElement): void => setOpened({ key, card, open: true }), []);
  const close = useCallback((): void => {
    setOpened((was) => was && { ...was, open: false });
    opened?.card.focus({ preventScroll: true });
  }, [opened]);
  /** A link opens the note it names where the player shares that too; nothing of the vault. */
  const follow = (link: string): (() => void) | undefined => {
    const name = foldText((link.split('#')[0] ?? '').trim());
    const target = notes.find((note) => note.title !== '' && foldText(note.title.trim()) === name);
    return target && (() => setOpened((was) => was && { ...was, key: target.key }));
  };
  const cards = (some: readonly SharedNote[]): React.JSX.Element => (
    <ul className="atlas-shared-notes__cards">
      {some.map((note) => <li key={note.key}><SharedNoteCard note={note} query={query} onOpen={open} /></li>)}
    </ul>
  );

  return (
    <div className="atlas-shared-notes">
      <div className="atlas-shared-notes__bar">
        <SearchField value={query} onChange={setQuery} label={t('playerNotes.search')} />
        <span id={`${id}-order`} hidden>{t('playerNotes.sort')}</span>
        <Select labelledBy={`${id}-order`} value={order} options={[...ORDERS]} onChange={(next) => setOrder(lastOrder = next)} />
      </div>
      {folders.length > 0 && <KindStrip kinds={folders} all={found.length} chosen={picked} onChoose={setPicked} label={t('playerNotes.folders')} more={t('playerNotes.folders')} glyph={() => <Folder aria-hidden="true" />} />}
      {shown.length === 0 && <p className="atlas-shared-notes__none">{t('inventory.nothingFound')}</p>}
      {written.length > 0 && cards(written)}
      {pins.length > 0 && (
        <section aria-labelledby={`${id}-pins`}>
          <SectionHeading id={`${id}-pins`}>{t('playerNotes.pins')}</SectionHeading>
          {cards(pins)}
        </section>
      )}
      {opened && <SharedNoteDialog note={opened.open ? notes.find(({ key }) => key === opened.key) : undefined} doc={opened.card.ownerDocument} follow={follow} onClose={close} />}
    </div>
  );
}
