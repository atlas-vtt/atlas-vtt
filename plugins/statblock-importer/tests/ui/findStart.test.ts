// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasSource } from '../../src/atlas/atlas';
import type { GameSystem } from '../../src/atlas/gameSystems';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { storedSystem, type SystemChoice } from '../../src/extract/bookSystem';
import type { BookEntry } from '../../src/store/bookEntry';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ExtractView } from '../../src/ui/scan/ExtractView';
import { initialViewer } from '../../src/ui/scan/book/viewerState';
import { atlasWith, bookPdf, tokenLibrary } from '../scanJob/scanFixtures';
import { memoryLastSystem } from '../scanJob/scanJobFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const SHA = 'f'.repeat(64);
const FIVE_E = 'builtin:5e-2024-monster';
const PF2E: GameSystem = { id: 'builtin:lantern', name: 'Lantern and Blade', roles: [{ name: 'Creature', templateId: 'builtin:pf2e-creature' }, { name: 'Hazard', templateId: 'builtin:pf2e-hazard' }] };
const DND: GameSystem = { id: 'builtin:dnd5e', name: 'Fifth age', roles: [{ name: 'Monster', templateId: FIVE_E }, { name: 'NPC', templateId: FIVE_E }] };
const SHIPS = 'ships-5q0fqc';
const TEMPLATES = templatesFrom([{ path: 'atlas-vtt/statblock-templates/Ships.atlastemplate', name: 'Ships', text: JSON.stringify({ ...templatesFrom([]).find((template) => template.id === FIVE_E)?.raw, id: SHIPS }) }]);

let mounted: { root: Root; host: HTMLElement } | null = null;
afterEach(() => {
  if (mounted) act(() => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
});

interface Start {
  /** Atlas's game systems; `null` for an Atlas before API 0.3, which names none. */
  readonly systems?: readonly GameSystem[] | null;
  /** Atlas's collections; the first is its default. */
  readonly collections?: readonly { readonly id: string; readonly name: string; readonly systemId?: string }[];
  /** The book's own choice. */
  readonly own?: SystemChoice;
  /** The last book's choice. */
  readonly last?: SystemChoice;
  /** The template the book's scanned pages are read into. */
  readonly scannedFor?: string | null;
}

/** The Extract tab of a book never read. */
async function startCard({ systems = [PF2E, DND], collections = [{ id: 'c1', name: 'Monsters' }], own, last, scannedFor = null }: Start = {}): Promise<{ host: HTMLElement; start: ReturnType<typeof vi.fn> }> {
  const start = vi.fn();
  const snapshot = atlasWith({ systems: systems && (() => systems), tokens: tokenLibrary(collections) });
  const atlas: AtlasSource = { subscribe: () => () => undefined, getSnapshot: () => snapshot, templates: () => Promise.resolve(TEMPLATES) };
  const entry = { collectionId: null, ...(own ? { system: own } : {}) } as unknown as BookEntry;
  const system = storedSystem({ entry: () => entry, choose: () => Promise.resolve() }, bookPdf(SHA, 'Book.pdf', 4), memoryLastSystem(last));
  const { session } = sessionStandIn({ extractable: true, atlas, system, scannedFor: () => scannedFor, extract: () => ({ start }) }, { extracted: false });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ExtractView, { viewer: initialViewer(0), dispatch: () => undefined }) }));
    await Promise.resolve();
  });
  return { host, start };
}

const findButton = (host: HTMLElement): HTMLButtonElement | undefined => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Find statblocks');
const shown = (host: HTMLElement): string | null | undefined => host.querySelector('[role="combobox"]')?.textContent;

/** The open list as it reads: headings as `# heading`, a line as `---`, options by their label. */
function listed(host: HTMLElement): string[] {
  act(() => host.querySelector<HTMLButtonElement>('[role="combobox"]')?.click());
  const list = [...(host.querySelector('[role="listbox"]')?.children ?? [])].map((each) => (each.getAttribute('role') === 'separator' ? '---' : each.getAttribute('role') === 'option' ? each.textContent ?? '' : `# ${each.textContent ?? ''}`));
  act(() => host.querySelector<HTMLButtonElement>('[role="combobox"]')?.click());
  return list;
}

