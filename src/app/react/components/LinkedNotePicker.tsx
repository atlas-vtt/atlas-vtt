import React, { useCallback } from 'react';
import { FileText, type LucideIcon } from 'lucide-react';
import { App, TFile } from 'obsidian';
import { t } from '../../i18n';
import { ItemPicker, type PickerItem } from './ItemPicker';

const MAX_NOTE_SIZE_BYTES = 1_000_000;
const RECENT_LIMIT = 20;
const SEARCH_LIMIT = 50;

interface LinkedNotePickerProps {
  app: App;
  onSelect: (path: string) => void;
  /** The files offered; the vault's Markdown notes by default. */
  files?: readonly TFile[];
  /** What the files are. */
  noun?: 'notes' | 'bases';
  icon?: LucideIcon;
}

/**
 * Notes offered for linking: hidden and oversized files are skipped, title
 * matches rank above path-only matches, newest first within each group.
 */
export function rankNotes(files: readonly TFile[], query: string): TFile[] {
  const needle = query.trim().toLowerCase();
  const titleMatches = (file: TFile): boolean => file.basename.toLowerCase().includes(needle);

  return files
    .filter((file) => {
      const isHidden = file.path.startsWith('.') || file.path.includes('/.');
      if (isHidden || file.stat.size >= MAX_NOTE_SIZE_BYTES) return false;
      return !needle || titleMatches(file) || file.path.toLowerCase().includes(needle);
    })
    .sort((a, b) => {
      if (needle) {
        const rank = Number(titleMatches(b)) - Number(titleMatches(a));
        if (rank !== 0) return rank;
      }
      return b.stat.mtime - a.stat.mtime;
    })
    .slice(0, needle ? SEARCH_LIMIT : RECENT_LIMIT);
}

export default function LinkedNotePicker({ app, onSelect, files, noun = 'notes', icon: Icon = FileText }: LinkedNotePickerProps): React.ReactElement {
  const rank = useCallback((query: string): PickerItem[] => rankNotes(files ?? app.vault.getMarkdownFiles(), query).map((file) => ({
    key: file.path,
    name: file.basename,
    detail: file.parent && !file.parent.isRoot() ? file.parent.path : t('csm.loot.vaultRoot'),
    time: file.stat.mtime,
    art: <Icon />,
  })), [app, files, Icon]);
  return <ItemPicker noun={noun} rank={rank} onSelect={onSelect} />;
}
