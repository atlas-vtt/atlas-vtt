/** Obsidian's API as the importer's tests need it, on real DOM elements. Obsidian's YAML helpers are `yaml` underneath, so the mock parses for real. */
import { parse as parseYamlImpl, stringify as stringifyYamlImpl } from 'yaml';

/** Obsidian's key scope: handlers by modifiers and key; the most recently pushed scope is asked first. */
export class Scope {
  keys: Array<{ modifiers: string[]; key: string; func: (event: KeyboardEvent) => unknown }> = [];
  constructor(public parent?: Scope) {}
  register(modifiers: string[], key: string, func: (event: KeyboardEvent) => unknown) {
    const handler = { modifiers, key, func };
    this.keys.push(handler);
    return handler;
  }
  unregister(handler: unknown): void {
    this.keys = this.keys.filter((candidate) => candidate !== handler);
  }
}

export class Keymap {
  /** The pane an event asks for: Ctrl (Cmd on macOS) or a middle click a tab, with Alt a split, with Alt and Shift a window. */
  static isModEvent(event?: MouseEvent | KeyboardEvent | null): 'tab' | 'split' | 'window' | boolean {
    if (!event) return false;
    const mod = Platform.isMacOS ? event.metaKey : event.ctrlKey;
    if (mod && event.altKey) return event.shiftKey ? 'window' : 'split';
    if (mod || (event instanceof MouseEvent && event.button === 1)) return 'tab';
    return false;
  }
}

export class App {
  vault: any;
  workspace: any;
  fileManager: any;
  metadataCache: any;
  scope = new Scope();
  /** Scopes pushed and not yet popped, most recent last. */
  keymap = {
    scopes: [] as Scope[],
    pushScope(scope: Scope): void { this.scopes.push(scope); },
    popScope(scope: Scope): void { this.scopes = this.scopes.filter((candidate) => candidate !== scope); },
  };
  /** Obsidian's device-local storage of the vault, kept in memory. */
  localStorage = new Map<string, unknown>();
  constructor() {}
  loadLocalStorage(key: string): unknown {
    return this.localStorage.get(key) ?? null;
  }
  saveLocalStorage(key: string, data: unknown): void {
    if (data === null) this.localStorage.delete(key);
    else this.localStorage.set(key, data);
  }
}

/**
 * As Obsidian's (1.15): the data file is `data.json` in the plugin's folder (`manifest.dir`), read and written through the
 * vault's adapter. `loadData` never throws: `null` where there is no file, `undefined` where it does not parse or cannot be
 * read. `saveData` writes the JSON indented and swallows a failure.
 */
export class Plugin {
  constructor(readonly app: any = new App(), readonly manifest: any = { id: 'plugin', dir: '.obsidian/plugins/plugin', version: '1.0.0' }) {}

  private get dataPath(): string {
    return normalizePath(`${this.manifest.dir}/data.json`);
  }

  async loadData(): Promise<unknown> {
    try {
      return JSON.parse(await this.app.vault.adapter.read(this.dataPath));
    } catch {
      return (await this.app.vault.adapter.exists(this.dataPath)) ? undefined : null;
    }
  }

  async saveData(data: unknown): Promise<void> {
    try {
      await this.app.vault.adapter.write(this.dataPath, JSON.stringify(data, undefined, 2));
    } catch {
      // Obsidian logs nothing either.
    }
  }
}

export class WorkspaceLeaf {
  view: any;
  app: any;
  constructor() {
    this.view = null;
    this.app = null;
  }
}

export class View {
  leaf: WorkspaceLeaf;
  app: any;
  containerEl: HTMLElement;
  scope: Scope | null = null;
  navigation = false;

  constructor(leaf: WorkspaceLeaf) {
    this.leaf = leaf;
    this.app = (leaf as any)?.app ?? (leaf as any)?.view?.app ?? {};
    this.containerEl = document.createElement('div');
  }

  getState(): Record<string, unknown> {
    return {};
  }

  async setState(_state: unknown, _result: unknown): Promise<void> {}

  setEphemeralState(_state: unknown): void {}
}

