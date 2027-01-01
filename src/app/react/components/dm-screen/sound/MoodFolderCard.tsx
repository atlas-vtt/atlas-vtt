import React from 'react';
import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { t } from '../../../../i18n';
import type { MoodFolderLook } from '../../../../soundLibrary/moodFolderMeta';
import { moodCrestPath, moodIcon, moodTone } from '../../../../soundLibrary/moodLook';
import { WIDGET_ICON_VIEW_BOX } from '../../../../types/widgetIcons';
import { CutTooltip } from './CutTooltip';
import { IconAction } from './IconAction';

interface MoodFolderCardProps {
  name: string;
  count: number;
  look: MoodFolderLook;
  /** The resource URL or address of the cover picture; null for the crest alone. */
  coverSrc: string | null;
  onOpen: () => void;
  onMenu: (anchor: HTMLElement) => void;
}

const DEFAULT_FOLDER_ICON = 'library' as const;

/** A folder as a tile, like a mood: a press opens its moods, the menu customizes its picture and crest. */
export function MoodFolderCard({ name, count, look, coverSrc, onOpen, onMenu }: MoodFolderCardProps): React.JSX.Element {
  const iconLook = { ...(look.icon !== undefined ? { icon: look.icon } : { icon: DEFAULT_FOLDER_ICON }), ...(look.tone !== undefined && { tone: look.tone }) };
  const tone = moodTone(iconLook);
  return (
    <div
      className="atlas-sound-mood atlas-sound-folder-card"
      style={{ '--atlas-sound-tone-light': tone.light, '--atlas-sound-tone-dark': tone.dark } as React.CSSProperties}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event.currentTarget);
      }}
    >
      <button type="button" className="atlas-sound-mood__press" onClick={onOpen}>
        {coverSrc !== null && (
          <img
            className="atlas-sound-folder-card__cover"
            src={coverSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            onError={(event) => { event.currentTarget.hidden = true; }}
          />
        )}
        <svg className="atlas-sound-mood__crest" viewBox={WIDGET_ICON_VIEW_BOX} aria-hidden="true"><path d={moodCrestPath(moodIcon(iconLook))} /></svg>
        <CutTooltip><span className="atlas-sound-mood__name">{name}</span></CutTooltip>{' '}
        <span className="atlas-sound-mood__what"><span>{t('audio.mood.folder.moods', { count })}</span></span>{' '}
        <span className="atlas-sound-mood__foot">
          <ChevronRight aria-hidden="true" className="atlas-sound-folder-card__open" />
        </span>
      </button>
      <IconAction
        label={t('audio.moodMenu', { name })}
        icon={MoreHorizontal}
        className="atlas-sound-mood__menu"
        focusSkip
        onClick={(event) => onMenu(event.currentTarget)}
      />
    </div>
  );
}
