/** Obsidian's key scope: handlers by modifiers and key; the most recently pushed scope is asked first. */
export class Scope {
  keys: Array<{ modifiers: string[] | null; key: string | null; func: (event: KeyboardEvent) => unknown }> = [];
  constructor(public parent?: Scope) {}
  register(modifiers: string[] | null, key: string | null, func: (event: KeyboardEvent) => unknown) {
    const handler = { modifiers, key, func };
    this.keys.push(handler);
    return handler;
  }
  unregister(handler: unknown): void {
    this.keys = this.keys.filter((candidate) => candidate !== handler);
  }
  /**
   * As Obsidian's keymap asks a scope: the first matching handler that returns a value, or that names
   * a key or modifiers, ends the search (`false` then prevents the key's default); else the parent is asked.
   * `vkey` stands for Obsidian's key of the physical key (`KeyD` → `D`), whatever the layout types.
   */
  handleKey(event: KeyboardEvent): unknown {
    const info = { modifiers: keyModifiers(event), key: event.key, vkey: event.code.replace(/^(Key|Digit)/, '') };
    for (const handler of this.keys) {
      const modifiers = handler.modifiers && compileModifiers(handler.modifiers);
      const keyMatches = !handler.key || handler.key === info.vkey || handler.key.toLowerCase() === info.key.toLowerCase();
      if ((modifiers !== null && modifiers !== info.modifiers) || !keyMatches) continue;
      const result = handler.func(event);
      if (result !== undefined || handler.key !== null || handler.modifiers !== null) return result;
    }
    return this.parent?.handleKey(event);
  }
}
const compileModifiers = (modifiers: string[]): string =>
  modifiers.map((modifier) => modifier === 'Mod' ? (Platform.isMacOS ? 'Meta' : 'Ctrl') : modifier).sort().join(',');
const keyModifiers = (event: KeyboardEvent): string => compileModifiers([
  ...(event.ctrlKey ? ['Ctrl'] : []), ...(event.metaKey ? ['Meta'] : []), ...(event.altKey ? ['Alt'] : []), ...(event.shiftKey ? ['Shift'] : []),
]);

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
  /** As Obsidian does: any falsy value (`false`, `0`, `''`, null) clears the key instead of storing it. */
  saveLocalStorage(key: string, data: unknown): void {
    if (!data) this.localStorage.delete(key);
    else this.localStorage.set(key, data);
  }
}

export class Plugin {}

export class Component {
  private cleanups: Array<() => void> = [];
  load(): void {}
  onload(): void {}
  unload(): void {
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
  }
  onunload(): void {}
  register(cb: () => void): void {
    this.cleanups.push(cb);
  }
  registerDomEvent<K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, callback: (event: HTMLElementEventMap[K]) => unknown): void {
    el.addEventListener(type, callback);
    this.register(() => el.removeEventListener(type, callback));
  }
  /** As Obsidian's: the reference's own events take it off when the component unloads. */
  registerEvent(ref: { e?: { offref?: (ref: unknown) => void } }): void {
    this.register(() => ref.e?.offref?.(ref));
  }
  addChild<T>(child: T): T {
    return child;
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

/** As Obsidian's: a view is a Component, so what it registers runs when it closes. */
export class View extends Component {
  leaf: WorkspaceLeaf;
  app: any;
  containerEl: HTMLElement;
  scope: Scope | null = null;
  navigation = false;

  constructor(leaf: WorkspaceLeaf) {
    super();
    this.leaf = leaf;
    this.app = (leaf as any)?.app ?? (leaf as any)?.view?.app ?? {};
    this.containerEl = document.createElement('div');
  }

  getState(): Record<string, unknown> {
    return {};
  }

  async setState(_state: unknown, _result: unknown): Promise<void> {}

  setEphemeralState(_state: unknown): void {}

  /** As Obsidian's views (Components) listen: on any event target, the listener taken off when the view unloads. */
  registerDomEvent(el: EventTarget, type: string, callback: (event: Event) => unknown, options?: AddEventListenerOptions): void {
    el.addEventListener(type, callback, options);
  }
}

export class ItemView extends View {
  contentEl: HTMLElement;
  /** The header's action buttons, as `addAction` makes them. */
  actionsEl: HTMLElement;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.actionsEl = this.containerEl.createDiv({ cls: 'view-actions' });
    // As Obsidian's: the view's content lies in its container, and so in the window its leaf is in.
    this.contentEl = this.containerEl.createDiv({ cls: 'view-content' });
  }

  addAction(icon: string, title: string, callback: (evt: MouseEvent) => unknown): HTMLElement {
    const el = this.actionsEl.createEl('button', { cls: 'clickable-icon view-action', attr: { 'aria-label': title, 'data-icon': icon } });
    el.addEventListener('click', (event) => callback(event));
    return el;
  }
}

