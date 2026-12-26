import '../setup/obsidianDom';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { setLocale } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';
import { companions, type Companion } from '../../src/app/updates/companions/CompanionRegistry';
import { FetchedNotes } from '../../src/app/updates/notes/fetchedNotes';
import { ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY, PartRecord } from '../../src/app/updates/partRecords';
import { UpdatesStore, watchedParts } from '../../src/app/updates/updatesStore';
import { UpdateWatch } from '../../src/app/updates/UpdateWatch';
import { UpdatesWindow, type UpdatesActions } from '../../src/app/updates/window/UpdatesWindow';
import bundle from '../../src/app/changelog/recentReleases.json';
import { THEME } from './sidePanesHarness';
import { LANGUAGES, describeMisfits, textMisfits } from './textFit';

/**
 * Every language Atlas speaks, in the updates window, at a wide, a middle and a narrow window: no text spills out of
 * its box, is cut off without an ellipsis, or lies on a control or on other text. The window stands in Obsidian's
 * modal as `UpdatesModal` puts it there.
 */
const WINDOWS = [{ width: 1440, height: 900 }, { width: 760, height: 900 }, { width: 480, height: 860 }] as const;
const h = React.createElement;
const settle = (ms = 300): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function companion(id: string, name: string, installed: string, extra: Partial<Companion> = {}): Companion {
  return { id, name, maker: { official: true }, repository: `atlas-vtt/${id}`, installed, needsApi: { major: 0, minor: 3 }, icon: null, notes: [{ version: installed, markdown: '- Choose how pages pair up in the two-page layout, so maps printed across facing pages line up.' }], ...extra };
}

const CHANGELOG = '# Changelog\n\n## 1.4.0\n\n### New\n\n- **Fog banks:** They drift with the wind and thin out in the sun.\n\n## 1.3.0\n\n- Installed.';

/** The window over Atlas, Books, a community companion with an update waiting, and one that needs a newer Atlas. */
async function openWindow(initialId: string | null, solo: boolean): Promise<Element> {
  const installed = bundle.version;
  if (!solo) {
    companions.signIn(companion('atlas-books', 'Books', '0.1.4'));
    companions.signIn(companion('weather-fx', 'Example Weather with a long name', '1.3.0', { maker: { official: false, author: 'A community author' } }));
    companions.signIn(companion('fog', 'Fog', '1.0.0', { needsApi: { major: 0, minor: 9 }, maker: { official: false, author: 'Someone' } }));
  }
  const storage = new Map<string, unknown>([[ATLAS_ACKNOWLEDGED_KEY, '0.23.0'], [COMPANIONS_ACKNOWLEDGED_KEY, { 'atlas-books': '0.1.3', 'weather-fx': '1.3.0', fog: '1.0.0' }]]);
  const acknowledged = new PartRecord({ load: (key) => storage.get(key), save: (key, value) => { storage.set(key, value); } }, ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY);
  const published: Record<string, string> = { 'atlas-vtt': '0.26.0', 'weather-fx': '1.4.0' };
  const watch = new UpdateWatch({ parts: () => watchedParts(installed, companions), readPublished: async (part) => published[part.id] ?? null, enabled: () => true, online: () => true, announced: { get: () => '99.0.0', raise: () => undefined }, announce: () => undefined, now: () => Date.now() - 5 * 60_000 });
  await watch.check();
  const store = new UpdatesStore({ installed, bundle, companions, watch, acknowledged, settings: { get: () => true, onChange: () => () => undefined } as never });
  const fetched = new FetchedNotes(async () => ({ status: 200, text: CHANGELOG }));
  const actions: UpdatesActions = { checkAgain: () => undefined, install: () => undefined, updateAtlas: () => undefined, setShowAfterUpdates: () => undefined, close: () => undefined };
  render(h('div', { className: 'modal-container' },
    h('div', { className: 'modal atlas-vtt-plugin atlas-native-modal atlas-updates-modal', style: { position: 'relative' } },
      h('div', { className: 'modal-close-button' }), h('div', { className: 'modal-header' }, h('div', { className: 'modal-title' })),
      h('div', { className: 'modal-content' }, h(UpdatesWindow, { store, fetched, actions, initialId })))));
  await act(async () => { await settle(); });
  // Earlier versions open, so their link and notes are measured too.
  const earlier = document.querySelector<HTMLButtonElement>('.atlas-updates__earlier');
  if (earlier) await act(async () => { earlier.click(); await settle(100); });
  return document.querySelector('.atlas-updates-modal')!;
}

/** Controls of the window that stand outside it, as a footer that cannot wrap pushes them. */
function outside(root: Element): string[] {
  const frame = root.getBoundingClientRect();
  return [...root.querySelectorAll('a, button, [role="switch"]')].flatMap((control) => {
    const box = control.getBoundingClientRect();
    const out = box.left < frame.left - 1 || box.right > frame.right + 1 || box.top < frame.top - 1 || box.bottom > frame.bottom + 1;
    return out && box.width > 0 && !control.closest('.atlas-updates__body, .atlas-updates__list') ? [`outside the window: "${(control.textContent || control.getAttribute('aria-label') || '').trim()}"`] : [];
  });
}

const STATES: ReadonlyArray<{ name: string; id: string | null; solo: boolean }> = [
  { name: 'Atlas just updated, an update waiting', id: 'atlas-vtt', solo: false },
  { name: 'a community companion waiting', id: 'weather-fx', solo: false },
  { name: 'a companion that needs a newer Atlas', id: 'fog', solo: false },
  { name: 'only Atlas', id: null, solo: true },
];

describe('the updates window fits every language', () => {
  const style = document.createElement('style');
  // Obsidian centres what stands in a button.
  style.textContent = `button { display: inline-flex; align-items: center; justify-content: center; }${THEME}${css}`;

  beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
  afterAll(() => {
    MotionGlobalConfig.skipAnimations = false;
    setLocale('en', TRANSLATIONS);
  });
  beforeEach(() => {
    document.body.className = 'theme-dark';
    document.head.append(style);
  });
  afterEach(() => {
    cleanup();
    companions.clear();
    style.remove();
  });

  it("fills Obsidian's modal from edge to edge, with every entry at the sidebar's start", async () => {
    await page.viewport(1440, 900);
    const root = await openWindow('atlas-vtt', false);
    const box = (selector: string): DOMRect => root.querySelector(selector)!.getBoundingClientRect();
    const frame = root.getBoundingClientRect();
    expect(box('.atlas-updates__side').top - frame.top).toBeLessThan(3);
    expect(frame.bottom - box('.atlas-updates__footer').bottom).toBeLessThan(3);
    const starts = [...root.querySelectorAll('.atlas-updates__entry')].map((entry) => entry.firstElementChild!.getBoundingClientRect().left - entry.getBoundingClientRect().left);
    expect(starts).toHaveLength(4);
    for (const start of starts) expect(start).toBeLessThan(12);
  });

  for (const language of LANGUAGES) {
    it(`fits in ${language}`, async () => {
      setLocale(language, TRANSLATIONS);
      const found: string[] = [];
      for (const size of WINDOWS) {
        await page.viewport(size.width, size.height);
        for (const state of STATES) {
          try {
            const root = await openWindow(state.id, state.solo);
            found.push(...[...describeMisfits(textMisfits(root)), ...outside(root)].map((line) => `${state.name} @${size.width}: ${line}`));
          } finally {
            cleanup();
            companions.clear();
          }
        }
      }
      expect([...new Set(found)]).toEqual([]);
    }, 600_000);
  }
});
