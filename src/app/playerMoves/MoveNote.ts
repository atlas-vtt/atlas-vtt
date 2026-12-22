import { t } from '../i18n';
import type { MoveRefusedReason } from '../online/protocol/index';

/** How long the note stands. */
const NOTE_MS = 1_800;

/** A few words on the player window, above the finger that found a token it may not move, saying why. */
export class MoveNote {
  private element: HTMLElement | null = null;
  private timer = 0;

  constructor(private readonly parent: HTMLElement) {}

  /** Shows why at `at`, given from the middle of the players' picture. */
  show(reason: MoveRefusedReason, at: { readonly x: number; readonly y: number }): void {
    this.clear();
    const element = this.parent.createDiv({ cls: 'atlas-player-move-note', text: t(reason === 'turn' ? 'player.notItsTurn' : 'player.movesPaused') });
    element.setCssProps({ '--atlas-player-move-note-x': `${at.x}px`, '--atlas-player-move-note-y': `${at.y}px` });
    this.element = element;
    this.timer = this.parent.win.setTimeout(() => this.clear(), NOTE_MS);
  }

  clear(): void {
    this.parent.win.clearTimeout(this.timer);
    this.element?.remove();
    this.element = null;
  }
}
