import React, { useCallback, useEffect, useMemo } from 'react';
import { t } from '../../../i18n';
import type { SheetArt } from '../../../atlas/atlasLibrary';
import type { TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { doubtMarks, shownDoubts } from '../../../scanJob/book/doubts';
import type { FieldMark } from '../../../atlas/atlasLibrary';
import { fieldsOf } from '../../../scanJob/book/fieldChanges';
import { doubtText } from '../../../scanJob/doubt';
import { sheetPart, tokenPart } from '../../../ownSchema/tokenFields';
import { useAtlas, usePageCount } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useExtraction, useExtractionState, useOwnPrint } from '../useExtraction';
import { AtlasSheet, sheetTemplate } from './AtlasSheet';
import { useBookView, useDraft } from './BookContext';
import { FieldEditor } from './FieldEditor';
import { listedFields } from './fieldValues';
import { markOfLine } from './markWords';
import { useFixActions } from './useFixActions';

/** The doubts beside their values, and beside the value the last fix changed a dot of its own; a doubt on that value says the change too. */
export function valueMarks(doubts: Readonly<Record<string, FieldMark>>, changed: string | null, said: string): Readonly<Record<string, FieldMark>> {
  if (changed === null) return doubts;
  const doubt = doubts[changed];
  return { ...doubts, [changed]: doubt ? { ...doubt, text: `${doubt.text} ${said}` } : { text: said, tone: 'changed' } };
}

interface CardValuesProps {
  readonly statblock: DraftStatblock;
  readonly fields: readonly TemplateField[];
  /** The art Atlas's sheet shows in its Image block, and where its token panel hands the choice. */
  readonly art: SheetArt;
}

/**
 * A statblock's values on its card: drawn and edited by Atlas's sheet where Atlas offers one, as its
 * note will show them, else an editor per field of its template. An edit, an accepted doubt and a
 * value pointed at from the sheet fix or confirm the value (`useFixActions`). On a book read by its own print a press on a
 * line marks its words on the page (`MarkChoice`).
 */
export function CardValues({ statblock, fields, art }: CardValuesProps): React.JSX.Element {
  const extraction = useExtraction();
  const sheet = useAtlas()?.sheet;
  const book = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const { saved } = useDraft();
  const own = statblock.templateId;
  const template = useMemo(() => (book ? sheetTemplate({ templateId: own }, book, kinds, saved) : null), [own, book, kinds, saved]);
  const ownPrint = useOwnPrint();
  // The token's numbers stand over the sheet (`TokenLine`), which would list them as values of no line of its own.
  const shownValues = useMemo(() => (ownPrint ? sheetPart(statblock.fields) : statblock.fields), [ownPrint, statblock.fields]);
  const listed = useMemo(() => listedFields(fields, statblock.fields, statblock.read), [fields, statblock.fields, statblock.read]);
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const { id, page } = statblock;
  const actions = useFixActions();
  const result = useExtractionState((state) => state.teach.result);
  const unseen = result?.unseen.includes(id) === true;
  const changedKey = unseen && 'fix' in result ? result.fix.key : null;
  const doubts = useMemo(() => shownDoubts(statblock), [statblock]);
  const marks = useMemo(() => valueMarks(doubtMarks(doubts, doubtText), changedKey, t('fix.changedMark')), [doubts, changedKey]);
  // Accepting a doubt says the value is right: on a book with text it is taught as such.
  const onAccept = useCallback((key: string) => actions.right(statblock, key), [actions, statblock]);
  const onHover = useCallback((key: string | null) => dispatch({ type: 'hoverField', statblockId: id, key }), [dispatch, id]);
  const onFix = useCallback((key: string) => dispatch({ type: 'point', statblockId: id, key: key.split('.')[0] ?? key, turn: page }), [dispatch, id, page]);
  // The mark of the last fix's change stands while the strip shows the statblock, and is seen once the strip leaves it.
  const { teacher } = extraction;
  useEffect(() => (unseen ? () => teacher?.seen(id) : undefined), [teacher, id, unseen]);
  // A line of the sheet pressed marks its words on the page, where the user can say what they are.
  const onPick = useCallback((key: string) => {
    const mark = markOfLine(statblock, key, shownPages(viewer, pageCount));
    if (mark) dispatch({ type: 'marked', mark });
  }, [dispatch, statblock, viewer, pageCount]);
  const editors = (
    <div className="asi-book-card__fields">
      {listed.map((entry) => <FieldEditor key={entry.key} statblock={statblock} listed={entry} />)}
    </div>
  );
  if (!sheet || !template) return editors;
  return (
    <AtlasSheet
      mount={sheet}
      template={template}
      values={shownValues}
      onChange={(values) => actions.edited(statblock, ownPrint ? { ...fieldsOf(values), ...tokenPart(statblock.fields) } : fieldsOf(values))}
      art={art}
      marks={marks}
      onAccept={onAccept}
      onHover={onHover}
      {...(ownPrint ? { onPick } : { onFix })}
      fallback={editors}
    />
  );
}
