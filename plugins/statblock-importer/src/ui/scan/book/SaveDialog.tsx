import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Import } from 'lucide-react';
import { collectionsOf, type CollectionSummary, type TokenLibrary } from '../../../atlas/atlasLibrary';
import { t, type MessageKey } from '../../../i18n';
import { inSaveScope, type SaveScope } from '../../../scanJob/book/bookDraft';
import { Dialog } from '../../common/Dialog';
import { Button, LabelTooltip, SegmentedControl, Select, ToggleSwitch } from '../../common/primitives';
import { FolderSuggest } from '../../template/FolderSuggest';
import { useHoldKeys } from '../../read/useHoldKeys';
import { useAtlas, useBookSession, usePanel } from '../../panel/PanelContext';
import { chosenOf } from '../../../extract/importCollection';
import { useBookWork } from '../useExtraction';
import { useDraft } from './BookContext';
import { TemplateField } from './TemplateField';

function CollectionField({ tokens, collections, chosen, hint, onMade }: { tokens: TokenLibrary; collections: readonly CollectionSummary[]; chosen: string | null; hint: MessageKey; onMade: (made: CollectionSummary) => void }): React.JSX.Element {
  const work = useBookWork();
  const labelId = useId();
  const options = useMemo(() => collections.map((collection) => ({ value: collection.id, label: collection.name })), [collections]);
  const make = async (): Promise<void> => {
    const made = await tokens.newCollection().catch((error: unknown) => {
      console.error('[Atlas Books] Atlas could not make the collection', error);
      return null;
    });
    if (!made) return;
    onMade(made);
    work.book.edit({ type: 'chooseCollection', collectionId: made.id });
  };
  return (
    <div className="asi-field">
      <span className="asi-field-label" id={labelId}>{t('book.saveDialog.collection')}</span>
      <div className="asi-book-save__collection">
        {chosen !== null ? <Select value={chosen} options={options} labelledBy={labelId} onChange={(collectionId) => work.book.edit({ type: 'chooseCollection', collectionId })} /> : <span className="asi-muted">{t('book.saveDialog.noCollection')}</span>}
        <Button type="button" variant="outline" size="sm" onClick={() => void make()}>{t('book.saveDialog.newCollection')}</Button>
      </div>
      <span className="asi-help">{t(hint)}</span>
    </div>
  );
}

/** Every ticked statblock, or only those with art: the others stay as an earlier save left them. */
const SCOPE_HINT: Readonly<Record<SaveScope, MessageKey>> = { ticked: 'book.saveDialog.scopeTickedHint', art: 'book.saveDialog.scopeArtHint', tokens: 'book.saveDialog.scopeTokensHint' };

function ScopeField(): React.JSX.Element {
  const work = useBookWork();
  const draft = useDraft();
  const labelId = useId();
  const count = (scope: SaveScope): number => draft.statblocks.filter((statblock) => inSaveScope(statblock, scope)).length;
  return (
    <div className="asi-field">
      <span className="asi-field-label" id={labelId}>{t('book.saveDialog.scope')}</span>
      <SegmentedControl<SaveScope>
        className="asi-book-save__scope"
        ariaLabel={t('book.saveDialog.scope')}
        value={draft.saveScope}
        onChange={(scope) => work.book.edit({ type: 'chooseScope', scope })}
        options={[{ value: 'ticked', label: t('book.saveDialog.scopeTicked', { count: count('ticked') }) }, { value: 'art', label: t('book.saveDialog.scopeArt', { count: count('art') }) }, { value: 'tokens', label: t('book.saveDialog.scopeTokens', { count: draft.tokens.length }) }]}
      />
      <span className="asi-help">{t(SCOPE_HINT[draft.saveScope])}</span>
    </div>
  );
}

