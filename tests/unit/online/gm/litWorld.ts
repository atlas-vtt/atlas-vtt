import { CampaignPlay } from '../../../../src/app/campaigns/campaignPlay';
import { floorMemoryFolder } from '../../../../src/app/campaigns/exploredFolders';
import { WorldMaps } from '../../../../src/app/online/gm/book/worldMap.ts';
import { WorldMapForms } from '../../../../src/app/online/gm/book/worldMapForms.ts';
import type { WorldMapFile } from '../../../../src/app/online/gm/book/worldMapLevels.ts';
import { WorldMapSigns } from '../../../../src/app/online/gm/book/worldMapSigns.ts';
import type { MaskAlpha, MaskDecoder } from '../../../../src/app/online/gm/exploredMaskAlpha.ts';
import { campaignWorldMapGate } from '../../../../src/app/plugin/campaignWorldMapGate';
import { editScene, path, vaultWithEvents } from '../../../helpers/worldMapVault';
import type { InMemoryApp } from '../../../mocks/inMemoryVault';
import { memoryCampaigns } from '../../../mocks/memoryCampaigns';
import { fakeStoring } from './fakeStoring.ts';
import { png } from './fakeTable.ts';

/** The folder of the campaign `name`, as `memoryCampaigns` places its file. */
export const campaignFolder = (name: string): string => `atlas-vtt/campaigns/${name}`;
export const PARTY = 'data:image/png;base64,iVBORw0KGgo=';
/** What Ana, Ben and Cal each saved of the world map: a PNG of their own, told apart by its bytes. */
export const ANA_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1]);
export const BEN_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 2, 2]);
export const CAL_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 3, 3, 3]);
const halves = (left: number, right: number): MaskAlpha => ({ width: 2, height: 1, alpha: new Uint8Array([left, right]) });
const dataUrl = (bytes: Uint8Array): string => `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
/** The party remembers all of the world map, Ana its left half, Ben and Cal its right half. */
const MEMORIES = new Map([[PARTY, halves(255, 255)], [dataUrl(ANA_PNG), halves(255, 0)], [dataUrl(BEN_PNG), halves(0, 255)], [dataUrl(CAL_PNG), halves(0, 255)]]);
export const decode: MaskDecoder = (mask) => Promise.resolve(MEMORIES.get(mask) ?? null);

/** Where the campaign `name` keeps what its players explored of the world map. */
export const worldMemories = (name: string): string => floorMemoryFolder(campaignFolder(name), path('World'), null);

/**
 * The world map lit, a token with sight on it, readable pins at (200, 200) and (900, 500), and what
 * each player of campaign `one` explored of it: Ana and Ben.
 */
export async function litWorld(): Promise<InMemoryApp> {
  const memory = vaultWithEvents();
  for (const note of ['Notes/Keep.md', 'Notes/Far.md', 'Notes/Lore.md']) memory.files.set(note, '');
  editScene(memory, 'World', (scene) => {
    scene.state.lighting = { enabled: true, ambient: 0 };
    scene.state.exploredMask = PARTY;
    (scene.state.objects as Record<string, unknown>).tokens = { hero: { id: 'hero', kind: 'character', name: 'Hero', x: 10, y: 10, vision: { enabled: true } } };
    const { pins } = scene.state.objects;
    pins['pin-6'] = { id: 'pin-6', kind: 'pin', x: 200, y: 200, notePath: 'Notes/Keep.md', readable: true };
    pins['pin-9'] = { id: 'pin-9', kind: 'pin', x: 900, y: 500, notePath: 'Notes/Far.md', readable: true };
  });
  await memory.app.vault.createBinary(`${worldMemories('one')}/ana.png`, ANA_PNG.buffer);
  await memory.app.vault.createBinary(`${worldMemories('one')}/ben.png`, BEN_PNG.buffer);
  return memory;
}

const IMAGE = new Uint8Array(png(1000, 1000));

/** What each player's page, drawing veils, is handed of campaign `one`'s world map once it is read. */
export async function handed(memory: InMemoryApp, players: readonly string[]): Promise<Map<string, WorldMapFile | null | undefined>> {
  const play = CampaignPlay.forApp(memory.app);
  play.play('one');
  const gate = campaignWorldMapGate(memory.app, () => play, () => memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }]), decode);
  const maps = new WorldMaps({
    stat: () => ({ mtime: 1, size: IMAGE.length }),
    readImage: () => Promise.resolve({ bytes: IMAGE, mime: 'image/png' }),
    source: () => gate.worldMap(),
    read: () => undefined,
    stored: fakeStoring(),
  });
  const forms = new WorldMapForms(maps, new WorldMapSigns(() => 'c'.repeat(24)));
  for (const player of players) forms.draws(player, { tiles: true, fog: true });
  const online = new Set(players);
  const until = Date.now() + 2000;
  while (!forms.read(online, new Map()) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 0));
  return new Map(players.map((player) => [player, forms.of(player)]));
}

/** Where the signs a player is handed stand, in world pixels across (the world is 1,200 wide). */
export const signsAcross = (file: WorldMapFile | null | undefined): number[] => (file?.map.signs ?? []).map((sign) => Math.round(sign.x * 1200));
