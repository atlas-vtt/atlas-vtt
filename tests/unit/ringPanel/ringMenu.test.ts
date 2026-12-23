// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { AssetService } from '../../../src/app/services/AssetService';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { deleteRing, ringMenuEntries, tokensWearing } from '../../../src/app/ringPanel/ringMenu';
import type { ContextMenuEntry } from '../../../src/app/react/components/context-menu/AtlasContextMenu';

const libraries: RingLibrary[] = [];
afterEach(() => {
  for (const library of libraries.splice(0)) library.destroy();
  document.body.replaceChildren();
  Reflect.set(AssetService, 'instance', null);
});

async function setup() {
  Reflect.set(AssetService, 'instance', null);
  const vault = createInMemoryApp();
  vault.app.workspace.trigger = vi.fn();
  const library = RingLibrary.forApp(vault.app);
  libraries.push(library);
  await library.load();
  const embers = await library.add({ name: 'Embers', picture: 'ring.png', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' }, { 'ring.png': new ArrayBuffer(4) });
  const assets = AssetService.getInstance(vault.app);
  await assets.addTokenAssets([
    { id: 'a', name: 'Imp', imagePath: 'a.png', tags: [], collection: 'Default', look: { ring: embers.ring.id } },
    { id: 'b', name: 'Bat', imagePath: 'b.png', tags: [], collection: 'Default', look: { ring: embers.ring.id, colour: '#086ddd' } },
    { id: 'c', name: 'Cat', imagePath: 'c.png', tags: [], collection: 'Default', look: { ring: 'atlas:oak' } },
  ]);
  return { app: vault.app, library, embers };
}

const labels = (entries: ContextMenuEntry[]): string[] => entries.flatMap((entry) => (entry.type === 'item' ? [entry.label] : []));

describe('a ring\'s right-click', () => {
  it('counts the tokens that wear a ring', async () => {
    const { app, embers } = await setup();
    expect(tokensWearing(app, embers.ring.id)).toBe(2);
    expect(tokensWearing(app, 'atlas:oak')).toBe(1);
  });

  it('offers built-in rings only "Use for new tokens", which sets the default ring', async () => {
    const { app, library, embers } = await setup();
    const useForNew = vi.fn();
    const actions = { useForNew, rename: vi.fn(), adjustOpening: vi.fn() };
    expect(labels(ringMenuEntries(app, library.get('atlas:oak'), actions))).toEqual(['Use for new tokens']);
    expect(labels(ringMenuEntries(app, null, actions))).toEqual(['Use for new tokens']);
    const own = ringMenuEntries(app, embers, actions);
    expect(labels(own)).toEqual(['Use for new tokens', 'Rename', 'Tags…', 'Adjust opening…', 'Delete']);
    const first = own[0];
    if (first?.type === 'item') await first.onClick();
    expect(useForNew).toHaveBeenCalledWith(embers);
  });

  it('asks before deleting, saying how many tokens wear the ring, and deletes it only when confirmed', async () => {
    const { app, library, embers } = await setup();
    const asked = deleteRing(app, embers);
    await vi.waitFor(() => expect(document.querySelector('.atlas-text-dialog')).not.toBeNull());
    expect(document.body.textContent).toContain('Delete Embers?');
    expect(document.body.textContent).toContain('2 tokens wear it. They will show the default ring.');
    const confirm = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Delete')!;
    confirm.click();
    await asked;
    expect(library.get(embers.ring.id)).toBeNull();
  });

  it('keeps the ring when the question is cancelled', async () => {
    const { app, library, embers } = await setup();
    const asked = deleteRing(app, embers);
    await vi.waitFor(() => expect(document.querySelector('.atlas-text-dialog')).not.toBeNull());
    [...document.querySelectorAll('button')].find((button) => button.textContent === 'Cancel')!.click();
    await asked;
    expect(library.get(embers.ring.id)).not.toBeNull();
  });
});
