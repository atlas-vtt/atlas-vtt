// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, planAssetDelete } from '../../src/app/services/assetDelete';
import { TokenStatblockLinkService } from '../../src/app/services/TokenStatblockLinkService';
import { deleteConfirmation } from '../../src/app/packages/components/asset-manager/utils/deleteConfirmation';
import { createInMemoryApp, parseFrontmatter, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/ui/notice', () => ({ showNotice: () => undefined }));

/**
 * A statblock note shows the art of a token linked to it as its picture. Deleting that token
 * trashes the art, so the delete takes the picture out of the note as unlinking the token does,
 * and its confirmation says so: the GM asked for that write. A picture that stays is left alone.
 */

const NOTE = 'Bestiary/Goblin.md';
const RED = 'atlas-vtt/assets/goblin-red.webp';
const GREEN = 'atlas-vtt/assets/goblin-green.webp';
const PORTRAIT = 'Artwork/goblin.webp';
const NOTE_LINE = 'The statblock note “Goblin” stops showing that art.';

let vault: InMemoryApp;
let assets: AssetService;
let links: TokenStatblockLinkService;

async function setup(noteText = '---\nstatblock: true\nname: Goblin\n---\nA goblin.'): Promise<void> {
  vault = createInMemoryApp({ files: { [NOTE]: noteText, [RED]: 'RED', [GREEN]: 'GREEN', [PORTRAIT]: 'ART' } });
  vault.app.workspace = { ...vault.app.workspace, trigger: vi.fn() };
  // The cache follows the note's text, as Obsidian's does once it has parsed a write.
  vault.app.metadataCache.getFileCache = (file: TFile) => {
    const text = vault.files.get(file.path);
    return text === undefined ? null : { frontmatter: parseFrontmatter(text) };
  };
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  links = TokenStatblockLinkService.getInstance(vault.app);
}

beforeEach(() => {
  AssetService.resetInstance();
  Reflect.set(TokenStatblockLinkService, 'instance', null);
});

const token = (name: string, imagePath: string): Promise<Asset> => assets.addTokenAsset({ name, imagePath, tags: [], collection: AssetService.defaultCollectionId() });
const picture = (): unknown => parseFrontmatter(vault.files.get(NOTE)!)?.image;

async function remove(asset: Asset): Promise<string[]> {
  const plan = await planAssetDelete(vault.app, assets, [asset.id]);
  await carryOutAssetDelete(vault.app, assets, plan);
  return [deleteConfirmation(plan).message].flat();
}

it('takes the deleted art out of the note that shows it, and says so', async () => {
  await setup();
  const red = await token('Goblin', RED);
  await links.linkTokenToStatblock(RED, NOTE);
  expect(picture()).toBe(RED);

  const message = await remove(red);

  expect(message).toEqual(['It goes to the trash.', 'The token’s art file goes with it.', NOTE_LINE]);
  expect(picture()).toBeUndefined();
  expect(vault.files.has(RED)).toBe(false);
});

it('shows the art of a token still linked in its place', async () => {
  await setup();
  const red = await token('Goblin', RED);
  await token('Green goblin', GREEN);
  await links.linkTokenToStatblock(RED, NOTE);
  await links.linkTokenToStatblock(GREEN, NOTE);

  const message = await remove(red);

  expect(message).toContain(NOTE_LINE);
  expect(picture()).toBe(GREEN);
});

it('leaves a note whose picture is art another token keeps', async () => {
  await setup();
  const red = await token('Goblin', RED);
  await token('Goblin chief', RED);
  await links.linkTokenToStatblock(RED, NOTE);

  const message = await remove(red);

  expect(message).toEqual(['It goes to the trash.']);
  expect(picture()).toBe(RED);
});

it('leaves a note whose picture is its own', async () => {
  await setup(`---\nstatblock: true\nname: Goblin\nimage: ${PORTRAIT}\n---\nA goblin.`);
  const red = await token('Goblin', RED);
  await links.linkTokenToStatblock(RED, NOTE);

  const message = await remove(red);

  expect(message).toEqual(['It goes to the trash.', 'The token’s art file goes with it.']);
  expect(picture()).toBe(PORTRAIT);
});
