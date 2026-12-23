// @vitest-environment jsdom
import { App } from 'obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import { embeddedMarkdownEditor } from '../../src/obsidian/embeddedMarkdownEditor';

/**
 * The seam to Obsidian's own Markdown editor, over a stand-in of what Obsidian has: an editor class reached as Obsidian
 * hands it, through the view it embeds a Markdown file in, whose edit mode is a subclass of the editor. What it finds,
 * what it holds while the note has the focus, what it lets go of, and what it does where any of it is missing.
 */

/** Obsidian's editor as far as the seam uses it: the element typed in, its text, and what a test reads back. */
class StandInEditor {
  /** The editor made last, as the seam made it. */
  static last: StandInEditor | null = null;
  value = '';
  destroyed = false;
  unloaded = false;
  _loaded = true;
  /** Where the caret was put, as CodeMirror is told. */
  anchors: number[] = [];
  /** Calls to `setSourceMode` (`false` = Live Preview). */
  sourceModes: boolean[] = [];
  /** Calls to `set(value)`. */
  sets: string[] = [];
  readonly editor: {
    cm: {
      contentDOM: HTMLElement;
      state: { doc: { length: number; lineAt: (pos: number) => { from: number; text: string } } };
      posAtDOM: (node: Node) => number;
      dispatch: (spec: { selection: { anchor: number } }) => void;
      focus: () => void;
    };
    getValue: () => string;
  };
  constructor(app: App, readonly containerEl: HTMLElement, readonly owner: Record<string, unknown>) {
    containerEl.classList.add('markdown-source-view', 'mod-cm6', 'is-live-preview');
    const content = containerEl.ownerDocument.createElement('div');
    content.setAttribute('contenteditable', 'true');
    content.tabIndex = 0;
    containerEl.append(content);
    // As Obsidian's editor does, it makes its owner the active editor itself as it takes the focus, before the seam hears it.
    content.addEventListener('focusin', () => {
      if (!this.destroyed) app.workspace.activeEditor = owner as never;
    });
    const state = {
      doc: {
        get length(): number { return StandInEditor.last?.value.length ?? 0; },
        lineAt: () => ({ from: 0, text: this.value }),
      },
    };
    const posAtDOM = (node: Node): number => Math.max(0, this.value.indexOf(node.textContent ?? ''));
    this.editor = { cm: { contentDOM: content, state, posAtDOM, dispatch: (spec) => void this.anchors.push(spec.selection.anchor), focus: () => content.focus() }, getValue: () => this.value };
    StandInEditor.last = this;
  }
  set(value: string): void {
    this.value = value;
    this.sets.push(value);
  }
  setSourceMode(source: boolean): void {
    this.sourceModes.push(source);
  }
  onUpdate(_update: unknown, _changed: boolean): void {}
  unload(): void {
    this.unloaded = true;
  }
  destroy(): void {
    this.destroyed = true;
  }
}

class StandInEditMode extends StandInEditor {}

/** An app whose embed registry hands a Markdown view, and its workspace; `missing` takes a part of it away. */
function appWith(missing: 'registry' | 'showEditor' | 'set' | null = null): { app: App; workspace: { activeEditor: unknown; opened: unknown[][]; openLinkText: (...args: unknown[]) => Promise<void> } } {
  const app = new App();
  const opened: unknown[][] = [];
  const workspace = { activeEditor: 'the note open before' as unknown, opened, openLinkText: async (...args: unknown[]) => { opened.push(args); } };
  app.workspace = workspace as never;
  const Broken = class extends StandInEditMode {};
  Reflect.defineProperty(Broken.prototype, 'set', { value: undefined });
  const view = {
    editable: false,
    editMode: undefined as object | undefined,
    showEditor(): void {
      // The edit mode is a subclass of the editor, as Obsidian's is.
      this.editMode = Object.create(missing === 'set' ? Object.create(Broken.prototype) as object : StandInEditMode.prototype) as object;
    },
    unload: () => undefined,
  };
  if (missing === 'showEditor') Reflect.set(view, 'showEditor', undefined);
  if (missing !== 'registry') Reflect.set(app, 'embedRegistry', { embedByExtension: { md: () => view } });
  return { app, workspace };
}

const host = (): HTMLElement => document.body.appendChild(document.createElement('div'));
afterEach(() => document.body.replaceChildren());