function pick(host: HTMLElement, label: string): void {
  act(() => host.querySelector<HTMLButtonElement>('[role="combobox"]')?.click());
  const option = [...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find((each) => each.textContent === label);
  if (!option) throw new Error(`no option "${label}"`);
  act(() => option.click());
}

describe('the start of Extract for a book never read', () => {
  it('lists Atlas\'s game systems, then the user\'s own templates, then another system, and finds nothing on a first book until one is chosen', async () => {
    const { host, start } = await startCard();
    expect(listed(host)).toEqual(['# Game systems', 'Lantern and Blade', 'Fifth age', '# Your templates', 'Ships', '---', 'Another system']);
    expect([shown(host), findButton(host)?.disabled]).toEqual(['Choose a game system', true]);
    pick(host, 'Lantern and Blade');
    act(() => findButton(host)?.click());
    expect(start).toHaveBeenCalledWith({ kind: 'system', systemId: PF2E.id });
  });

  it('reads into one of the user\'s templates alone, or for another system', async () => {
    const { host, start } = await startCard();
    pick(host, 'Ships');
    act(() => findButton(host)?.click());
    expect(start).toHaveBeenLastCalledWith({ kind: 'template', templateId: SHIPS });
    pick(host, 'Another system');
    act(() => findButton(host)?.click());
    expect(start).toHaveBeenLastCalledWith({ kind: 'another' });
  });

  it('offers the system of Atlas\'s default collection first, before the last book\'s, and the book\'s own before either', async () => {
    const collections = [{ id: 'c1', name: 'Fenwatch', systemId: PF2E.id }];
    const fromCollection = await startCard({ collections, last: { kind: 'system', systemId: DND.id } });
    expect([shown(fromCollection.host), findButton(fromCollection.host)?.disabled]).toEqual(['Lantern and Blade', false]);
    act(() => mounted?.root.unmount());
    mounted = null;
    expect(shown((await startCard({ last: { kind: 'system', systemId: DND.id } })).host)).toBe('Fifth age');
    act(() => mounted?.root.unmount());
    mounted = null;
    expect(shown((await startCard({ collections, own: { kind: 'template', templateId: SHIPS } })).host)).toBe('Ships');
  });

  it('passes over a choice of a system Atlas no longer names, or of a built-in template beside Atlas\'s systems', async () => {
    const { host } = await startCard({ own: { kind: 'system', systemId: 'deleted-preset' }, last: { kind: 'template', templateId: 'builtin:cairn-creature' } });
    expect([shown(host), findButton(host)?.disabled]).toEqual(['Choose a game system', true]);
  });

  it('offers every template, as before, from an Atlas that names no game systems', async () => {
    const { host, start } = await startCard({ systems: null, last: { kind: 'template', templateId: 'builtin:cairn-creature' } });
    const options = listed(host);
    expect(options).toEqual(expect.arrayContaining(['Cairn', 'Ships', 'Another system']));
    expect(options.filter((each) => each.startsWith('#') || each === '---')).toEqual([]);
    expect(shown(host)).toBe('Cairn');
    act(() => findButton(host)?.click());
    expect(start).toHaveBeenCalledWith({ kind: 'template', templateId: 'builtin:cairn-creature' });
  });

  it('says that scanned pages are read for one system only, once one is chosen that does not read into it', async () => {
    const { host } = await startCard({ scannedFor: FIVE_E, last: { kind: 'system', systemId: DND.id } });
    expect(host.textContent).not.toContain('Scanned pages are read for');
    pick(host, 'Lantern and Blade');
    expect(host.textContent).toContain('Scanned pages are read for 5E (2024 rules) only.');
  });
});
