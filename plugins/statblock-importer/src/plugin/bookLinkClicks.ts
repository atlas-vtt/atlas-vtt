import { Keymap, MarkdownView, type App, type Plugin, type TFile } from 'obsidian';
import { linkTextAt, splitLinkText } from './noteLinks';

/**
 * A click on a note's link to a page or highlight of a library book opens the book in its Atlas panel at that place,
 * rather than in Obsidian's PDF view: in reading view and in live preview, heard before Obsidian hears it. Mod-click
 * and the middle button are left to Obsidian, and so is every link while the setting is off or Atlas has no panels.
 */

export interface BookLinkWays {
  /** The setting is on and Atlas shows panels. */
  readonly enabled: () => boolean;
  /** The library book whose PDF is `file`, by its hash; `null` for none. */
  readonly bookOf: (file: TFile) => string | null;
  /** The library book whose PDF is missing and last lay where a link that finds no file points (`BookLibrary.lostAt`). */
  readonly lostAt: (linkpath: string) => string | null;
  readonly openAt: (sha256: string, subpath: string) => void;
}

/** What of CodeMirror's view of a live preview a click is read with. */
interface SourceView {
  posAtDOM(node: Node): number;
  readonly state: { readonly doc: { lineAt(pos: number): { readonly from: number; readonly text: string } } };
}

const READING_LINK = 'a.internal-link';
const LIVE_LINK = '.cm-hmd-internal-link, .cm-link, .cm-url';

function sourceViewOf(view: MarkdownView): SourceView | null {
  const cm: unknown = Reflect.get(view.editor, 'cm');
  const posAtDOM: unknown = cm ? Reflect.get(cm, 'posAtDOM') : null;
  return typeof posAtDOM === 'function' ? (cm as SourceView) : null;
}

/** The link a click lands on, and the note it is in; `null` for none. */
function linkOf(app: App, target: Element): { readonly linkText: string; readonly sourcePath: string } | null {
  const view = app.workspace.getLeavesOfType('markdown').map((leaf) => leaf.view).find((each): each is MarkdownView => each instanceof MarkdownView && each.containerEl.contains(target)) ?? null;
  const sourcePath = view?.file?.path ?? app.workspace.getActiveFile()?.path ?? '';
  const anchor = target.closest(READING_LINK);
  const href = anchor?.getAttribute('data-href') ?? anchor?.getAttribute('href');
  if (href) return { linkText: href, sourcePath };
  const live = target.closest(LIVE_LINK);
  const source = live && view ? sourceViewOf(view) : null;
  if (!live || !source) return null;
  const pos = source.posAtDOM(live);
  const line = source.state.doc.lineAt(pos);
  const linkText = linkTextAt(line.text, pos - line.from);
  return linkText ? { linkText, sourcePath } : null;
}

/** The book and place a click opens; `null` where it is Obsidian's to open. */
export function bookLinkOf(app: App, event: MouseEvent, ways: BookLinkWays): { readonly sha256: string; readonly subpath: string } | null {
  if (event.button !== 0 || Keymap.isModEvent(event) || !ways.enabled()) return null;
  const target: unknown = event.target;
  const closest: unknown = target ? Reflect.get(target, 'closest') : null;
  if (typeof closest !== 'function') return null;
  const link = linkOf(app, target as Element);
  if (!link) return null;
  const { path, subpath } = splitLinkText(link.linkText);
  const file = app.metadataCache.getFirstLinkpathDest(path, link.sourcePath);
  // A book whose PDF is missing opens all the same: its panel says so and offers to find the PDF.
  const sha256 = file ? (file.extension.toLowerCase() === 'pdf' ? ways.bookOf(file) : null) : ways.lostAt(path);
  return sha256 ? { sha256, subpath } : null;
}

/** Follows clicks on links in every window of the workspace. */
export function followBookLinks(plugin: Plugin, ways: BookLinkWays): void {
  const { app } = plugin;
  const listen = (doc: Document): void => {
    // A press on the link is taken too, so live preview neither moves its cursor into the link nor opens it itself.
    plugin.registerDomEvent(doc, 'mousedown', (event) => {
      if (bookLinkOf(app, event, ways)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, { capture: true });
    plugin.registerDomEvent(doc, 'click', (event) => {
      const link = bookLinkOf(app, event, ways);
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      ways.openAt(link.sha256, link.subpath);
    }, { capture: true });
  };
  listen(activeDocument);
  plugin.registerEvent(app.workspace.on('window-open', (win) => listen(win.doc)));
}