describe('the note\'s editor, Obsidian\'s own', () => {
  it('is made of the editor class Obsidian embeds Markdown with, on the note\'s text, and tells each change', () => {
    const changes: string[] = [];
    const editor = embeddedMarkdownEditor(appWith().app, host(), { value: '## Lair', onChange: (value) => changes.push(value) });
    const made = StandInEditor.last;
    if (made) made.value = '## Lair\n- cold';
    made?.onUpdate({}, false);
    made?.onUpdate({}, true);
    expect([editor !== null, made instanceof StandInEditor, made?.owner['editMode'] === made, changes]).toEqual([true, true, true, ['## Lair\n- cold']]);
    editor?.destroy();
  });

  it('takes the focus with the caret at the end of the note, where one goes on writing, and blurs cleanly without auto-focusing on mount', () => {
    const { app, workspace } = appWith();
    const place = host();
    const editor = embeddedMarkdownEditor(app, place, { value: '## Lair\n- cold', onChange: () => undefined });
    const content = place.querySelector<HTMLElement>('[contenteditable]');
    const focusedOnMount = document.activeElement === content;
    editor?.focus();
    const focusedAfter = document.activeElement === content;
    editor?.blur();
    const focusedAfterBlur = document.activeElement === content;
    expect([focusedOnMount, StandInEditor.last?.sourceModes, StandInEditor.last?.anchors, focusedAfter, focusedAfterBlur, workspace.activeEditor]).toEqual([
      false, [false], [14], true, false, 'the note open before',
    ]);
    editor?.destroy();
    expect(place.className).toBe('');
  });

  it('syncs external text updates only when the text differs', () => {
    const editor = embeddedMarkdownEditor(appWith().app, host(), { value: 'Before', onChange: () => undefined });
    editor?.setValue('Before');
    editor?.setValue('After');
    expect(StandInEditor.last?.sets).toEqual(['Before', 'After']);
    editor?.destroy();
  });

  it('is the workspace\'s active editor while it has the focus, and hands back the one before as it loses it', () => {
    const { app, workspace } = appWith();
    const place = host();
    const editor = embeddedMarkdownEditor(app, place, { value: '', onChange: () => undefined });
    const content = place.querySelector<HTMLElement>('[contenteditable]');
    content?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const held = workspace.activeEditor;
    content?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect([held === StandInEditor.last?.owner, workspace.activeEditor]).toEqual([true, 'the note open before']);
    editor?.destroy();
  });

  it('lets go of everything as it goes: the editor unloaded and destroyed, its element emptied, the focus no longer heard', () => {
    const { app, workspace } = appWith();
    const place = host();
    const editor = embeddedMarkdownEditor(app, place, { value: '', onChange: () => undefined });
    const content = place.querySelector<HTMLElement>('[contenteditable]');
    content?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const instance = StandInEditor.last;
    editor?.destroy();
    content?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect([instance?.unloaded, instance?.destroyed, place.childElementCount, workspace.activeEditor]).toEqual([true, true, 0, 'the note open before']);
  });

  it('takes no file pasted or dropped, which Obsidian would write into the vault, and text as it comes', () => {
    const place = host();
    const editor = embeddedMarkdownEditor(appWith().app, place, { value: '', onChange: () => undefined });
    const content = place.querySelector<HTMLElement>('[contenteditable]');
    const paste = (files: File[]): boolean => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Reflect.set(event, 'clipboardData', { files });
      content?.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect([paste([new File(['x'], 'map.png')]), paste([])]).toEqual([true, false]);
    editor?.destroy();
  });

  it('opens Live Preview internal links in a new tab instead of navigating the Atlas tab, while leaving raw link editing and external URLs alone', () => {
    const { app, workspace } = appWith();
    const place = host();
    const editor = embeddedMarkdownEditor(app, place, { value: 'See [[Crypt#Entry|the crypt]] and [site](https://example.com)', onChange: () => undefined });
    const content = place.querySelector<HTMLElement>('[contenteditable]');
    if (!content) throw new Error('missing content');

    const rendered = document.createElement('span');
    rendered.className = 'cm-hmd-internal-link';
    const underline = document.createElement('a');
    underline.className = 'cm-underline';
    underline.textContent = 'the crypt';
    rendered.append(underline);
    content.append(rendered);

    // Plain click on a rendered Live Preview wikilink opens in a new tab and cancels Obsidian's same-tab navigation.
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    underline.dispatchEvent(down);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    underline.dispatchEvent(click);

    // Plain click on raw editing syntax while focused (no a.cm-underline) places the caret without navigating.
    content.focus();
    const raw = document.createElement('span');
    raw.className = 'cm-hmd-internal-link';
    raw.textContent = 'Crypt#Entry';
    content.append(raw);
    const rawClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    raw.dispatchEvent(rawClick);

    // External URL inside .cm-link is left to Obsidian/the browser.
    const ext = document.createElement('span');
    ext.className = 'cm-link';
    const extA = document.createElement('a');
    extA.className = 'cm-underline';
    extA.textContent = 'site';
    ext.append(extA);
    content.append(ext);
    const extClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    extA.dispatchEvent(extClick);

    expect([down.defaultPrevented, click.defaultPrevented, rawClick.defaultPrevented, extClick.defaultPrevented, workspace.opened]).toEqual([
      true, true, false, false, [['Crypt#Entry', '', 'tab']],
    ]);
    editor?.destroy();
  });

  it('falls back cleanly to link text when cm.posAtDOM throws on a Live Preview link', () => {
    const { app, workspace } = appWith();
    const place = host();
    const editor = embeddedMarkdownEditor(app, place, { value: 'See [[Crypt]]', onChange: () => undefined });
    const content = place.querySelector<HTMLElement>('[contenteditable]');
    if (!content || !StandInEditor.last) throw new Error('missing editor');
    StandInEditor.last.editor.cm.posAtDOM = () => {
      throw new RangeError('node outside view');
    };

    const rendered = document.createElement('span');
    rendered.className = 'cm-hmd-internal-link';
    const underline = document.createElement('a');
    underline.className = 'cm-underline';
    underline.textContent = 'Crypt';
    rendered.append(underline);
    content.append(rendered);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    expect(() => underline.dispatchEvent(click)).not.toThrow();
    expect([click.defaultPrevented, workspace.opened]).toEqual([true, [['Crypt', '', 'tab']]]);
    editor?.destroy();
  });

  it('is none where Obsidian has no registry, no way to show its editor, or an editor without a way to set its text', () => {
    const made = (['registry', 'showEditor', 'set'] as const).map((missing) => {
      const place = host();
      return [embeddedMarkdownEditor(appWith(missing).app, place, { value: '', onChange: () => undefined }), place.childElementCount];
    });
    expect(made).toEqual([[null, 0], [null, 0], [null, 0]]);
  });
});
