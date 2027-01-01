import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PlaceInbox } from '../../read/placeInbox';
import { useAtlas, usePanel, useViewChoices } from './PanelContext';
import { useExtractionStateOr } from '../scan/useExtraction';
import { PagesProvider } from '../read/PagesContext';
import { PageTurnProvider, useSettingsPageTurns } from '../read/PageTurnContext';
import { pageTurnSounds } from '../read/pageTurnSound';
import { useBookPages, useStatblockNames } from './useBookPages';
import { BookHeader } from './BookHeader';
import { ImportProgress } from './ImportProgress';
import { BookCheatSheet } from '../read/BookCheatSheet';
import { useWindowCheatSheet } from '../read/cheatSheetState';
import { ReaderView } from '../read/ReaderView';
import { useHandoutKey } from '../show/useHandoutKey';
import { useBookOnlyShape } from './useBookOnlyShape';
import { useViewKeys } from './useViewKeys';
import { usePanelLayout } from './usePanelLayout';
import { extractsIn } from '../../plugin/extracts';
import { offeredTools, toolOf, toolReady, type ToolId } from '../tools/readerTools';
import { ToolsProvider, type PagesTool, type Tools } from '../tools/ToolsContext';
import { ToolHosts, ToolHostsProvider } from '../tools/toolHosts';
import { NO_END, TOOL_VIEWS } from '../tools/toolViews';
import { shownLayout } from './shownLayout';
import { useToolElsewhere } from './viewTools';

/**
 * A book in its panel: its top row and the reader, on one spread of pages that opens on the page last looked at and
 * stays where it is as tools come and go. A floating panel too narrow for two pages shows one. A book opens reading, with
 * no tool on; one tool at a time is turned on and off from the reader's bar, and Escape leaves it once nothing inside
 * it is open. A reading for statblocks that starts turns their extraction on; a link followed into the book leaves any
 * tool and shows the place. A session that extracts no statblocks offers no extraction, and its reader knows no
 * statblock names. Floating with no tool on, the book may show only its pages (`data-book-only`), its bars over them,
 * in a panel of their shape, which a page or two chosen gives.
 */