export class FileView extends ItemView {
  file: TFile | null;
  allowNoFile = false;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.file = null;
  }

  /** As Obsidian's: the file it shows. */
  getState(): Record<string, unknown> {
    return this.file ? { file: this.file.path } : {};
  }

  /** As Obsidian's: a state naming another file loads it, unloading the one shown. */
  async setState(state: unknown, _result: unknown): Promise<void> {
    const path = (state as { file?: unknown } | null)?.file;
    if (typeof path !== 'string' || path === this.file?.path) return;
    const file = this.app?.vault?.getAbstractFileByPath?.(path);
    if (!(file instanceof TFile)) return;
    if (this.file) await this.onUnloadFile(this.file);
    this.file = file;
    await this.onLoadFile(file);
  }

  async onLoadFile(_file: TFile): Promise<void> {}

  async onUnloadFile(_file: TFile): Promise<void> {}
}

/**
 * A markdown note view with the state pinned previews save: mode, ephemeral
 * state (cursor) and scroll. Like Obsidian, it only takes a scroll over once mounted.
 */
export class MarkdownView extends FileView {
  private mode: 'source' | 'preview' = 'source';
  /** Reading view; kept in the view's DOM in both modes, as Obsidian does. */
  previewMode = { containerEl: this.containerEl.createDiv({ cls: 'markdown-reading-view' }) };
  private eState: Record<string, unknown> = {};
  private scrollLine = 0;
  currentMode = {
    getScroll: (): number => this.scrollLine,
    applyScroll: (scroll: number): void => {
      this.scrollLine = scroll;
    },
  };

  getMode(): 'source' | 'preview' {
    return this.mode;
  }

  setMode(mode: 'source' | 'preview'): void {
    this.mode = mode;
  }

  getEphemeralState(): Record<string, unknown> {
    return { ...this.eState };
  }

  setEphemeralState(state: Record<string, unknown>): void {
    const rest = { ...state };
    delete rest.scroll;
    this.eState = rest;
  }
}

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

/** The desktop adapter; tests' vaults are in memory, so none is one. */
export class FileSystemAdapter {
  getBasePath(): string {
    return '';
  }
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[];

  constructor(path = '') {
    super(path);
    this.children = [];
  }
}

const noticeContainers = new WeakMap<Window, HTMLElement>();

/**
 * Obsidian's notice as its `app.js` (1.15) makes one: in the window Obsidian counts active (`activeWindow`), in that
 * window's notice container, which the main window makes and moves into the other window's body. Without a DOM
 * (the tests that run in Node) it has no element, as `showNotice` allows for.
 */
export class Notice {
  declare containerEl: HTMLElement;
  constructor(message: string | DocumentFragment, _timeout?: number) {
    if (typeof document === 'undefined') return;
    const win = activeWindow;
    let container = noticeContainers.get(win);
    // Obsidian keeps one container per window for good; a test that emptied the page starts with none.
    if (!container?.isConnected) {
      container = createDiv('notice-container');
      noticeContainers.set(win, container);
      win.document.body.appendChild(container);
    }
    this.containerEl = container.createDiv('notice');
    this.containerEl.createDiv('notice-message').append(message);
  }
  hide(): void {
    const container = this.containerEl?.parentElement;
    this.containerEl?.remove();
    if (container?.childElementCount === 0) container.remove();
  }
}

