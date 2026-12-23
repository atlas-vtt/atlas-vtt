import 'obsidian';
import type { Component, EditorSuggest, EventRef, Menu, Plugin, PluginManifest, TAbstractFile, TFile, View } from 'obsidian';

/**
 * Obsidian members that exist at runtime but are missing from the public
 * typings. Declared once here so call sites stay type-checked instead of
 * casting to `any`. Anything listed is undocumented API: guard optional
 * members before use.
 */
declare module 'obsidian' {
  interface App {
    /** Identifies the vault on this device; names device-local databases such as the map tile cache. */
    appId: string;
    openWithDefaultApp(path: string): void;
    showInFolder(path: string): void;
    /** Community plugin registry: diagnostics in issue reports, and the plugins of Atlas's optional modules (`modules/`). */
    plugins?: {
      plugins: Record<string, Plugin>;
      enabledPlugins: Set<string>;
      /** The installed plugins, enabled or not, by id. */
      manifests?: Record<string, PluginManifest>;
      enablePluginAndSave?(id: string): Promise<boolean>;
    };
    /** Active theme name, empty for the default theme; the elements holding the theme's CSS and the enabled snippets'. */
    customCss?: {
      theme?: string;
      /** Installed community themes, by name. */
      themes?: Record<string, unknown>;
      setTheme?(name: string): void;
      styleEl?: HTMLStyleElement | null;
      extraStyleEls?: HTMLStyleElement[];
    };
    /** Renders `![[file]]` embeds and hover previews of non-markdown files, by extension. */
    embedRegistry?: EmbedRegistry;
    /** Core plugin registry; read only to tell the GM what Obsidian Sync leaves out. */
    internalPlugins?: {
      getEnabledPluginById?(id: 'sync'): ObsidianSyncPlugin | null;
    };
  }

  /** What Obsidian Sync's plugin holds; every member may be gone in another version of Obsidian. */
  interface ObsidianSyncPlugin {
    /** Set once its settings are read from its database, after the layout. */
    dataLoaded?: boolean;
    /** The remote vault; empty until Sync is set up on this device. */
    vaultId?: string | null;
    filter?: {
      /** Whether Sync carries this path, by its file type and the excluded folders. */
      allowSyncFile?(path: string, isFolder: boolean): boolean;
    };
  }

  /** What Obsidian hands an embed creator: where to render and which link asked for it. */
  interface EmbedContext {
    app: App;
    containerEl: HTMLElement;
    linktext: string;
    sourcePath: string;
    depth: number;
    /** Set for embeds in notes (reading view and live preview); unset in hover previews. */
    showInline?: boolean;
  }

  /** An embed: Obsidian adds it as a child of the note's component and then calls `loadFile`. */
  interface FileEmbed extends Component {
    loadFile(): Promise<void>;
  }

  /** Returns null to let Obsidian show its plain file embed. */
  type EmbedCreator = (context: EmbedContext, file: TFile, subpath: string) => FileEmbed | null;

  interface EmbedRegistry {
    /** Throws when the extension already has an embed. */
    registerExtension(extension: string, creator: EmbedCreator): void;
    unregisterExtension(extension: string): void;
    isExtensionRegistered(extension: string): boolean;
  }

  interface FileManager {
    /** Opens Obsidian's rename prompt for `file`. */
    promptForFileRename?(file: TAbstractFile): void;
  }

  /** View of the core file explorer (`file-explorer` leaves); check for it at runtime before use. */
  interface FileExplorerView extends View {
    revealInFolder(file: TAbstractFile): void;
  }

  interface MarkdownPostProcessorContext {
    /** The renderer's sizer, inside the view, embed or hover popover it draws in; a section is post-processed before it is attached there. */
    containerEl?: HTMLElement;
  }

  interface MarkdownPreviewView {
    /** Knows which lines of the note a drawn element came from. */
    renderer?: { getSectionInfo(element: HTMLElement): { lineStart: number } | null };
  }

  interface TextFileView {
    /** Set by a change, until the view's save (two seconds later, or asked for) has started. */
    dirty?: boolean;
    /** Whether a save of the view is being written to its file. */
    readonly saving?: boolean;
  }

  interface Vault {
    /** A setting of the vault's `app.json` or `appearance.json` (`accentColor`: a hex colour, `''` for the theme's own). */
    getConfig?(key: string): unknown;
    /** Writes a setting and applies it as Obsidian's own settings do (`accentColor` recolours every window). */
    setConfig?(key: string, value: unknown): void;
    /** A setting changed: written by `setConfig` or read from its file after another device's sync. */
    on(name: 'config-changed', callback: (key: string) => unknown, ctx?: unknown): EventRef;
  }

  interface WorkspaceLeaf {
    containerEl: HTMLElement;
    tabHeaderEl?: HTMLElement;
  }

  interface Workspace {
    /** A detached leaf meant for popover-style views; not part of any workspace split. */
    getLeafPopover?(): WorkspaceLeaf | undefined;
    /** Renders `leaf` into `container`, turning it into a popover view for the leaf. */
    openPopover?(
      leaf: WorkspaceLeaf,
      container: HTMLElement | ShadowRoot,
      options?: { focus?: boolean },
    ): void;

    /** Editor suggesters in the order they are asked; the first that triggers wins. */
    editorSuggest?: {
      suggests: EditorSuggest<unknown>[];
    };

    on(
      name: 'link-menu',
      callback: (menu: Menu, linktext: string, sourcePath: string) => unknown,
      ctx?: unknown,
    ): EventRef;
  }
}
