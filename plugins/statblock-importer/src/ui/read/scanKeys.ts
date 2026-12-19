import type { KeymapEventHandler, Scope } from 'obsidian';
import { PANEL_CONTROLS } from '../../panels/PanelButtons';
import { isTextField } from '../common/viewKeys';
import { handledByAnotherControl } from '../kit/tooltipEscape';

/**
 * A book's keys: the arrow keys, PageUp and PageDown, Space and Shift+Space turn its spreads while it shows, Home and
 * End go to its first and last, Alt+Left and Alt+Right go back and forward through its jumps (`HISTORY_KEYS`), Escape
 * lets go of a square being drawn, then leaves the tool that is on, Ctrl/Cmd+F opens its search. A key pressed in a text
 * field, or in a control that uses it itself, stays that control's; while a dialog over the book holds them (`hold`),
 * the arrow keys and Space are the dialog's wherever the focus is.
 */

export type StepHandler = (step: number) => void;

/** Back (−1) or forward (1) through the book's jumps; whether it led anywhere. */
export type HistoryHandler = (direction: -1 | 1) => boolean;

/** The keys back and forward through the book's jumps, with the modifier each needs. */
export const HISTORY_KEYS: readonly (readonly [modifier: 'Alt', key: string, direction: -1 | 1])[] = [['Alt', 'ArrowLeft', -1], ['Alt', 'ArrowRight', 1]];

const STEPS: readonly (readonly [string, number])[] = [
  ['ArrowUp', -1], ['ArrowLeft', -1], ['ArrowDown', 1], ['ArrowRight', 1], ['PageUp', -1], ['PageDown', 1], ['Home', -Infinity], ['End', Infinity],
];

/**
 * A control that uses the arrow keys itself: a list of options, a select, or a radio group that steps through its
 * options. A button that opens a menu is none: the open menu takes the keys itself, and a closed one leaves them to
 * the book.
 */
const OWN_ARROWS = '[role="listbox"], [role="combobox"], [role="radiogroup"]';
/**
 * A control Space presses or types into: a button, a link, a choice, Atlas's statblock sheet in the strip, the panel's own
 * buttons. A key pressed on one is the control's, as Enter is.
 */
const OWN_SPACE = `button, a[href], summary, [role="button"], [role="radio"], [role="tab"], [role="switch"], [role="checkbox"], [role="option"], [role="menuitem"], .asi-book-sheet, ${PANEL_CONTROLS}`;

function within(target: EventTarget | null, selector: string): boolean {
  // Read by shape: an element of a popout window is no `Element` of this window.
  const closest: unknown = target ? Reflect.get(target, 'closest') : null;
  return typeof closest === 'function' && Reflect.apply(closest, target, [selector]) !== null;
}

/** Whether Escape was used. */
export type EscapeHandler = () => boolean;

/**
 * What Escape lets go of: something open in the book (`inside`), or the tool that is on (`tool`), which Escape leaves
 * only once nothing inside is open, however the two were set.
 */
export type EscapeLayer = 'inside' | 'tool';

export class ScanKeys {
  private handler: StepHandler | null = null;
  /** The handlers Escape asks, the latest first: those of `inside`, then those of `tool`. */
  private readonly escapes: { readonly handler: EscapeHandler; readonly layer: EscapeLayer }[] = [];
  private findHandler: (() => void) | null = null;
  private historyHandler: HistoryHandler | null = null;
  private escapeWatch: ((wanted: boolean) => void) | null = null;
  private holds = 0;

