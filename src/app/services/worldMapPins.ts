import type { App } from 'obsidian';
import { readQuest } from '../campaigns/quests/questProperties';
import { onLevel } from '../levels/sceneLevels';
import { linksReadableNote, noteFile, pinNoteLink } from '../tools/pinNoteLink';
import type { NotePin } from '../types';
import { pinBookPage } from '../types/pinLinkTypes';
import { isRecord } from '../utils/guards';
import type { SceneRead } from './worldMapReads';

/** A scene file's pins with an id, a link and a place that can be read, on floor `floor`, whose map they stand on. */
export function floorPins({ state, levels }: SceneRead, floor: string | null): NotePin[] {
  const objects = isRecord(state.objects) ? state.objects : {};
  const pins = isRecord(objects.pins) ? Object.values(objects.pins) : [];
  return pins
    .filter((pin): pin is NotePin => isRecord(pin) && typeof pin.id === 'string' && typeof pin.notePath === 'string' && Number.isFinite(pin.x) && Number.isFinite(pin.y))
    .filter((pin) => floor === null || onLevel(pin, floor, levels));
}

/** The pins of a floor that are shown (not the GM's alone, and never a book-page pin). */
export const shownPins = (pins: readonly NotePin[]): NotePin[] => pins.filter((pin) => pin.gmOnly !== true && pinBookPage(pin) === null);

/** The note a pin on the map at `mapPath` links (no scene), with the id of its quest; no id where the note is no quest or has none yet. */
export function linkedNote(app: App, pin: NotePin, mapPath: string): { path: string; id: string | undefined } | null {
  if (!linksReadableNote(pin)) return null;
  const file = noteFile(app, pinNoteLink(pin.notePath).linkpath, mapPath);
  if (file === null) return null;
  const frontmatter: unknown = app.metadataCache.getFileCache(file)?.frontmatter;
  const quest = readQuest({ path: file.path, basename: file.basename, created: file.stat.ctime, modified: file.stat.mtime }, frontmatter);
  return { path: file.path, id: quest?.id };
}