export function BookShell({ inbox }: { inbox: PlaceInbox }): React.JSX.Element {
  const { session: job, settings, keys, kept, view, close, stash } = usePanel();
  const atlas = useAtlas();
  const extracts = extractsIn(job);
  const statblocks = useStatblockNames(job);
  const importing = useExtractionStateOr((state) => state.saving.kind === 'saving', false);
  const drafted = useExtractionStateOr((state) => state.draft !== null, false);
  const [chosenTool, setActive] = useState<ToolId | null>(kept?.tool ?? null);
  const offered = useMemo(() => offeredTools(extracts, atlas), [extracts, atlas]);
  // A tool whose part of Atlas went is off.
  const active = offered.some((each) => each.id === chosenTool) ? chosenTool : null;
  const tool = active ? toolOf(active) : null;
  const whole = tool?.place === 'whole';
  // The view's own choices: the book's, kept in its reader record, for the book's view (`viewChoices.ts`).
  const choices = useViewChoices();
  const { layout: chosen, zen: bookOnly } = useSyncExternalStore(choices.subscribe, choices.getSnapshot);
  const root = useRef<HTMLDivElement>(null);
  const panel = usePanelLayout(root);
  const floating = panel.mode === 'floating';
  const onlyBook = active === null && bookOnly;
  const layout = shownLayout(chosen, panel.narrow, bookOnly);
  const { viewer, dispatch, pages } = useBookPages(job, layout, kept?.zoom ?? null, choices, kept?.page ?? null);
  // What the next view of the book finds (`keptView.ts`).
  useEffect(() => {
    if (!kept) return;
    kept.tool = active;
    kept.zoom = viewer.zoom;
    kept.page = viewer.page;
  }, [kept, active, viewer.zoom, viewer.page]);
  useBookOnlyShape(onlyBook, layout);

  useEffect(() => (active === null ? undefined : keys.useEscape(() => {
    setActive(null);
    return true;
  }, 'tool')), [keys, active]);
  useEffect(() => {
    let before = job.getStatus().stage?.kind;
    return job.subscribe(() => {
      const stage = job.getStatus().stage?.kind;
      if (extracts && stage === 'reading' && before !== 'reading' && choices.keepsBook) setActive('statblocks');
      before = stage;
    });
  }, [job, extracts, choices]);
  useEffect(() => inbox.subscribe(() => setActive(null)), [inbox]);
  // After the cut worker shuts down for 90 s of idleness, re-warm it once on the first pointer move over a page while a cut tool is open.
  useEffect(() => {
    const cutOuts = job.cutOuts;
    const element = root.current;
    if (!cutOuts || !element || (active !== 'tokens' && active !== 'statblocks')) return undefined;
    const onMove = (event: PointerEvent): void => {
      if (cutOuts.needsWake() && (event.target as Element | null)?.closest('.asi-book-page')) cutOuts.wake();
    };
    element.addEventListener('pointermove', onMove, { passive: true });
    return () => element.removeEventListener('pointermove', onMove);
  }, [job, active]);

  // One view of the book has a tool on at a time: in another, the tools say so and stay off.
  const elsewhere = useToolElsewhere(job, view?.number ?? 1, active !== null);
  const tools = useMemo((): Tools => ({
    active,
    offered: offered.map((each) => (elsewhere ? { tool: each, ready: false, why: 'reader.tool.otherView' as const } : { tool: each, ready: toolReady(each, extracts, drafted) })),
    toggle: (id) => setActive((current) => (current === id ? null : elsewhere ? current : id)),
  }), [active, offered, extracts, drafted, elsewhere]);
  const { open: helpOpen, openSheet, closeSheet, toggleSheet } = useWindowCheatSheet(root);
  useHandoutKey(keys, { canToggle: offered.some((each) => each.id === 'show') && !elsewhere, onToggle: () => tools.toggle('show'), disabled: importing });
  useViewKeys(keys, { close, stash, view, page: viewer.page, disabled: importing });
  useEffect(() => keys.useHelp((held) => {
    if (importing) return false;
    if (helpOpen) {
      closeSheet();
      return true;
    }
    if (held) return false;
    openSheet();
    return true;
  }), [keys, importing, helpOpen, openSheet, closeSheet]);
  const View = active ? TOOL_VIEWS[active] : null;
  const onPages: PagesTool | null = tool && !whole && View ? { tool, render: (end) => <View viewer={viewer} dispatch={dispatch} end={end} /> } : null;
  const turns = useSettingsPageTurns(settings, pageTurnSounds, root);
  // One set for the top row, where the tools stand, and the reader, whose pages and bar they draw in.
  const hosts = useMemo(() => new ToolHosts(), []);
  return (
    <PagesProvider value={pages}>
      <PageTurnProvider value={turns}>
        <ToolsProvider value={tools}>
          <ToolHostsProvider value={hosts}>
            <div ref={root} className="asi-scan asi-book-shell" data-reading={!whole || undefined} data-tool={active ?? undefined} data-panel={panel.mode ?? undefined} data-narrow={panel.narrow || undefined} data-book-only={(floating && onlyBook) || undefined}>
              <BookHeader whole={whole} extracts={extracts} inert={importing} showHelp={!(floating && onlyBook)} onHelp={toggleSheet} />
              <div className="asi-scan__body" inert={importing}>
                {whole && View ? <View viewer={viewer} dispatch={dispatch} end={NO_END} /> : <ReaderView inbox={inbox} compact={panel.compact} floating={floating} zen={floating && onlyBook} statblocks={statblocks} tool={onPages} />}
              </div>
              {importing && <ImportProgress tokensOnly={!extracts} />}
              <BookCheatSheet open={helpOpen} onClose={closeSheet} root={root} />
            </div>
          </ToolHostsProvider>
        </ToolsProvider>
      </PageTurnProvider>
    </PagesProvider>
  );
}