  /** Sets what the arrow keys step through; the returned function takes it off again. */
  use(handler: StepHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) this.handler = null;
    };
  }

  /** A dialog over the book asks: the arrow keys and Space turn no page until every hold is let go (the function returned). */
  hold(): () => void {
    this.holds++;
    let held = true;
    return () => {
      if (held) this.holds--;
      held = false;
    };
  }

  /** Adds what Escape does on `layer`, asked before what was set before it there; the returned function takes it off again. */
  useEscape(handler: EscapeHandler, layer: EscapeLayer = 'inside'): () => void {
    const entry = { handler, layer };
    this.escapes.unshift(entry);
    this.escapeWatch?.(true);
    return () => {
      const at = this.escapes.indexOf(entry);
      if (at < 0) return;
      this.escapes.splice(at, 1);
      if (this.escapes.length === 0) this.escapeWatch?.(false);
    };
  }

  /** Follows whether Escape is wanted, from now on; the returned function stops it. */
  watchEscape(watch: (wanted: boolean) => void): () => void {
    this.escapeWatch = watch;
    watch(this.escapes.length > 0);
    return () => {
      if (this.escapeWatch === watch) this.escapeWatch = null;
    };
  }

  /** Sets what Ctrl/Cmd+F opens; the returned function takes it off again. */
  useFind(handler: () => void): () => void {
    this.findHandler = handler;
    return () => {
      if (this.findHandler === handler) this.findHandler = null;
    };
  }

  /** Sets what Alt+Left and Alt+Right do; the returned function takes it off again. */
  useHistory(handler: HistoryHandler): () => void {
    this.historyHandler = handler;
    return () => {
      if (this.historyHandler === handler) this.historyHandler = null;
    };
  }

  /** Whether Alt+Left or Alt+Right went back or forward; one a text field takes stays the field's. */
  history(direction: -1 | 1, event: KeyboardEvent): boolean {
    if (!this.historyHandler || this.holds > 0 || isTextField(event.target)) return false;
    return this.historyHandler(direction);
  }

  /** Whether the key was used. */
  step(step: number, event: KeyboardEvent): boolean {
    if (!this.handler || this.holds > 0 || isTextField(event.target) || within(event.target, OWN_ARROWS)) return false;
    this.handler(step);
    return true;
  }

  /** Whether Space (`step` 1) or Shift+Space (−1) turned the spread. */
  turn(step: number, event: KeyboardEvent): boolean {
    if (!this.handler || this.holds > 0 || isTextField(event.target) || within(event.target, OWN_SPACE)) return false;
    this.handler(step);
    return true;
  }

  /** Whether Escape was used; one a text field takes stays the field's. */
  escape(event: KeyboardEvent): boolean {
    if (isTextField(event.target)) return false;
    const asked = [...this.escapes.filter((each) => each.layer === 'inside'), ...this.escapes.filter((each) => each.layer === 'tool')];
    return asked.some((each) => each.handler());
  }

  /** Whether Ctrl/Cmd+F opened a search: from any control of the tab, a text field included. */
  find(): boolean {
    this.findHandler?.();
    return this.findHandler !== null;
  }

  clear(): void {
    this.handler = null;
    this.escapes.length = 0;
    this.findHandler = null;
    this.historyHandler = null;
    this.escapeWatch?.(false);
  }
}

/**
 * Binds the keys to the scope; a used key's default is prevented (`false`), any other goes on. Escape
 * is bound only while the book lets go of something with it: a key the scope binds goes to no scope
 * under it, and an unbound Escape reaches the book's panel, which closes the book. The returned
 * function stops following Escape.
 */
export function registerScanKeys(scope: Scope, keys: ScanKeys): () => void {
  for (const [key, step] of STEPS) scope.register([], key, (event) => !keys.step(step, event));
  scope.register([], ' ', (event) => !keys.turn(1, event));
  scope.register(['Shift'], ' ', (event) => !keys.turn(-1, event));
  scope.register(['Mod'], 'f', () => !keys.find());
  for (const [modifier, key, direction] of HISTORY_KEYS) scope.register([modifier], key, (event) => !keys.history(direction, event));
  let escape: KeymapEventHandler | null = null;
  return keys.watchEscape((wanted) => {
    if (wanted && !escape) escape = scope.register([], 'Escape', (event) => !keys.escape(event));
    else if (!wanted && escape) {
      scope.unregister(escape);
      escape = null;
    }
  });
}

/** Whether the book used the key pressed, as `registerScanKeys` binds the keys: steps, Space, Escape, Ctrl/Cmd+F. */
function usedKey(keys: ScanKeys, event: KeyboardEvent): boolean {
  const history = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey ? HISTORY_KEYS.find(([, key]) => key === event.key) : undefined;
  if (history) return keys.history(history[2], event);
  if (event.altKey) return false;
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 'f' && !event.shiftKey && keys.find();
  if (event.key === 'Escape') return keys.escape(event);
  if (event.key === ' ') return keys.turn(event.shiftKey ? -1 : 1, event);
  const step = STEPS.find(([key]) => key === event.key)?.[1];
  return step !== undefined && !event.shiftKey && keys.step(step, event);
}

/**
 * Hears the keys pressed inside `element`, a box of Atlas's the book is shown in, which stops every key at its own
 * edge: nothing of the book listens on the document. A key a control of the book took already stays the control's (one
 * a tooltip closed on is still the book's, as Obsidian asks the book's scope before any tooltip in a panel); one the
 * book uses has its default prevented, and an Escape it used goes no further, so the box keeps the keys. The returned
 * function stops hearing them.
 */
export function listenScanKeys(element: HTMLElement, keys: ScanKeys): () => void {
  const down = (event: KeyboardEvent): void => {
    if (handledByAnotherControl(event) || !usedKey(keys, event)) return;
    event.preventDefault();
    if (event.key === 'Escape') event.stopPropagation();
  };
  element.addEventListener('keydown', down);
  return () => element.removeEventListener('keydown', down);
}