export interface RequestUrlParam {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** What a test answers Obsidian's requests with; unset, every request fails as it does without a network. */
export const requests: { answer: ((params: RequestUrlParam) => Promise<{ status: number; json: unknown }>) | null } = { answer: null };

export async function requestUrl(params: RequestUrlParam): Promise<any> {
  if (requests.answer !== null) return requests.answer(params);
  throw new Error('requestUrl not mocked in tests');
}

interface CachedHeading {
  heading: string;
  level: number;
  position: { start: { line: number } };
}

/** Obsidian's: what a link compares a heading by. */
export function stripHeading(heading: string): string {
  return heading.replace(/[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Resolves a `#heading` subpath against the cached headings as Obsidian's does:
 * every `#` starts a heading deeper than the one before, empty parts count for
 * nothing, and a heading containing `#` itself is never found by that text.
 */
export function resolveSubpath(cache: { headings?: CachedHeading[] }, subpath: string): { type: 'heading'; current: CachedHeading; start: { line: number } } | null {
  const parts = subpath.split('#').filter(Boolean);
  if (parts.length === 0) return null;
  let matched = 0;
  let level = 0;
  for (const heading of cache.headings ?? []) {
    if (heading.level <= level || stripHeading(heading.heading).toLowerCase() !== stripHeading(parts[matched]!).toLowerCase()) continue;
    matched++;
    level = heading.level;
    if (matched === parts.length) return { type: 'heading', current: heading, start: heading.position.start };
  }
  return null;
}

/** Obsidian's debounce: calls `callback` with the latest arguments `timeout` ms after the first call, or after the latest with `resetTimer`. */
export function debounce<T extends unknown[]>(callback: (...args: T) => unknown, timeout = 0, resetTimer = false): ((...args: T) => void) & { cancel(): void; run(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest: T | undefined;
  const fire = (): void => {
    timer = undefined;
    const args = latest;
    latest = undefined;
    if (args) callback(...args);
  };
  const debounced = (...args: T): void => {
    latest = args;
    if (timer !== undefined && !resetTimer) return;
    clearTimeout(timer);
    timer = setTimeout(fire, timeout);
  };
  const cancel = (): void => {
    clearTimeout(timer);
    timer = undefined;
    latest = undefined;
  };
  const run = (): void => {
    clearTimeout(timer);
    fire();
  };
  return Object.assign(debounced, { cancel, run });
}

export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/');
}

export function getLanguage(): string {
  return 'en';
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer;
}


/** Obsidian's Bases view; tests fill `data`, `config` and `allProperties` themselves. */
export abstract class BasesView extends Component {
  abstract type: string;
  data: { data: unknown[] } = { data: [] };
  allProperties: string[] = [];
  config = {
    getOrder: (): string[] => [],
    getDisplayName: (id: string): string => id,
  };
  constructor(public controller: unknown) {
    super();
  }
  abstract onDataUpdated(): void;
}

export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) {
    super();
  }
}

export const MarkdownRenderer = {
  /** Renders the source as plain text — enough for asserting on content. */
  render(_app: unknown, markdown: string, el: HTMLElement): Promise<void> {
    const p = el.ownerDocument.createElement('p');
    p.textContent = markdown;
    el.appendChild(p);
    return Promise.resolve();
  },
};

// Obsidian's YAML helpers are `yaml` under the hood, which is already a
// transitive dependency, so the mock can parse for real.
import { parse as parseYamlImpl, stringify as stringifyYamlImpl } from 'yaml';

export function parseYaml(source: string): unknown {
  return parseYamlImpl(source);
}

export function stringifyYaml(value: unknown): string {
  return stringifyYamlImpl(value);
}

/** As Obsidian's: where a note's frontmatter lies, and where its text starts. */
export function getFrontMatterInfo(content: string): { exists: boolean; frontmatter: string; from: number; to: number; contentStart: number } {
  const match = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(content);
  if (!match) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
  const from = content.indexOf('\n') + 1;
  const frontmatter = match[1] ?? '';
  return { exists: true, frontmatter, from, to: from + frontmatter.length, contentStart: match[0].length };
}

export class Modal {
  app: unknown;
  containerEl: HTMLElement = document.createElement('div');
  contentEl: HTMLElement;
  modalEl: HTMLElement;
  titleEl: HTMLElement;

  constructor(app?: unknown) {
    this.app = app;
    this.contentEl = document.createElement('div');
    this.modalEl = document.createElement('div');
    this.titleEl = document.createElement('div');
  }

  setTitle(title: string): this { this.titleEl.textContent = title; return this; }
  open(): void {}
  close(): void {}
  onOpen(): void {}
  onClose(): void {}
}

/** Obsidian's editor suggester; Obsidian sets `context` when one of its suggestions is chosen. */
/** The list of a suggestion popover: its values, the highlighted one, and taking it. */
class SuggestChooser<T> {
  values: T[] = [];
  selectedItem = 0;
  constructor(private readonly owner: PopoverSuggest<T>) {}
  setSuggestions(values: T[]): void {
    this.values = values;
    this.selectedItem = 0;
    this.owner.suggestEl.replaceChildren();
    for (const value of values) {
      const el = document.createElement('div');
      el.className = 'suggestion-item';
      this.owner.renderSuggestion(value, el);
      this.owner.suggestEl.appendChild(el);
    }
  }
  moveSelectedItem(step: number): void {
    if (this.values.length) this.selectedItem = (this.selectedItem + step + this.values.length) % this.values.length;
  }
  useSelectedItem(event: KeyboardEvent): boolean {
    const value = this.values[this.selectedItem];
    if (value === undefined) return false;
    this.owner.selectSuggestion(value, event);
    return true;
  }
}

/** Obsidian's suggestion popover: a key scope pushed while open (arrows, Enter, Escape) over the list, not attached to a document. */
export abstract class PopoverSuggest<T> {
  scope: Scope;
  isOpen = false;
  suggestEl: HTMLElement = document.createElement('div');
  suggestions: SuggestChooser<T> = new SuggestChooser(this);
  constructor(public app: any, scope?: Scope) {
    this.scope = new Scope(scope ?? app.scope);
    this.scope.register([], 'ArrowDown', () => { this.suggestions.moveSelectedItem(1); return false; });
    this.scope.register([], 'ArrowUp', () => { this.suggestions.moveSelectedItem(-1); return false; });
    this.scope.register([], 'Enter', (event) => { this.suggestions.useSelectedItem(event); return false; });
    this.scope.register([], 'Escape', () => { this.close(); return false; });
  }
  open(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.app.keymap.pushScope(this.scope);
  }
  close(): void {
    this.app.keymap.popScope(this.scope);
    this.isOpen = false;
    this.suggestions.values = [];
  }
  abstract renderSuggestion(value: T, el: HTMLElement): void;
  abstract selectSuggestion(value: T, event: MouseEvent | KeyboardEvent): void;
}

/** Obsidian's suggestions for a text field: asked on every `input` while it has focus, closed on blur. */
export abstract class AbstractInputSuggest<T> extends PopoverSuggest<T> {
  limit = 100;
  private selectCb: ((value: T, event: MouseEvent | KeyboardEvent) => void) | null = null;
  constructor(app: any, protected textInputEl: HTMLInputElement | HTMLDivElement) {
    super(app);
    textInputEl.addEventListener('input', () => this.onInputChange());
    textInputEl.addEventListener('focus', () => this.onInputChange());
    textInputEl.addEventListener('blur', () => this.close());
  }
  getValue(): string {
    return this.textInputEl instanceof HTMLInputElement ? this.textInputEl.value : this.textInputEl.innerText;
  }
  setValue(value: string): void {
    if (this.textInputEl instanceof HTMLInputElement) this.textInputEl.value = value;
    else this.textInputEl.innerText = value;
  }
  onSelect(callback: (value: T, event: MouseEvent | KeyboardEvent) => void): this {
    this.selectCb = callback;
    return this;
  }
  selectSuggestion(value: T, event: MouseEvent | KeyboardEvent): void {
    this.selectCb?.(value, event);
  }
  protected abstract getSuggestions(query: string): T[] | Promise<T[]>;
  private onInputChange(): void {
    if (this.textInputEl.ownerDocument.activeElement !== this.textInputEl) return;
    const found = this.getSuggestions(this.getValue());
    if (!Array.isArray(found)) return;
    if (found.length === 0) {
      this.close();
      return;
    }
    this.suggestions.setSuggestions(this.limit > 0 ? found.slice(0, this.limit) : found);
    this.open();
  }
}

/** The aliases a note's frontmatter names, under `aliases` or `alias`, as a list. */
export function parseFrontMatterAliases(frontmatter: any): string[] | null {
  const raw = frontmatter?.aliases ?? frontmatter?.alias;
  if (raw === undefined || raw === null) return null;
  const list = Array.isArray(raw) ? raw : String(raw).split(/,\s*/);
  return list.map(String).filter((alias) => alias.trim() !== '');
}

export abstract class EditorSuggest<T> {
  context: { editor: unknown; file: unknown; start: unknown; end: unknown; query: string } | null = null;
  /** Never read: present so a subclass's item type is used. */
  protected readonly item?: T;
  constructor(public app: any) {}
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

export const Platform = {
  isMacOS: false,
  isWin: false,
  isLinux: false,
  isDesktop: true,
  isDesktopApp: true,
  isMobile: false,
};

export const apiVersion = '1.13.1';

export function requireApiVersion(version: string): boolean {
  const have = apiVersion.split('.').map(Number);
  const want = version.split('.').map(Number);
  for (let i = 0; i < want.length; i++) {
    const diff = (have[i] ?? 0) - (want[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return true;
}

/** The subset of Obsidian's `Setting` components the tests drive, on real DOM elements. Grow it per test need. */
abstract class ValueComponent<T> {
  protected changed: ((value: T) => void) | undefined;
  onChange(callback: (value: T) => void): this {
    this.changed = callback;
    return this;
  }
  setDisabled(_disabled: boolean): this { return this; }
}

class InputBacked<E extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> extends ValueComponent<string> {
  constructor(public inputEl: E) {
    super();
    inputEl.addEventListener('input', () => this.changed?.(inputEl.value));
    inputEl.addEventListener('change', () => this.changed?.(inputEl.value));
  }
  setValue(value: string): this { this.inputEl.value = value; return this; }
  setPlaceholder(text: string): this { this.inputEl.setAttribute('placeholder', text); return this; }
}

export class TextComponent extends InputBacked<HTMLInputElement> {}
export class TextAreaComponent extends InputBacked<HTMLTextAreaElement> {}

export class DropdownComponent extends InputBacked<HTMLSelectElement> {
  addOptions(options: Record<string, string>): this {
    for (const [value, display] of Object.entries(options)) {
      const option = this.inputEl.ownerDocument.createElement('option');
      option.value = value;
      option.textContent = display;
      this.inputEl.appendChild(option);
    }
    return this;
  }
}

export class ToggleComponent extends ValueComponent<boolean> {
  private value = false;
  /** A click flips the switch, as in Obsidian. */
  constructor(public toggleEl: HTMLElement) {
    super();
    toggleEl.addEventListener('click', () => this.setValue(!this.value));
  }
  setValue(value: boolean): this {
    if (this.value !== value) { this.value = value; this.changed?.(value); }
    this.toggleEl.classList.toggle('is-enabled', value);
    return this;
  }
}

/** Obsidian's slider: a release reports the value (each step with `setInstant`), and `setValue` reports a change too. */
export class SliderComponent extends ValueComponent<number> {
  private instant = false;
  constructor(public sliderEl: HTMLInputElement) {
    super();
    sliderEl.type = 'range';
    sliderEl.addEventListener('input', () => { if (this.instant) this.changed?.(this.getValue()); });
    sliderEl.addEventListener('change', () => { if (!this.instant) this.changed?.(this.getValue()); });
  }
  setInstant(instant: boolean): this { this.instant = instant; return this; }
  setLimits(min: number, max: number, step: number): this {
    Object.assign(this.sliderEl, { min: String(min), max: String(max), step: String(step) });
    return this;
  }
  getValue(): number { return Number(this.sliderEl.value); }
  setValue(value: number): this {
    if (this.getValue() !== value) { this.sliderEl.value = String(value); this.changed?.(value); }
    return this;
  }
}

export class ButtonComponent {
  constructor(public buttonEl: HTMLButtonElement) {}
  setButtonText(text: string): this { this.buttonEl.textContent = text; return this; }
  setCta(): this { this.buttonEl.classList.add('mod-cta'); return this; }
  setDisabled(disabled: boolean): this { this.buttonEl.disabled = disabled; return this; }
  onClick(callback: () => unknown): this { this.buttonEl.addEventListener('click', () => void callback()); return this; }
}

export class ExtraButtonComponent {
  constructor(public extraSettingsEl: HTMLElement) {}
  setIcon(_icon: string): this { return this; }
  setTooltip(tooltip: string): this { this.extraSettingsEl.setAttribute('aria-label', tooltip); return this; }
  onClick(callback: () => unknown): this { this.extraSettingsEl.addEventListener('click', () => void callback()); return this; }
}

export class Setting {
  settingEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;

  constructor(containerEl: HTMLElement) {
    const doc = containerEl.ownerDocument;
    this.settingEl = doc.createElement('div');
    this.settingEl.className = 'setting-item';
    const info = doc.createElement('div');
    info.className = 'setting-item-info';
    this.nameEl = doc.createElement('div');
    this.nameEl.className = 'setting-item-name';
    this.descEl = doc.createElement('div');
    this.descEl.className = 'setting-item-description';
    info.append(this.nameEl, this.descEl);
    this.controlEl = doc.createElement('div');
    this.controlEl.className = 'setting-item-control';
    this.settingEl.append(info, this.controlEl);
    containerEl.appendChild(this.settingEl);
  }

  setName(name: string): this { this.nameEl.textContent = name; return this; }
  setDesc(desc: string): this { this.descEl.textContent = desc; return this; }
  setClass(cls: string): this { this.settingEl.classList.add(cls); return this; }
  clear(): this { this.controlEl.replaceChildren(); return this; }

  private create<T extends HTMLElement>(tag: string): T {
    const el = this.settingEl.ownerDocument.createElement(tag) as T;
    this.controlEl.appendChild(el);
    return el;
  }

  addText(callback: (component: TextComponent) => void): this { callback(new TextComponent(this.create('input'))); return this; }
  addTextArea(callback: (component: TextAreaComponent) => void): this { callback(new TextAreaComponent(this.create('textarea'))); return this; }
  addDropdown(callback: (component: DropdownComponent) => void): this { callback(new DropdownComponent(this.create('select'))); return this; }
  addToggle(callback: (component: ToggleComponent) => void): this { callback(new ToggleComponent(this.create('div'))); return this; }
  addSlider(callback: (component: SliderComponent) => void): this { callback(new SliderComponent(this.create('input'))); return this; }
  addButton(callback: (component: ButtonComponent) => void): this { callback(new ButtonComponent(this.create('button'))); return this; }
  addExtraButton(callback: (component: ExtraButtonComponent) => void): this { callback(new ExtraButtonComponent(this.create('div'))); return this; }
}

export function setIcon(_parent: HTMLElement, _iconId: string): void {}

export function displayTooltip(_target: HTMLElement, _content: string | DocumentFragment): void {}

/** Case-insensitive subsequence match; Obsidian's real scoring is richer. */
export function prepareFuzzySearch(query: string): (text: string) => { score: number; matches: [number, number][] } | null {
  const needle = query.toLowerCase().replace(/\s+/g, '');
  return (text: string) => {
    const haystack = text.toLowerCase();
    const matches: [number, number][] = [];
    let from = 0;
    for (const char of needle) {
      const index = haystack.indexOf(char, from);
      if (index === -1) return null;
      const last = matches[matches.length - 1];
      if (last && last[1] === index) last[1] = index + 1;
      else matches.push([index, index + 1]);
      from = index + 1;
    }
    return { score: -matches.length - (matches[0]?.[0] ?? 0) / 100, matches };
  };
}

/** Obsidian's menu: the items it was given, and where it was shown; the last one shown is `Menu.shown`. */
export class MenuItem {
  title = '';
  icon: string | null = null;
  checked: boolean | null = null;
  handler: ((event: MouseEvent | KeyboardEvent) => unknown) | null = null;
  setTitle(title: string): this { this.title = title; return this; }
  setIcon(icon: string | null): this { this.icon = icon; return this; }
  setChecked(checked: boolean | null): this { this.checked = checked; return this; }
  setSection(_section: string): this { return this; }
  setIsLabel(_isLabel: boolean): this { return this; }
  onClick(handler: (event: MouseEvent | KeyboardEvent) => unknown): this { this.handler = handler; return this; }
}

export class Menu {
  static shown: Menu | null = null;
  items: MenuItem[] = [];
  position: { x: number; y: number } | null = null;
  addItem(build: (item: MenuItem) => unknown): this {
    const item = new MenuItem();
    build(item);
    this.items.push(item);
    return this;
  }
  addSeparator(): this { return this; }
  showAtPosition(position: { x: number; y: number }): this {
    this.position = position;
    Menu.shown = this;
    return this;
  }
  showAtMouseEvent(event: MouseEvent): this {
    return this.showAtPosition({ x: event.clientX, y: event.clientY });
  }
  static forEvent(event: MouseEvent): Menu {
    return new Menu().showAtMouseEvent(event);
  }
}
export async function loadPdfJs(): Promise<unknown> {
  throw new Error('PDF.js must be supplied by PDF reader tests');
}

// Whether an editor shows Live Preview; tests set it per state with `editorLivePreviewField.init`.
import { StateField } from '@codemirror/state';

export const editorLivePreviewField = StateField.define<boolean>({
  create: () => true,
  update: (value) => value,
});