/** Whether the notes show the printed statblock, for a book read by its own print: never where Atlas would send it to players, which the switch says. */
function PrintField(): React.JSX.Element {
  const work = useBookWork();
  const kept = useAtlas()?.keepsPrints === true;
  const { noPrints } = useDraft();
  const labelId = useId();
  const toggle = <ToggleSwitch size="s" value={kept && noPrints !== true} labelledBy={labelId} disabled={!kept} onChange={() => work.book.edit({ type: 'choosePrints', prints: noPrints === true })} />;
  return (
    <div className="asi-field">
      <div className="asi-book-save__switch">
        <span className="asi-field-label" id={labelId}>{t('book.saveDialog.print')}</span>
        {kept ? toggle : <LabelTooltip label={t('book.saveDialog.printWhy')} describe>{toggle}</LabelTooltip>}
      </div>
      {kept && <span className="asi-help">{t('book.saveDialog.printHint')}</span>}
    </div>
  );
}

function FolderField({ label }: { label: MessageKey }): React.JSX.Element {
  const work = useBookWork();
  const { app } = usePanel();
  const id = useId();
  const { folder } = useDraft();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!input.current) return undefined;
    const suggest = new FolderSuggest(app, input.current, (path) => work.book.edit({ type: 'setFolder', folder: path }));
    return () => suggest.close();
  }, [app, work]);
  return (
    <div className="asi-field">
      <label className="asi-field-label" htmlFor={id}>{t(label)}</label>
      <input ref={input} id={id} type="text" className="asi-input" defaultValue={folder} key={folder} onBlur={(event) => work.book.edit({ type: 'setFolder', folder: event.target.value })} />
      <span className="asi-help">{t('template.folderHint')}</span>
    </div>
  );
}

/**
 * Asked before a book is saved: whether the chosen template takes the fields it lacks, which statblocks it writes,
 * where their notes go and, with Atlas's library, the collection its tokens go into (the last chosen, else one of the
 * book's game system, else Atlas's default), or a new one made with Atlas's own dialog. A book that makes tokens alone
 * (`tokensOnly`) asks only for the collection, last chosen else Atlas's default, and without Atlas's library for the
 * folder of the tokens' pictures.
 */
export function SaveDialog({ open, onClose, tokensOnly = false }: { open: boolean; onClose: () => void; tokensOnly?: boolean }): React.JSX.Element {
  const work = useBookWork();
  const draft = useDraft();
  const tokens = useAtlas()?.tokens ?? null;
  const session = useBookSession();
  useHoldKeys(usePanel().keys, open);
  const system = tokensOnly ? undefined : session.system.chosen();
  const [collections, setCollections] = useState<readonly CollectionSummary[]>([]);
  useEffect(() => {
    if (open && tokens) setCollections(collectionsOf(tokens));
  }, [open, tokens]);
  const chosen = tokens ? chosenOf(draft, collections, tokens, system?.kind === 'system' ? system.systemId : null) : null;
  const needsCollection = tokens !== null && (draft.tokens.length > 0 || (!tokensOnly && draft.statblocks.some((statblock) => statblock.included && statblock.art)));
  const nothing = draft.tokens.length === 0 && (tokensOnly || !draft.statblocks.some((statblock) => inSaveScope(statblock, draft.saveScope)));
  const save = (): void => {
    if (chosen !== null) work.book.edit({ type: 'chooseCollection', collectionId: chosen });
    onClose();
    void work.book.save();
  };
  return (
    <Dialog
      open={open}
      className="asi-book-save-dialog"
      title={t('book.saveDialog.title')}
      icon={Import}
      onClose={onClose}
      footer={<>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>{t('undo.cancel')}</Button>
        <Button type="button" variant="default" size="sm" disabled={nothing || (needsCollection && chosen === null)} onClick={save}>{t('book.import')}</Button>
      </>}
    >
      <div className="asi-book-save">
        {!tokensOnly && <TemplateField />}
        {!tokensOnly && <ScopeField />}
        {!tokensOnly && draft.schema && <PrintField />}
        {tokens && <CollectionField tokens={tokens} collections={collections} chosen={chosen} hint={tokensOnly ? 'tokens.collectionHint' : 'book.saveDialog.collectionHint'} onMade={(made) => setCollections((before) => [...before.filter((collection) => collection.id !== made.id), made])} />}
        {tokensOnly ? !tokens && <FolderField label="tokens.folder" /> : <FolderField label="book.saveDialog.folder" />}
      </div>
    </Dialog>
  );
}
