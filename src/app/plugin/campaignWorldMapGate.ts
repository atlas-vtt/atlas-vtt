import type { App, TAbstractFile } from 'obsidian';
import { CampaignFiles, type CampaignStorage } from '../campaigns/CampaignFiles';
import { CampaignPlay } from '../campaigns/campaignPlay';
import { onPlayedCampaignChange } from '../campaigns/playedCampaign';
import { CampaignService } from '../campaigns/CampaignService';
import { worldMapsOf } from '../campaigns/worldMaps';
import { readFogEdge, sameFogEdge } from '../fog/fogEdge';
import type { WorldMapAnswer, WorldMapGate } from '../online/gm/book/worldMapGate.ts';
import { atlasPlayerSettings, everyoneSharesVision } from '../online/gm/atlasLighting.ts';
import { decodeMaskAlpha, type MaskDecoder } from '../online/gm/exploredMaskAlpha.ts';
import { VaultMemoryStore } from '../online/gm/memory/VaultMemoryStore.ts';
import { MAX_BOOK_MAPS } from '../online/protocol/index.ts';
import { LatestRequestQueue } from '../services/latestRequestQueue';
import { SettingsService } from '../services/SettingsService';
import { worldMapTree } from '../services/worldMapTree';
import { WorldMapReads, type PlayerMemories, type WorldMapRead } from '../services/worldMapReads';
import { tableControlsStore } from '../stores/tableControlsStore';
import { toBase64 } from '../utils/base64';
import { REFRESH_ASSETS, SCENE_THUMBNAIL_UPDATED } from '../services/assetEvents';

const PNG_DATA_URL = 'data:image/png;base64,';

/** Whether every player sees the party's memory now. */
const shared = (app: App): boolean => everyoneSharesVision(atlasPlayerSettings(app), tableControlsStore.getState().playMode);

/** What the world map was last read from, whose changes may change it: its scene files, the notes its pins link, the folders of the players' memories read, and the images its scenes name but lack. */
interface Watched {
  readonly scenes: ReadonlySet<string>;
  readonly notes: ReadonlySet<string>;
  readonly memoryFolders: ReadonlySet<string>;
  readonly images: ReadonlySet<string>;
}

const NOTHING_WATCHED: Watched = { scenes: new Set(), notes: new Set(), memoryFolders: new Set(), images: new Set() };

/** What players of campaign `playing` saved of the world map's floors (`VaultMemoryStore`), and the folders read for it, into `folders`. */
function campaignMemories(app: App, playing: string, storage: () => CampaignStorage | undefined, folders: Set<string>): PlayerMemories {
  const store = new VaultMemoryStore(app, playing, () => false, (id) => storage()?.pathOf(id) ?? null);
  return {
    shared: () => shared(app),
    of: async (floor) => {
      const folder = store.folderOf(floor);
      if (folder === null) return new Map();
      folders.add(folder);
      const players = await store.players(floor);
      const saved = await Promise.all(players.map(async (player) => [player, await store.read(floor, player)] as const));
      return new Map(saved.flatMap(([player, png]) => (png == null ? [] : [[player, `${PNG_DATA_URL}${toBase64(png)}`] as const])));
    },
  };
}

/**
 * The world map is the one of the campaign this device plays, with its other world maps and the scenes their pins lead into:
 * none while it plays none. It may be another whenever another campaign (or none) is played, a
 * campaign changes, the asset index or a scene's artwork changes, one of its scenes is saved (its
 * pins may lead elsewhere now, its fog or the party's memory may be other), a player's memory of one
 * of its floors is saved, a note its pins link is written (it may be a quest now, or have its id), or
 * the GM's fog edge, Shared vision or play mode changes, or an image a scene of it names but lacks
 * comes. A world map the campaign names that is no map or scene of the library with an image (deleted,
 * or a scene that shows none) is `no-image`, which the GM is told. What was read is kept for the next
 * read (`WorldMapReads`, its memories read with `decode`). Reads asked for while one runs come to one
 * more (`LatestRequestQueue`, which a read that never ends holds up for a while only), which reads the
 * campaign played when it starts and answers them all. A read keeps what it read and has its files
 * watched only while no read started after it: one that ran so long that the next started meanwhile
 * changes neither.
 */
