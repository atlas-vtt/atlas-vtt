// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, carryOutCollectionDelete, planAssetDelete, planCollectionDelete } from '../../src/app/services/assetDelete';
import { TokenStatblockLinkService } from '../../src/app/services/TokenStatblockLinkService';
import { collectionDeleteConfirmation, deleteConfirmation } from '../../src/app/packages/components/asset-manager/utils/deleteConfirmation';
import { createInMemoryApp, interceptWrites, parseFrontmatter, type InMemoryApp } from '../mocks/inMemoryVault';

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
const NOTE_LINE = 'The statblock note “Goblin” stops showing the deleted art.';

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

it('a collection delete takes its art out of a note outside the collection and lets one inside go to the trash as it was', async () => {
  const inside = 'atlas-vtt/collections/Fen/statblocks/Green goblin.md';
  const insideText = '---\nstatblock: true\nname: Green goblin\n---\n';
  await setup();
  await assets.createCollection('Fen');
  await vault.app.vault.create(inside, insideText);
  await assets.addTokenAsset({ name: 'Goblin', imagePath: RED, tags: [], collection: 'Fen' });
  await assets.addTokenAsset({ name: 'Green goblin', imagePath: GREEN, tags: [], collection: 'Fen' });
  await links.linkTokenToStatblock(RED, NOTE);
  await links.linkTokenToStatblock(GREEN, inside);
  const trashedAs: (string | undefined)[] = [];
  interceptWrites(vault.app.fileManager, 'trashFile', () => { trashedAs.push(vault.files.get(inside)); });

  const plan = await planCollectionDelete(vault.app, assets, ['Fen']);
  await carryOutCollectionDelete(vault.app, assets, ['Fen'], plan);

  expect([collectionDeleteConfirmation([{ id: 'Fen', name: 'Fen' }], plan, { count: 0, pdfsKept: 0, pdfsTrashed: 0 }).message].flat()).toContain(NOTE_LINE);
  expect(picture()).toBeUndefined();
  expect(trashedAs[0]).toContain(`image: ${GREEN}`);
  expect(vault.files.has(inside)).toBe(false);
});

/** The GM puts `image` into the note; Obsidian's cache has not parsed that edit yet. */
function changePictureUnseen(image: string): void {
  const cached = parseFrontmatter(vault.files.get(NOTE)!);
  vault.app.metadataCache.getFileCache = () => ({ frontmatter: cached });
  vault.files.set(NOTE, vault.files.get(NOTE)!.replace(/^image: .*$/m, `image: ${image}`));
}

it('leaves a picture the GM put into the note while the delete was under way', async () => {
  await setup();
  const red = await token('Goblin', RED);
  await links.linkTokenToStatblock(RED, NOTE);
  const plan = await planAssetDelete(vault.app, assets, [red.id]);
  changePictureUnseen(PORTRAIT);

  await carryOutAssetDelete(vault.app, assets, plan);

  expect(picture()).toBe(PORTRAIT);
});

it('an unlink leaves a picture the GM put into the note that the cache has not seen yet', async () => {
  await setup();
  await token('Goblin', RED);
  await links.linkTokenToStatblock(RED, NOTE);
  changePictureUnseen(PORTRAIT);

  await links.unlinkToken(RED, { notice: false });

  expect(picture()).toBe(PORTRAIT);
});
