import type { MarkdownViewModeType } from 'obsidian';
import { isRecord } from '../utils/guards';

/**
 * Pinned note previews, saved per map so they reopen where the user left them
 * whenever the map loads again (scene switch, reopened map, restart).
 */

/** Position and size of a preview window in CSS pixels. */
export interface PreviewWindowLayout {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * How the note inside a preview was left: reading or editing mode plus
 * Obsidian's ephemeral view state (cursor, selection and scroll).
 */
export interface NoteViewState {
  mode?: MarkdownViewModeType;
  eState: Record<string, unknown>;
}

/** A pinned preview as saved in the map file. */
export interface PinnedNotePreview extends PreviewWindowLayout {
  /** The pin or token the preview was opened from. */
  anchorId: string;
  /** The linked note, including its `#heading` when the link has one. */
  notePath: string;
  /** Absent until the note has loaded, and for files that are not shown in a leaf. */
  view?: NoteViewState;
}

/**
 * A pinned preview of the book's page a pin links (`BookPagePreview`), saved beside the notes' as the pin's. It has no
 * `notePath`, so an older Atlas, which reads only previews with one, passes over it and keeps it in the file.
 */
export interface PinnedPagePreview extends PreviewWindowLayout {
  anchorId: string;
  kind: 'book-page';
  /** True while the pinned preview is tucked into the companion's book stash. */
  stashed?: boolean;
}

export interface PinnedNotePreviewSlice {
  /** Keyed by anchor id: a pin or token has at most one preview. */
  pinnedNotePreviews: Record<string, PinnedNotePreview | PinnedPagePreview>;
  savePinnedNotePreview: (preview: PinnedNotePreview | PinnedPagePreview) => void;
  removePinnedNotePreview: (anchorId: string) => void;
}

type ImmerSet = (fn: (draft: Pick<PinnedNotePreviewSlice, 'pinnedNotePreviews'>) => void) => void;

export function createPinnedNotePreviewActions(
  set: ImmerSet,
): Pick<PinnedNotePreviewSlice, 'savePinnedNotePreview' | 'removePinnedNotePreview'> {
  return {
    savePinnedNotePreview: (preview) => set((draft) => {
      draft.pinnedNotePreviews[preview.anchorId] = preview;
    }),
    removePinnedNotePreview: (anchorId) => set((draft) => {
      delete draft.pinnedNotePreviews[anchorId];
    }),
  };
}

function isNoteViewState(value: unknown): value is NoteViewState {
  if (!isRecord(value)) return false;
  return (value.mode === undefined || value.mode === 'source' || value.mode === 'preview') && isRecord(value.eState);
}

const isLayout = (value: Record<string, unknown>): boolean => [value.left, value.top, value.width, value.height].every((n) => typeof n === 'number' && Number.isFinite(n));

function isPinnedNotePreview(value: unknown): value is PinnedNotePreview {
  if (!isRecord(value)) return false;
  const { anchorId, notePath, view } = value;
  return typeof anchorId === 'string'
    && typeof notePath === 'string'
    && isLayout(value)
    && (view === undefined || isNoteViewState(view));
}

/** The valid entries of a map's saved previews; the field comes from the map file unchecked. */
export function readPinnedNotePreviews(value: unknown): PinnedNotePreview[] {
  if (!isRecord(value)) return [];
  return Object.values(value).filter(isPinnedNotePreview);
}

/** The valid pinned previews of book pages among a map's saved previews. */
export function readPinnedPagePreviews(value: unknown): PinnedPagePreview[] {
  if (!isRecord(value)) return [];
  return Object.values(value).filter((entry): entry is PinnedPagePreview =>
    isRecord(entry)
    && entry.kind === 'book-page'
    && typeof entry.anchorId === 'string'
    && entry.notePath === undefined
    && isLayout(entry)
    && (entry.stashed === undefined || typeof entry.stashed === 'boolean'),
  );
}