export function campaignWorldMapGate(
  app: App,
  play: () => CampaignPlay = () => CampaignPlay.forApp(app),
  storage: () => CampaignStorage | undefined = () => CampaignFiles.forApp(app),
  decode: MaskDecoder = decodeMaskAlpha,
): WorldMapGate {
  let watched = NOTHING_WATCHED;
  const reads = new WorldMapReads(decode);
  const readWorldMap = async (read: WorldMapRead): Promise<{ answer: WorldMapAnswer; watched: Watched }> => {
    const campaigns = storage();
    const playing = play().playing();
    const campaign = campaigns === undefined || playing === null ? undefined : new CampaignService(campaigns).get(playing);
    const assetId = campaign?.pinsMap ?? campaign?.worldMap;
    if (playing === null || assetId === undefined) return { answer: null, watched: NOTHING_WATCHED };
    const memoryFolders = new Set<string>();
    const tree = await worldMapTree(app, assetId, MAX_BOOK_MAPS, read, campaignMemories(app, playing, storage, memoryFolders), campaign === undefined ? undefined : worldMapsOf(campaign));
    return { answer: tree.tree ?? 'no-image', watched: { scenes: new Set(tree.scenePaths), notes: new Set(tree.notePaths), memoryFolders, images: new Set(read.waiting) } };
  };
  const queue = new LatestRequestQueue();
  let latest: Promise<WorldMapAnswer> = Promise.resolve(null);
  let started = 0;
  return {
    worldMap: () => {
      const asked = queue.run(async () => {
        const mine = ++started;
        const read = reads.begin();
        try {
          const result = await readWorldMap(read);
          if (mine === started) watched = result.watched;
          return result;
        } finally {
          if (mine === started) read.keep();
        }
      }).then((read) => (read === null ? latest : read.answer));
      latest = asked;
      return asked;
    },
    onChange: (listener) => {
      const inFolder = (path: string): boolean => watched.memoryFolders.has(path.slice(0, path.lastIndexOf('/')));
      const fileChanged = (file: TAbstractFile, oldPath?: string): void => {
        if ([file.path, oldPath].some((path) => path !== undefined && (watched.scenes.has(path) || inFolder(path) || watched.images.has(path)))) listener();
      };
      // A map's or scene's artwork may be another once the asset index changed or one of its scenes was saved.
      const refs = [
        app.workspace.on(REFRESH_ASSETS, () => listener()),
        app.workspace.on(SCENE_THUMBNAIL_UPDATED, (mapPath: string) => {
          if (watched.scenes.has(mapPath)) listener();
        }),
      ];
      const fileRefs = [
        app.vault.on('create', (file) => fileChanged(file)),
        app.vault.on('modify', (file) => fileChanged(file)),
        app.vault.on('rename', (file, oldPath) => fileChanged(file, oldPath)),
        app.vault.on('delete', (file) => fileChanged(file)),
      ];
      // A linked note may have become a quest, or been given its id.
      const noteRef = app.metadataCache.on('changed', (file) => {
        if (watched.notes.has(file.path)) listener();
      });
      const stopCampaigns = onPlayedCampaignChange(app, listener, play, storage);
      const settings = SettingsService.forApp(app);
      let edge = readFogEdge(settings?.get('fogEdge'));
      let sharing = shared(app);
      const sharingChanged = (): void => {
        if (shared(app) === sharing) return;
        sharing = !sharing;
        listener();
      };
      const stopSettings = settings?.onChange(() => {
        sharingChanged();
        const next = readFogEdge(settings.get('fogEdge'));
        if (sameFogEdge(next, edge)) return;
        edge = next;
        listener();
      });
      const stopMode = tableControlsStore.subscribe(sharingChanged);
      return () => {
        stopMode();
        stopSettings?.();
        stopCampaigns();
        app.metadataCache.offref(noteRef);
        for (const ref of refs) app.workspace.offref(ref);
        for (const ref of fileRefs) app.vault.offref(ref);
      };
    },
  };
}
