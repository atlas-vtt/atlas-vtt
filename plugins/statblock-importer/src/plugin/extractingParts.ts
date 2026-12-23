import type { App } from 'obsidian';
import type { AtlasSource } from '../atlas/atlas';
import { currentProfiles, ProfileStore } from '../profiles/ProfileStore';
import { obsidianProfileVault } from '../profiles/profileVault';
import { tesseractBoxScanner } from '../scanJob/boxScanner';
import { poolRecogniser } from '../scanJob/recognition/poolRecogniser';
import type { RunRecogniser } from '../scanJob/recognition/bookRecognition';
import type { StatblockReaders } from '../scanJob/reading/statblockReader';
import { createScanReader } from '../scanJob/scanEngine';
import { createTextReader } from '../scanJob/text/textReader';

/** What the importer's sessions read statblocks with, where the build extracts them: the readers, made when a book first needs one, and the recogniser. */
export function extractingParts(app: App, atlas: AtlasSource): { readonly readers: () => StatblockReaders; readonly recogniser: () => RunRecogniser } {
  const profiles = new ProfileStore(obsidianProfileVault(app));
  const readers = (): StatblockReaders => ({
    scan: createScanReader(tesseractBoxScanner()),
    text: createTextReader({ templates: () => atlas.templates(), profiles: () => currentProfiles(profiles) }),
  });
  return { readers, recogniser: poolRecogniser };
}
