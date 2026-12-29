import React, { useId } from 'react';
import type { CreateMode } from '../../../extract/extractionState';
import { formatList, t, type MessageKey } from '../../../i18n';
import { SegmentedControl } from '../../common/primitives';
import { useExtraction, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';
import { lackList, templateQuestion } from './templateQuestion';

type ChosenMode = Exclude<CreateMode, 'new'>;

const MODE_HINT: Readonly<Record<ChosenMode, MessageKey>> = { extended: 'book.saveDialog.addFieldsHint', with: 'book.saveDialog.leaveOutHint' };

/**
 * The templates the notes name, in the import options: where the chosen template or one of the book's other kinds'
 * lacks fields, whether a copy of each takes them (the default) or they are left out; for another system, the
 * template the import makes from the book. Nothing for a book read by its own print, whose templates are its own.
 */
export function TemplateField(): React.JSX.Element | null {
  const extraction = useExtraction();
  const draft = useDraft();
  const labelId = useId();
  const templates = useExtractionState((state) => state.templates);
  const fits = useExtractionState((state) => state.fits);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const question = templates && !draft.schema ? templateQuestion(draft, templates, fits, kinds) : null;
  if (!question) return null;
  if (question.kind === 'made') {
    return <p className="asi-help">{question.like === null ? t('book.saveDialog.made') : t('book.saveDialog.madeLike', { template: question.like })}</p>;
  }
  const mode: ChosenMode = draft.createMode === 'with' ? 'with' : 'extended';
  const named = formatList(question.lacking.map((each) => each.template));
  return (
    <div className="asi-field">
      <span className="asi-field-label" id={labelId}>{question.lacking.map((each) => t('book.saveDialog.lacks', { template: each.template, fields: lackList(each.lacks) })).join(' ')}</span>
      <SegmentedControl<ChosenMode>
        ariaLabel={t('book.saveDialog.template')}
        value={mode}
        onChange={(createMode) => extraction.book.edit({ type: 'chooseMode', createMode })}
        options={[{ value: 'extended', label: t('book.saveDialog.addFields') }, { value: 'with', label: t('book.saveDialog.leaveOut') }]}
      />
      <span className="asi-help">{t(MODE_HINT[mode], { template: named, count: question.lacking.length })}</span>
    </div>
  );
}
