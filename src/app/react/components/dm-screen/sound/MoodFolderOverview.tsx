import React from 'react';
import type { MoodFolderLook, MoodFolderLooks } from '../../../../soundLibrary/moodFolderMeta';
import { NO_FOLDER_LOOK } from '../../../../soundLibrary/moodFolderMeta';
import { MoodFolderCard } from './MoodFolderCard';

/** What a folder card shows: its key (`''` for the moods that name none), its label and how many moods it holds. */
export interface MoodFolderCardModel {
  readonly key: string;
  readonly name: string;
  readonly count: number;
}

interface MoodFolderOverviewProps {
  folders: readonly MoodFolderCardModel[];
  looks: MoodFolderLooks;
  coverSrc: (cover: string | undefined) => string | null;
  onOpen: (key: string) => void;
  onMenu: (key: string, name: string, anchor: HTMLElement) => void;
}

/** The folders as one shelf of tiles; a press opens one folder's moods. */
export function MoodFolderOverview({ folders, looks, coverSrc, onOpen, onMenu }: MoodFolderOverviewProps): React.JSX.Element {
  return (
    <div className="atlas-sound-moods__grid atlas-sound-moods__folders">
      {folders.map((folder) => {
        const look: MoodFolderLook = looks[folder.key] ?? NO_FOLDER_LOOK;
        return (
          <MoodFolderCard
            key={folder.key === '' ? 'no-folder' : folder.key}
            name={folder.name}
            count={folder.count}
            look={look}
            coverSrc={coverSrc(look.cover)}
            onOpen={() => onOpen(folder.key)}
            onMenu={(anchor) => onMenu(folder.key, folder.name, anchor)}
          />
        );
      })}
    </div>
  );
}
