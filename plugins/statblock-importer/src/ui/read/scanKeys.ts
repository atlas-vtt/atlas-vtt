import type { KeymapEventHandler, Scope } from 'obsidian';
import { PANEL_CONTROLS } from '../../panels/PanelButtons';
import { isTextField } from '../common/viewKeys';
import { handledByAnotherControl } from '../kit/tooltipEscape';
import { SCOPE_KEYS, type BookAction, type KeyChord, type ScopeKeyEntry } from './bookKeys';

/**
 * A book's keys, bound from the single table in `bookKeys.ts`: page steps, Space and Shift+Space, Alt+Left and
 * Alt+Right through jumps, Ctrl/Cmd+F for search, H for the handout tool, the letters of the book's actions (W, D, L, B,
 * F), `?` for the cheat sheet, and Escape's ladder.
 * A key pressed in a text field, or in a control that uses it itself, stays that control's; while a dialog over the
 * book holds them (`hold`), page turns, jumps, search and tools wait until every hold is let go.
 */

export type StepHandler = (step: number) => void;

/** Back (−1) or forward (1) through the book's jumps; whether it led anywhere. */
export type HistoryHandler = (direction: -1 | 1) => boolean;

/** Whether Escape was used. */
export type EscapeHandler = () => boolean;

/** Goes back (−1) or forward (1) through what the user did to the book. */
export type ChangeHandler = (direction: -1 | 1) => void;

/** Whether the handout shortcut ran. */
export type HandoutHandler = () => boolean;

/** Whether the action's letter did anything. */
export type ActionHandler = () => boolean;

/** Whether the cheat-sheet shortcut ran; `held` is true while a dialog over the book holds its keys. */
export type HelpHandler = (held: boolean) => boolean;

/**
 * What Escape lets go of: something open in the book (`inside`), or the tool that is on (`tool`), which Escape leaves
 * only once nothing inside is open, however the two were set.
 */
export type EscapeLayer = 'inside' | 'tool';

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
/** Areas where single-character book shortcuts (`H`, the actions' letters, `?`) yield to the embedded sheet. */
const OWN_SINGLE_KEY = '.asi-book-sheet';

function within(target: EventTarget | null, selector: string): boolean {
  // Read by shape: an element of a popout window is no `Element` of this window.
  const closest: unknown = target ? Reflect.get(target, 'closest') : null;
  return typeof closest === 'function' && Reflect.apply(closest, target, [selector]) !== null;
}

export class ScanKeys {
  private handler: StepHandler | null = null;
  /** The handlers Escape asks, the latest first: those of `inside`, then those of `tool`. */
  private readonly escapes: { readonly handler: EscapeHandler; readonly layer: EscapeLayer }[] = [];
  private findHandler: (() => void) | null = null;
  private historyHandler: HistoryHandler | null = null;
  private changeHandler: ChangeHandler | null = null;
  private handoutHandler: HandoutHandler | null = null;
  private helpHandler: HelpHandler | null = null;
  private readonly actions = new Map<BookAction, ActionHandler>();
  private escapeWatch: ((wanted: boolean) => void) | null = null;
  private holds = 0;

  /** Sets what the arrow keys step through; the returned function takes it off again. */
  use(handler: StepHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) this.handler = null;
    };
  }

  /** A dialog over the book asks: page turns, jumps, search and tools pause until every hold is let go. */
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

  /** Sets what Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z do; the returned function takes it off again. */
  useChanges(handler: ChangeHandler): () => void {
    this.changeHandler = handler;
    return () => {
      if (this.changeHandler === handler) this.changeHandler = null;
    };
  }

  /** Sets what H does for the handout tool; the returned function takes it off again. */
  useHandout(handler: HandoutHandler): () => void {
    this.handoutHandler = handler;
    return () => {
      if (this.handoutHandler === handler) this.handoutHandler = null;
    };
  }

  /** Sets what the letter of `action` does; the returned function takes it off again. */
  useAction(action: BookAction, handler: ActionHandler): () => void {
    this.actions.set(action, handler);
    return () => {
      if (this.actions.get(action) === handler) this.actions.delete(action);
    };
  }

  /** Sets what `?` does for the cheat sheet; the returned function takes it off again. */
  useHelp(handler: HelpHandler): () => void {
    this.helpHandler = handler;
    return () => {
      if (this.helpHandler === handler) this.helpHandler = null;
    };
  }

  /** Whether Alt+Left or Alt+Right went back or forward; one a text field takes stays the field's. */
  history(direction: -1 | 1, event: KeyboardEvent): boolean {
    if (!this.historyHandler || this.holds > 0 || isTextField(event.target)) return false;
    return this.historyHandler(direction);
  }

  /** Whether Ctrl/Cmd+Z or Ctrl/Cmd+Shift+Z was the book's: also with nothing left to take back; a text field's own stays the field's. */
  change(direction: -1 | 1, event: KeyboardEvent): boolean {
    if (!this.changeHandler || this.holds > 0 || isTextField(event.target)) return false;
    this.changeHandler(direction);
    return true;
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

  /** Whether H toggled the handout tool or dismissed a shown handout; never in text fields or with modifiers. */
  handout(event: KeyboardEvent): boolean {
    if (!this.handoutHandler || !this.singleKey(event)) return false;
    return this.handoutHandler();
  }

  /** Whether the letter of `action` did anything; as H, never in text fields or with modifiers. */
  action(action: BookAction, event: KeyboardEvent): boolean {
    const handler = this.actions.get(action);
    if (!handler || !this.singleKey(event)) return false;
    return handler();
  }

  private singleKey(event: KeyboardEvent): boolean {
    return this.holds === 0 && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && !isTextField(event.target) && !within(event.target, OWN_SINGLE_KEY);
  }

  /** Whether `?` opened or closed the cheat sheet; never in text fields or with Ctrl/Alt/Meta. */
  help(event: KeyboardEvent): boolean {
    if (!this.helpHandler || event.ctrlKey || event.altKey || event.metaKey || isTextField(event.target) || within(event.target, OWN_SINGLE_KEY)) return false;
    return this.helpHandler(this.holds > 0);
  }

  /** Whether Escape was used; one a text field, open menu, or open listbox takes stays the control's. */
  escape(event: KeyboardEvent): boolean {
    if (isTextField(event.target) || within(event.target, '[role="menu"], [role="listbox"]:not([data-atlas-standing-list]), [role="combobox"][aria-expanded="true"]')) return false;
    const asked = [...this.escapes.filter((each) => each.layer === 'inside'), ...this.escapes.filter((each) => each.layer === 'tool')];
    return asked.some((each) => each.handler());
  }

  /** Whether Ctrl/Cmd+F opened a search: from any control of the tab, a text field included, unless a dialog holds keys. */
  find(): boolean {
    if (!this.findHandler || this.holds > 0) return false;
    this.findHandler();
    return true;
  }

  clear(): void {
    this.handler = null;
    this.escapes.length = 0;
    this.findHandler = null;
    this.historyHandler = null;
    this.changeHandler = null;
    this.handoutHandler = null;
    this.helpHandler = null;
    this.actions.clear();
    this.escapeWatch?.(false);
  }
}

