import { MarkdownView, type App, type Plugin, type View } from 'obsidian';
import { characterNoteTabs, onCharacterNoteTabs } from './characterNoteTabs';
import { NoteTabs } from './NoteTabs';

const managers = new WeakMap<App, NoteTabViews>();

/** Puts the tabs of characters' notes on every Markdown view that shows one, in every window and in note previews. */
export class NoteTabViews {
  static forApp(app: App): NoteTabViews | undefined {
    return managers.get(app);
  }

  private readonly views = new Map<MarkdownView, NoteTabs>();
  /** Views outside the workspace (a note preview), which are followed until they are let go. */
  private readonly outside = new Set<MarkdownView>();
  private stopTabs: (() => void)[] = [];

  constructor(private readonly app: App) {
    managers.set(app, this);
  }

  /** Follows a view outside the workspace; one that shows no Markdown note is passed over. */
  follow(view: View): void {
    if (!(view instanceof MarkdownView)) return;
    this.outside.add(view);
    this.refresh();
  }

  letGo(view: View): void {
    if (view instanceof MarkdownView && this.outside.delete(view)) this.refresh();
  }

  /** Listens to every registered tab, also to those registered later. */
  followTabs(): void {
    for (const stop of this.stopTabs) stop();
    this.stopTabs = characterNoteTabs().map((tab) => tab.onChange(this.app, () => this.refresh()));
    this.refresh();
  }

  refresh(): void {
    const seen = new Set(this.outside);
    this.app.workspace.iterateAllLeaves(({ view }) => {
      if (view instanceof MarkdownView) seen.add(view);
    });
    for (const view of seen) {
      const tabs = this.views.get(view) ?? new NoteTabs(this.app, view);
      this.views.set(view, tabs);
      tabs.update();
    }
    for (const [view, tabs] of this.views) {
      if (seen.has(view)) continue;
      tabs.detach();
      this.views.delete(view);
    }
  }

  release(): void {
    for (const stop of this.stopTabs) stop();
    for (const tabs of this.views.values()) tabs.detach();
    this.views.clear();
    managers.delete(this.app);
  }
}

/** Starts the tabs of characters' notes; Atlas unloading takes them off. */
export function registerNoteTabViews(plugin: Plugin): void {
  const { workspace } = plugin.app;
  const views = new NoteTabViews(plugin.app);
  const refresh = (): void => views.refresh();
  plugin.registerEvent(workspace.on('layout-change', refresh));
  plugin.registerEvent(workspace.on('active-leaf-change', refresh));
  plugin.registerEvent(workspace.on('file-open', refresh));
  // Said a moment before the popout's own `layout-change`: until then its notes' tabs would be drawn in a window that is gone.
  plugin.registerEvent(workspace.on('window-close', refresh));
  plugin.register(onCharacterNoteTabs(() => views.followTabs()));
  plugin.register(() => views.release());
  workspace.onLayoutReady(() => views.followTabs());
}
