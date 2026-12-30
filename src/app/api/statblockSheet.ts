import type { App } from 'obsidian';
import type { ValueWriteOutcome } from '../statblocks/editor/paneServices';
import type { PendingCommit } from '../statblocks/editor/statblock-pane/paneTypes';
import { mountValuesSheet, type ValuesSheetMount } from '../statblocks/editor/values-sheet/mountValuesSheet';
import type { HostArt } from '../statblocks/editor/values-sheet/sheetArt';
import type { HostMark, HostMarks } from '../statblocks/editor/values-sheet/sheetMarks';
import type { SheetTemplate } from '../statblocks/editor/values-sheet/sheetTemplate';
import { jsonCopy, jsonRecordCopy } from '../statblocks/format/jsonValues';
import { readTemplateValue, type TemplateValueRead } from '../statblocks/library/templateFiles';
import type { FieldValue } from '../statblocks/model/templateTypes';
import type { NotePatch } from '../statblocks/notes/patchTypes';
import { patchValues } from '../statblocks/notes/patchValues';
import { isRecord } from '../utils/guards';
import type { SheetHandle } from './apiTypes';

type Values = Record<string, FieldValue>;

/** Sheet props as another plugin handed them in, copied and checked. */
interface SheetInput {
  template: SheetTemplate;
  values: Values;
  onChange: (values: Values) => void;
  art: HostArt | null;
  /** The marks by the key of the value each is about. */
  marks: ReadonlyMap<string, HostMark>;
  onAccept: ((key: string) => void) | null;
  onHover: ((key: string | null) => void) | null;
  onFix: ((key: string) => void) | null;
}

const live = new Set<StatblockSheet>();

/** Calls another plugin's `onChange`: what it throws stays out of Atlas's editing. */
function teller(onChange: unknown): ((values: Values) => void) | null {
  if (typeof onChange !== 'function') return null;
  return (values) => {
    try {
      Reflect.apply(onChange, undefined, [structuredClone(values)]);
    } catch (error) {
      console.error('[Atlas] A statblock sheet\'s onChange failed:', error);
    }
  };
}

/** The plugin's own way to art, a button in the token panel; null where it hands none that can be shown. */
function hostPick(pick: unknown): HostArt['pick'] {
  if (!isRecord(pick) || typeof pick.label !== 'string' || pick.label.trim() === '') return null;
  const run = guarded<[]>(pick.run, 'art pick');
  return run ? { label: pick.label.trim(), run } : null;
}

/** The art another plugin handed in: its address, its collection and its call, which throws nothing into Atlas's editing. */
function hostArt(art: unknown): HostArt | null {
  if (!isRecord(art)) return null;
  const { src, imagePath, collectionId, pick, onChoose } = art;
  if (typeof onChoose !== 'function') return null;
  return {
    src: typeof src === 'string' && src !== '' ? src : null,
    imagePath: typeof imagePath === 'string' && imagePath !== '' ? imagePath : null,
    collectionId: typeof collectionId === 'string' && collectionId !== '' ? collectionId : null,
    pick: hostPick(pick),
    onChoose: (choice) => {
      try {
        Reflect.apply(onChoose, undefined, [{ ...choice }]);
      } catch (error) {
        console.error('[Atlas] A statblock sheet\'s art onChoose failed:', error);
      }
    },
  };
}

/** Another plugin's callback: what it throws stays out of Atlas's editing. */
function guarded<Args extends unknown[]>(call: unknown, name: string): ((...args: Args) => void) | null {
  if (typeof call !== 'function') return null;
  return (...args) => {
    try {
      Reflect.apply(call, undefined, args);
    } catch (error) {
      console.error(`[Atlas] A statblock sheet's ${name} failed:`, error);
    }
  };
}

/** The marks another plugin handed in: each key with a text that says something, a doubt unless it names the `changed` tone. */
function hostMarkTexts(marks: unknown): ReadonlyMap<string, HostMark> {
  const texts = new Map<string, HostMark>();
  if (!isRecord(marks)) return texts;
  for (const [key, mark] of Object.entries(marks)) {
    const text: unknown = isRecord(mark) ? mark.text : undefined;
    const tone = isRecord(mark) && mark.tone === 'changed' ? 'changed' : 'doubt';
    if (key !== '' && typeof text === 'string' && text.trim() !== '') texts.set(key, { text: text.trim(), tone });
  }
  return texts;
}

/** One sheet in another plugin's element: its values live here, edits patch them and are told. */
class StatblockSheet {
  private mount: ValuesSheetMount | null;
  private input: SheetInput | null = null;
  /** The template value read last, by its JSON text: one handed in again with every update is not read again. */
  private lastTemplate: { text: string; read: TemplateValueRead } | null = null;
  private readonly pendingCommit: PendingCommit = { current: null };
  /** The key last told to the plugin's `onHover`: it hears of each change once. */
  private hovered: string | null = null;