/** Runs `entry` against `keys`, returning whether the key was used. */
function runEntry(keys: ScanKeys, entry: ScopeKeyEntry, event: KeyboardEvent): boolean {
  switch (entry.kind) {
    case 'step': return keys.step(entry.step, event);
    case 'turn': return keys.turn(entry.step, event);
    case 'history': return keys.history(entry.direction, event);
    case 'change': return keys.change(entry.direction, event);
    case 'find': return keys.find();
    case 'handout': return keys.handout(event);
    case 'action': return keys.action(entry.action, event);
    case 'help': return keys.help(event);
    case 'escape': return keys.escape(event);
  }
}

/** Whether `event` matches `chord` of `entry`; `?` allows Shift on layouts where typing it needs Shift. */
function matchesChord(entry: ScopeKeyEntry, chord: KeyChord, event: KeyboardEvent): boolean {
  const wantsMod = chord.modifiers.includes('Mod');
  const wantsAlt = chord.modifiers.includes('Alt');
  const wantsShift = chord.modifiers.includes('Shift');
  if ((event.ctrlKey || event.metaKey) !== wantsMod || event.altKey !== wantsAlt) return false;
  if (entry.kind !== 'help' && event.shiftKey !== wantsShift) return false;
  if (chord.key.length === 1 && /^[a-z]$/i.test(chord.key)) return event.key.toLowerCase() === chord.key.toLowerCase();
  return event.key === chord.key;
}

/**
 * Binds the keys in `SCOPE_KEYS` to `scope`; a used key's default is prevented (`false`), any other goes on. Escape
 * is bound only while the book lets go of something with it: a key the scope binds goes to no scope under it, and an
 * unbound Escape reaches the book's panel, which closes the book. The returned function stops following Escape.
 */
export function registerScanKeys(scope: Scope, keys: ScanKeys): () => void {
  let escapeKey = 'Escape';
  for (const entry of SCOPE_KEYS) {
    if (entry.kind === 'escape') {
      escapeKey = entry.chords[0]?.key ?? escapeKey;
      continue;
    }
    for (const chord of entry.chords) {
      scope.register([...chord.modifiers], chord.key, (event) => !runEntry(keys, entry, event));
      // Typing `?` holds Shift on most keyboard layouts (US, DE, UK) and none on others: register both on the scope.
      if (entry.kind === 'help' && !chord.modifiers.includes('Shift')) {
        scope.register([...chord.modifiers, 'Shift'], chord.key, (event) => !runEntry(keys, entry, event));
      }
    }
  }
  let escape: KeymapEventHandler | null = null;
  return keys.watchEscape((wanted) => {
    if (wanted && !escape) escape = scope.register([], escapeKey, (event) => !keys.escape(event));
    else if (!wanted && escape) {
      scope.unregister(escape);
      escape = null;
    }
  });
}

/** Whether the book used the key pressed, matching `SCOPE_KEYS` as `registerScanKeys` binds them. */
function usedKey(keys: ScanKeys, event: KeyboardEvent): boolean {
  for (const entry of SCOPE_KEYS) {
    if (entry.chords.some((chord) => matchesChord(entry, chord, event))) return runEntry(keys, entry, event);
  }
  return false;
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