export class ItemView extends View {
  contentEl: HTMLElement;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.contentEl = document.createElement('div');
  }
}

/** A markdown note view: the importer only asks whether a view is one. */
export class MarkdownView extends ItemView {}

export class TAbstractFile {
  path: string;
  name: string;
  parent: TFolder | null;

  constructor(path = '') {
    this.path = path;
    this.name = path.split('/').pop() || '';
    this.parent = null;
  }
}

export class TFile extends TAbstractFile {
  extension: string;
  basename: string;
  stat = { ctime: 0, mtime: 0, size: 0 };

  constructor(path = '') {
    super(path);
    const parts = this.name.split('.');
    this.extension = parts.length > 1 ? parts[parts.length - 1] || '' : '';
    this.basename = parts.length > 1 ? parts.slice(0, -1).join('.') : this.name;
  }
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[];

  constructor(path = '') {
    super(path);
    this.children = [];
  }

  isRoot(): boolean {
    return this.path === '' || this.path === '/';
  }
}

/** The window Obsidian would show a notice or open a modal in now: the one it counts active, where a test sets one. */
function activeDocumentNow(): Document | null {
  const active: unknown = Reflect.get(globalThis, 'activeWindow');
  return active ? (active as Window).document : null;
}

export class Notice {
  /** Every message shown, oldest first, for a test to read and clear. */
  static shown: string[] = [];
  /** The document each was shown in, as Obsidian picks it, where a test made a window active. */
  static shownIn: (Document | null)[] = [];
  /** The messages shown as elements, with what they hold (a button), oldest first. */
  static fragments: DocumentFragment[] = [];
  // Keep a signature close to Obsidian's constructor.
  constructor(message: string | DocumentFragment, _timeout?: number) {
    Notice.shown.push(typeof message === 'string' ? message : message.textContent ?? '');
    if (typeof message !== 'string') Notice.fragments.push(message);
    Notice.shownIn.push(activeDocumentNow());
  }
  hide(): void {}
}

/** As Obsidian's: one kind of slash, and the composed form of every character. */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/').normalize('NFC');
}

export function getLanguage(): string {
  return 'en';
}

export function parseYaml(source: string): unknown {
  return parseYamlImpl(source);
}

export function stringifyYaml(value: unknown): string {
  return stringifyYamlImpl(value);
}

export class Modal {
  app: unknown;
  contentEl: HTMLElement;
  modalEl: HTMLElement;
  titleEl: HTMLElement;

  constructor(app?: unknown) {
    this.app = app;
    this.contentEl = document.createElement('div');
    this.modalEl = document.createElement('div');
    this.titleEl = document.createElement('div');
  }

  /** The document each modal opened in, as Obsidian picks it, where a test made a window active. */
  static openedIn: (Document | null)[] = [];
  readonly containerEl: HTMLElement = document.createElement('div');

  setTitle(title: string): this { this.titleEl.textContent = title; return this; }
  open(): void { Modal.openedIn.push(activeDocumentNow()); }
  close(): void {}
  onOpen(): void {}
  onClose(): void {}
}

/** Obsidian's prompt of suggestions: a modal with a search field; the tests choose items directly. */
export class SuggestModal<T> extends Modal {
  emptyStateText = '';
  inputEl: HTMLInputElement = document.createElement('input');
  /** Never read: present so a subclass's item type is used. */
  protected readonly item?: T;
  setPlaceholder(placeholder: string): void { this.inputEl.placeholder = placeholder; }
}

export interface FuzzyMatch<T> {
  item: T;
  match: { score: number; matches: Array<[number, number]> };
}

export class FuzzySuggestModal<T> extends SuggestModal<FuzzyMatch<T>> {}

/** A suggestion list under an input; the tests drive only its construction and closing. */
export class AbstractInputSuggest<T> {
  constructor(public app: App, public inputEl: HTMLInputElement) {}
  close(): void {}
  protected getSuggestions(_query: string): T[] | Promise<T[]> {
    return [];
  }
}

export const Platform = {
  isMacOS: false,
  isWin: false,
  isLinux: false,
  isDesktop: true,
  isDesktopApp: true,
  isMobile: false,
};

