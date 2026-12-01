import type { PackedFile } from '../services/stockPacks/verifiedFetch';

/** What the offer says of a pack before its manifest is fetched. Written by the pack builder from the manifest it pins. */
export interface MusicPackSummary {
  id: string;
  name: string;
  tracks: number;
  bytes: number;
  /** How long its tracks play together. */
  seconds: number;
}

export type MusicCollectionId = 'vindsvept' | 'scott-buckley';

export interface MusicCredit {
  /** The composer, as credited. */
  name: string;
  url: string;
  /**
   * The credit a video using the music must carry in its description, in the composer's own wording; a channel's
   * system may claim videos whose description lacks it. Pasted content, so never translated.
   */
  videoCredit: string;
}

/**
 * One composer's music (CC BY 4.0), sorted into packs by mood. Every track is an Atlas copy made from the composer's
 * releases, so it plays as it comes and is never converted again. A collection is never changed in place: a new
 * catalogue is a new folder on the host and a new manifest hash.
 */
export interface MusicCollection {
  id: MusicCollectionId;
  /** The music root's folder its packs go to; it and each pack's folder are the tracks' tags. */
  folder: string;
  host: string;
  manifest: PackedFile;
  packs: readonly MusicPackSummary[];
  credit: MusicCredit;
}

const VINDSVEPT: MusicCollection = {
  id: 'vindsvept',
  folder: 'Vindsvept',
  host: 'https://assets.atlas-vtt.dev/starter/vindsvept-1/',
  manifest: { key: 'manifest-2.json', bytes: 66265, sha256: 'ab9c09047eb8bfea98d2d321c3270464264890dc3bef6abd71f029514652c255' },
  packs: [
    { id: 'tavern', name: 'Tavern and town', tracks: 32, bytes: 83975147, seconds: 6944 },
    { id: 'journey', name: 'Journey and adventure', tracks: 60, bytes: 157936364, seconds: 13077 },
    { id: 'wilds', name: 'Forest and fae', tracks: 40, bytes: 108537544, seconds: 8983 },
    { id: 'calm', name: 'Rest and reflection', tracks: 50, bytes: 140030362, seconds: 11593 },
    { id: 'sorrow', name: 'Sorrow and farewell', tracks: 59, bytes: 158810305, seconds: 13145 },
    { id: 'mystery', name: 'Mystery and magic', tracks: 39, bytes: 104398201, seconds: 8652 },
    { id: 'dread', name: 'Dread and darkness', tracks: 24, bytes: 62892384, seconds: 5204 },
    { id: 'battle', name: 'Battle and glory', tracks: 37, bytes: 94932844, seconds: 7879 },
    { id: 'winter', name: 'Winter and yule', tracks: 18, bytes: 47586048, seconds: 3940 },
    { id: 'realms', name: 'Ambient soundscapes', tracks: 6, bytes: 262035217, seconds: 21600 },
  ],
  credit: { name: 'Vindsvept', url: 'https://vindsvept.se', videoCredit: 'Music by Vindsvept – released under CC-BY 4.0. www.youtube.com/Vindsvept' },
};

const SCOTT_BUCKLEY: MusicCollection = {
  id: 'scott-buckley',
  folder: 'Scott Buckley',
  host: 'https://assets.atlas-vtt.dev/starter/scott-buckley-1/',
  manifest: { key: 'manifest.json', bytes: 40988, sha256: '76fd704b62ef4decc041a1ab419f63b9e75bc0d73d69999c059328611d22d7e4' },
  packs: [
    { id: 'tavern', name: 'Tavern and town', tracks: 10, bytes: 23725501, seconds: 1963 },
    { id: 'journey', name: 'Journey and adventure', tracks: 48, bytes: 144496470, seconds: 11908 },
    { id: 'calm', name: 'Rest and reflection', tracks: 49, bytes: 168569399, seconds: 13891 },
    { id: 'sorrow', name: 'Sorrow and farewell', tracks: 17, bytes: 60186596, seconds: 4960 },
    { id: 'mystery', name: 'Mystery and magic', tracks: 18, bytes: 62731866, seconds: 5172 },
    { id: 'dread', name: 'Dread and darkness', tracks: 14, bytes: 55213330, seconds: 4551 },
    { id: 'battle', name: 'Battle and glory', tracks: 24, bytes: 62395021, seconds: 5141 },
    { id: 'winter', name: 'Winter and yule', tracks: 9, bytes: 27262583, seconds: 2247 },
    { id: 'realms', name: 'Ambient soundscapes', tracks: 8, bytes: 38546861, seconds: 3177 },
    { id: 'stars', name: 'Stars and starships', tracks: 18, bytes: 70974740, seconds: 5851 },
    { id: 'neon', name: 'Neon and chrome', tracks: 19, bytes: 64531038, seconds: 5317 },
  ],
  credit: { name: 'Scott Buckley', url: 'https://www.scottbuckley.com.au', videoCredit: 'Music by Scott Buckley – released under CC-BY 4.0. www.scottbuckley.com.au' },
};

/** In the order the offer lists them. */
export const MUSIC_COLLECTIONS: readonly MusicCollection[] = [VINDSVEPT, SCOTT_BUCKLEY];