  constructor(private readonly app: App, host: HTMLElement) {
    this.mount = mountValuesSheet(host);
    live.add(this);
  }

  update(props: unknown): void {
    if (!this.mount) return;
    const input = this.read(props);
    if (typeof input === 'string') {
      console.error(`[Atlas] statblocks.sheet was given no props it can draw: ${input}`);
      return;
    }
    this.input = input;
    this.render();
  }

  destroy(): void {
    const { mount } = this;
    if (!mount) return;
    this.mount = null;
    live.delete(this);
    const commit = this.pendingCommit.current;
    this.pendingCommit.current = null;
    void commit?.().catch((error: unknown) => console.error('[Atlas] Committing a statblock sheet\'s typed value failed:', error));
    mount.unmount();
  }

  /** The values after an edit; the sheet draws them at once and the plugin is told. */
  private readonly writeValues = (patches: readonly NotePatch[]): Promise<ValueWriteOutcome> => {
    const { input } = this;
    if (!input) return Promise.resolve({ conflicts: [...patches], problem: null });
    const result = patchValues(input.values, patches);
    if (result.values !== input.values) {
      this.input = { ...input, values: result.values };
      this.render();
      input.onChange(result.values);
    }
    return Promise.resolve({ conflicts: result.conflicts, problem: null });
  };

  private readonly hover = (key: string | null): void => {
    if (key === this.hovered) return;
    this.hovered = key;
    this.input?.onHover?.(key);
  };

  /** The marks and callbacks the sheet draws with; none where the plugin handed none. */
  private hostMarks(input: SheetInput): HostMarks | null {
    if (input.marks.size === 0 && !input.onAccept && !input.onHover && !input.onFix) return null;
    return { marks: input.marks, accept: input.onAccept, hover: this.hover, fix: input.onFix };
  }

  private render(): void {
    const { mount, input } = this;
    if (!mount || !input) return;
    const { template, values, art } = input;
    mount.render({ app: this.app, template, values, writeValues: this.writeValues, pendingCommit: this.pendingCommit, art, marks: this.hostMarks(input) });
  }

  /** The props as Atlas uses them, or why they are none. */
  private read(props: unknown): SheetInput | string {
    if (!isRecord(props)) return 'they are no object';
    const onChange = teller(Reflect.get(props, 'onChange'));
    if (!onChange) return 'onChange is no function';
    const values = jsonRecordCopy(Reflect.get(props, 'values'));
    if (!values) return 'values is no object of JSON values';
    const host = {
      onChange,
      art: hostArt(Reflect.get(props, 'art')),
      marks: hostMarkTexts(Reflect.get(props, 'marks')),
      onAccept: guarded<[string]>(Reflect.get(props, 'onAccept'), 'onAccept'),
      onHover: guarded<[string | null]>(Reflect.get(props, 'onHover'), 'onHover'),
      onFix: guarded<[string]>(Reflect.get(props, 'onFix'), 'onFix'),
    };
    const given: unknown = Reflect.get(props, 'template');
    if (given !== undefined) return { template: { kind: 'read', read: this.readTemplate(given) }, values, ...host };
    const templateId: unknown = Reflect.get(props, 'templateId');
    if (typeof templateId !== 'string' || templateId.trim() === '') return 'neither template nor templateId names a template';
    return { template: { kind: 'library', id: templateId.trim() }, values, ...host };
  }

  private readTemplate(given: unknown): TemplateValueRead {
    const copy = jsonCopy(given);
    const text = copy === undefined ? null : JSON.stringify(copy);
    if (text !== null && this.lastTemplate?.text === text) return this.lastTemplate.read;
    const read = readTemplateValue(copy ?? given);
    this.lastTemplate = text === null ? null : { text, read };
    return read;
  }
}

/** Whether another plugin handed in an element of a window's document. */
function isElement(value: unknown): value is HTMLElement {
  return typeof value === 'object' && value !== null && 'instanceOf' in value && typeof value.instanceOf === 'function'
    && Reflect.apply(value.instanceOf, value, [HTMLElement]) === true;
}

/** A sheet that draws nothing: for no element, and once Atlas unloaded. */
export const INERT_SHEET: SheetHandle = Object.freeze({ update: () => undefined, destroy: () => undefined });

/** `statblocks.sheet`: a sheet in `host`, or one that does nothing where `host` is no element. */
export function showStatblockSheet(app: App, host: unknown, props: unknown): SheetHandle {
  if (!isElement(host)) {
    console.error('[Atlas] statblocks.sheet was given no element to draw into.');
    return INERT_SHEET;
  }
  const sheet = new StatblockSheet(app, host);
  sheet.update(props);
  return Object.freeze({
    update: (next: unknown) => sheet.update(next),
    destroy: () => sheet.destroy(),
  });
}

/** Atlas unloads: every sheet leaves its element, and its handle does nothing from then on. */
export function releaseStatblockSheets(): void {
  for (const sheet of [...live]) sheet.destroy();
}
