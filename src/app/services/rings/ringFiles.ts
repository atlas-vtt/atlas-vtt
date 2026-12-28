import type { App } from 'obsidian';
import { RecordFiles, type RecordLayout } from '../recordFiles/RecordFiles';
import { readRecordText, recordText, type StoredRecord } from '../recordFiles/recordLayout';
import { freeNamedPath, nameStem } from '../recordFiles/recordNames';
import { readRing } from '../../tokenLooks/readLook';
import { ATLAS_VTT_DIR } from '../assetPaths';
import { isRecord } from '../../utils/guards';
import { parentPath } from '../../utils/pathUtils';

/** The vault's own rings: a visible folder, which every sync tool carries. */
export const RINGS_FOLDER = `${ATLAS_VTT_DIR}/rings`;

/** The ring file format this version writes. A file of a higher one is shown and never rewritten. */
export const RING_FORMAT = 1;

const SUFFIX = '.json';

/** A ring file this version can show: one it cannot read never hides one of the same id it can (a broken conflict copy). */
const isStoredRing = (value: unknown): value is StoredRecord => isRecord(value) && readRing(value) !== null;

/**
 * A ring file lies in the rings folder, its pictures beside it, and is named by its ring's id, never
 * its name: two devices adding rings never write one path, of which sync would keep one. Where a
 * conflict copy holds the id too, the file named by it holds the ring.
 */
const RING_LAYOUT: RecordLayout<StoredRecord> = {
  root: RINGS_FOLDER,
  kind: 'ring',
  isRecordPath: (path) => parentPath(path) === RINGS_FOLDER && path.toLowerCase().endsWith(SUFFIX),
  read: (text) => readRecordText(text, isStoredRing),
  text: (record) => recordText(record, RING_FORMAT),
  namedPath: (path) => path,
  recordPathIn: (path) => path,
  freeNamedPath: (name, isTaken) => freeNamedPath(RINGS_FOLDER, nameStem(name, 'ring'), SUFFIX, isTaken),
  nameOf: (record) => record.id,
  isNamedAfter: (path, id) => path === `${RINGS_FOLDER}/${nameStem(id, 'ring')}${SUFFIX}`,
  namedHolds: true,
};

/** Whether `path` is a picture or other file beside the ring files, which a ring may name. */
export const isBesideRings = (path: string): boolean => parentPath(path) === RINGS_FOLDER && !path.toLowerCase().endsWith(SUFFIX);

/** The ring files, followed through the vault's events like every record file. */
export class RingFiles extends RecordFiles<StoredRecord> {
  constructor(app: App) {
    super(app, RING_LAYOUT);
  }

  /** Writes a new ring file, named by its id. */
  override create(record: StoredRecord): void {
    super.create(record, record.id);
  }
}
