import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Import } from 'lucide-react';
import { collectionsOf, type CollectionSummary, type TokenLibrary } from '../../../atlas/atlasLibrary';
import { t, type MessageKey } from '../../../i18n';
import { waitingFor } from '../../../scanJob/book/importList';
import { Dialog } from '../../common/Dialog';
import { makesInitials } from '../../../scanJob/book/statblockTokens';
import { Button, Select, ToggleSwitch } from '../../common/primitives';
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

/** Whether the ticked statblocks without art get a token of their initials: without one they are a note alone, which no map takes. */
function InitialsField(): React.JSX.Element {
  const work = useBookWork();
  const on = makesInitials(useDraft());
  const labelId = useId();
  return (
    <div className="asi-field">
      <span className="asi-book-save__switch">
        <span className="asi-field-label" id={labelId}>{t('book.saveDialog.initials')}</span>
        <ToggleSwitch size="s" value={on} labelledBy={labelId} onChange={() => work.book.edit({ type: 'chooseInitials', on: !on })} />
      </span>
      <span className="asi-help">{t('book.saveDialog.initialsHint')}</span>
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
 * Asked before a book is saved: whether the chosen template takes the fields it lacks,
 * where their notes go and, with Atlas's library, the collection its tokens go into (the last chosen, else one of the
 * book's game system, else Atlas's default), or a new one made with Atlas's own dialog, and whether statblocks without
 * art get a token too. A book that makes tokens alone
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
  const waiting = waitingFor(draft, tokensOnly ? 'tokens' : draft.saveScope);
  const needsCollection = tokens !== null && (waiting.tokens.length > 0 || waiting.statblocks.some((statblock) => statblock.art !== null || makesInitials(draft)));
  const nothing = waiting.statblocks.length + waiting.tokens.length === 0;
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
        {tokens && <CollectionField tokens={tokens} collections={collections} chosen={chosen} hint={tokensOnly ? 'tokens.collectionHint' : 'book.saveDialog.collectionHint'} onMade={(made) => setCollections((before) => [...before.filter((collection) => collection.id !== made.id), made])} />}
        {!tokensOnly && tokens && <InitialsField />}
        {tokensOnly ? !tokens && <FolderField label="tokens.folder" /> : <FolderField label="book.saveDialog.folder" />}
      </div>
    </Dialog>
  );
}