/** Obsidian's menu: the items it was given, and where it was shown; the last one shown is `Menu.shown`. */
export class MenuItem {
  title = '';
  icon: string | null = null;
  handler: ((event: MouseEvent | KeyboardEvent) => unknown) | null = null;
  disabled = false;
  checked: boolean | null = null;
  label = false;
  setTitle(title: string): this { this.title = title; return this; }
  setDisabled(disabled: boolean): this { this.disabled = disabled; return this; }
  setChecked(checked: boolean | null): this { this.checked = checked; return this; }
  setIsLabel(label: boolean): this { this.label = label; return this; }
  setIcon(icon: string | null): this { this.icon = icon; return this; }
  setSection(_section: string): this { return this; }
  onClick(handler: (event: MouseEvent | KeyboardEvent) => unknown): this { this.handler = handler; return this; }
}

export class Menu {
  static shown: Menu | null = null;
  items: MenuItem[] = [];
  position: { x: number; y: number } | null = null;
  private readonly hideCallbacks: (() => unknown)[] = [];
  addItem(build: (item: MenuItem) => unknown): this {
    const item = new MenuItem();
    build(item);
    this.items.push(item);
    return this;
  }
  addSeparator(): this { return this; }
  onHide(callback: () => unknown): void { this.hideCallbacks.push(callback); }
  hide(): this {
    for (const callback of this.hideCallbacks.splice(0)) callback();
    return this;
  }
  showAtPosition(position: { x: number; y: number }): this {
    this.position = position;
    Menu.shown = this;
    return this;
  }
  showAtMouseEvent(event: MouseEvent): this {
    return this.showAtPosition({ x: event.clientX, y: event.clientY });
  }
}

/** The API version the tests run against: always the current one, so a setting tab is built from its definitions. */
export function requireApiVersion(_version: string): boolean {
  return true;
}

/** A button beside a setting: what it shows and says, and what a press does. */
export class ExtraButtonComponent {
  icon = '';
  tooltip = '';
  handler: (() => unknown) | null = null;
  setIcon(icon: string): this { this.icon = icon; return this; }
  setTooltip(tooltip: string): this { this.tooltip = tooltip; return this; }
  onClick(handler: () => unknown): this { this.handler = handler; return this; }
}

/** A row of a setting tab, as the tests read it: its name, description and buttons. */
export class Setting {
  name = '';
  desc = '';
  buttons: ExtraButtonComponent[] = [];
  constructor(public containerEl?: HTMLElement) {}
  setName(name: string): this { this.name = name; return this; }
  setDesc(desc: string): this { this.desc = desc; return this; }
  setHeading(): this { return this; }
  addExtraButton(build: (button: ExtraButtonComponent) => unknown): this {
    const button = new ExtraButtonComponent();
    build(button);
    this.buttons.push(button);
    return this;
  }
  addToggle(_build: (toggle: unknown) => unknown): this { return this; }
}

/** A plugin's page of settings: Obsidian keeps what `getSettingDefinitions` gave at the last `update`, as the tests read it. */
export class PluginSettingTab {
  containerEl: HTMLElement = document.createElement('div');
  settingItems: unknown[] = [];
  constructor(public app: App, public plugin: Plugin) {}
  getSettingDefinitions(): unknown[] { return []; }
  update(): void { this.settingItems = this.getSettingDefinitions(); }
  display(): void {}
}

/** Obsidian's component: what it registers runs as it unloads. */
export class Component {
  loaded = false;
  private readonly cleanups: (() => void)[] = [];
  load(): void {
    this.loaded = true;
  }
  unload(): void {
    this.loaded = false;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }
  register(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }
}

/** Obsidian's Markdown renderer, rendering here only the text: a paragraph of each block, as written. */
export const MarkdownRenderer = {
  async render(_app: unknown, markdown: string, el: HTMLElement, _sourcePath: string, _component: Component): Promise<void> {
    for (const block of markdown.split(/\n{2,}/)) el.appendChild(Object.assign(el.ownerDocument.createElement('p'), { textContent: block }));
  },
};
