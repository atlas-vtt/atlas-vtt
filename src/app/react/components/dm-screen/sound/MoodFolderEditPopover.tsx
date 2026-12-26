import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { App } from 'obsidian';
import { t } from '../../../../i18n';
import { portalHost } from '../../../../host/portalHost';
import { Button } from '../../../../packages/components/primitives/button';
import { useDialogEscape } from '../../../../packages/components/primitives/useDialogEscape';
import { pickFiles } from '../../../../ringPanel/pickFiles';
import { moodCrestPath, moodIcon, moodTone } from '../../../../soundLibrary/moodLook';
import { moodFolderCoverSrc, normalizeMoodFolderCover, storeMoodFolderCover, type MoodFolderLook } from '../../../../soundLibrary/moodFolderMeta';
import type { Mood } from '../../../../sound/soundTypes';
import { WIDGET_ICON_VIEW_BOX } from '../../../../types/widgetIcons';
import { showNotice } from '../../../../ui/notice';
import { pickVaultPicture } from '../../../../ui/vaultPicturePicker';
import { runInBackground } from '../../../../utils/backgroundTask';
import { MoodLookPicker } from './MoodLookPicker';
import { usePlaceAtTile } from './usePlaceAtTile';

interface MoodFolderEditPopoverProps {
  app: App;
  folderName: string;
  look: MoodFolderLook;
  /** The folder's tile or button, which the popover hangs from. */
  anchor: HTMLElement;
  onClose: () => void;
  onSave: (look: MoodFolderLook) => void;
}

const DEFAULT_FOLDER_ICON = 'library' as const;

/** A folder's picture and crest in a popover: choose a vault image, take one from the computer, or paste a path or address. */
export function MoodFolderEditPopover({ app, folderName, look, anchor, onClose, onSave }: MoodFolderEditPopoverProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState(look.cover ?? '');
  const [art, setArt] = useState<Pick<Mood, 'icon' | 'tone'>>({
    ...(look.icon !== undefined && { icon: look.icon }),
    ...(look.tone !== undefined && { tone: look.tone }),
  });
  useDialogEscape(ref, onClose);
  const place = usePlaceAtTile(ref, anchor, onClose);
  const previewSrc = moodFolderCoverSrc(app, cover.trim() === '' ? undefined : cover);
  const iconLook = { ...(art.icon !== undefined ? { icon: art.icon } : { icon: DEFAULT_FOLDER_ICON }), ...(art.tone !== undefined && { tone: art.tone }) };
  const tone = moodTone(iconLook);

  const save = (): void => {
    const picture = normalizeMoodFolderCover(app, cover);
    onSave({
      ...(art.icon !== undefined && { icon: art.icon }),
      ...(art.tone !== undefined && { tone: art.tone }),
      ...(picture !== '' && { cover: picture }),
    });
    onClose();
  };

  const chooseVault = (): void => {
    pickVaultPicture(app, { placeholder: t('ringPanel.pickBackground'), none: t('fog.noPictures') }, setCover);
  };

  const chooseComputer = (): void => {
    pickFiles(anchor.ownerDocument, { accept: 'image/*' }, ([file]) => {
      if (!file) return;
      runInBackground(storeMoodFolderCover(app, file).then(setCover, (error: unknown) => {
        showNotice(t('ringPanel.pictureFailed', { name: file.name }));
        throw error;
      }), 'Storing a folder picture');
    });
  };

  return createPortal(
    <div className="atlas-vtt-plugin atlas-sound-popover-layer">
      <div
        ref={ref}
        className="atlas-sound-popover"
        role="dialog"
        aria-label={t('audio.mood.folder.edit')}
        data-side={place?.side}
        style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden', '--atlas-sound-caret': `${place?.caret ?? 0}px` } as React.CSSProperties}
      >
        <span className="atlas-sound-popover__caret" aria-hidden="true" />
        <div
          className="atlas-sound-folder-edit__preview"
          style={{ '--atlas-sound-tone-light': tone.light, '--atlas-sound-tone-dark': tone.dark } as React.CSSProperties}
        >
          {previewSrc !== null && (
            <img
              className="atlas-sound-folder-card__cover"
              src={previewSrc}
              alt=""
              aria-hidden="true"
              draggable={false}
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          )}
          <svg className="atlas-sound-mood__crest" viewBox={WIDGET_ICON_VIEW_BOX} aria-hidden="true"><path d={moodCrestPath(moodIcon(iconLook))} /></svg>
          <span className="atlas-sound-folder-edit__name">{folderName}</span>
        </div>
        <div className="atlas-sound-field">
          <span>{t('audio.mood.folder.picture')}</span>
          <input
            type="text"
            className="atlas-sound-popover__name"
            aria-label={t('audio.mood.folder.picture')}
            placeholder={t('audio.mood.folder.picturePlaceholder')}
            value={cover}
            onChange={(event) => setCover(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') save(); }}
          />
        </div>
        <div className="atlas-sound-folder-edit__actions">
          <Button type="button" variant="outline" size="sm" onClick={chooseVault}>{t('ringPanel.fromVault')}</Button>
          <Button type="button" variant="outline" size="sm" onClick={chooseComputer}>{t('ringPanel.fromComputer')}</Button>
          <Button type="button" variant="outline" size="sm" disabled={cover.trim() === ''} onClick={() => setCover('')}>{t('common.remove')}</Button>
        </div>
        <MoodLookPicker look={art} onChange={setArt} />
        <Button type="button" className="atlas-sound-popover__save" onClick={save}>{t('common.save')}</Button>
      </div>
    </div>,
    portalHost(anchor.ownerDocument),
  );
}
