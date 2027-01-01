import type { ResourceDefinition } from '../../../resources/resourceTypes';
import { resourceUpdate, withCurrent } from '../../../resources/resourceValues';
import type { ViewState } from '../../../types/viewState';
import { currentAfter, editableValue, withMaxValue, type ResourceEdit } from './resourceEdit.ts';
import { playable, type SceneLoad } from '../atlasView.ts';
import type { WriteLane } from '../waitingWrites.ts';

/** An edit of a token in the shared scene. */
export type TokenResourceEdit = Extract<ResourceEdit, { readonly kind: 'token' }>;
/** What became of an edit: the current value the resource holds after it (and its maximum, where the edit set one), or null when it was refused. */
export type ResourceAnswer = (taken: number | null, max?: number) => void;

/** What resource writes read and write of an Atlas tab's store. */
export type ResourceWriteState = Pick<ViewState, 'objects'> & SceneLoad;

export interface ResourceWriteStore {
  getState(): ResourceWriteState;
  /** A write as the GM's own: Atlas's history records it as one undo step. */
  setState(recipe: (draft: ResourceWriteState) => void): void;
}

export interface ResourceWritePorts {
  /** The resource definitions the scene's tokens are drawn by. */
  definitions(): readonly ResourceDefinition[];
  ownerOf(tokenId: string): string | undefined;
  /** Where an edit is written, or waits while an undo step is open. */
  readonly writes: WriteLane;
  written?(path: string): Promise<void>;
}

interface Waiting {
  readonly edit: TokenResourceEdit;
  readonly answer: ResourceAnswer;
}

const loaded = (state: ResourceWriteState): boolean => playable(state);

/**
 * Players' edits of their characters' resources on the shared scene, written as the GM's own: one
 * undo step each, through `resourceUpdate` on the token as the store holds it then, clamped to the
 * resource's range. A maximum the player set by hand is remembered as the GM's would be
 * (`overriddenMax`); one the token takes from its note is not. While a gesture has an undo step open
 * an edit waits (`WaitingWrites`), of numbers written one after the other the latest, and is checked again when its
 * turn comes: the token must still be its sender's and the resource one they may change. An edit that
 * is not taken is answered with null.
 */
export class ResourceWrites {
  private readonly store: ResourceWriteStore;
  private readonly ports: ResourceWritePorts;
  /** The edits not written yet, in their order, each with one turn. */
  private waiting: readonly { current: Waiting }[] = [];

  constructor(store: ResourceWriteStore, ports: ResourceWritePorts) {
    this.store = store;
    this.ports = ports;
  }

  async written(path: string): Promise<void> {
    await this.ports.written?.(path);
  }

  /** Ends the writes: edits that wait are refused. */
  stop(): void {
    this.ports.writes.forget();
    const { waiting } = this;
    this.waiting = [];
    for (const { current } of waiting) current.answer(null);
  }

  write(edit: TokenResourceEdit, answer: ResourceAnswer): void {
    if (!loaded(this.store.getState())) return answer(null);
    const earlier = this.waiting.findLast(({ current }) => current.edit.tokenId === edit.tokenId && current.edit.key === edit.key);
    // The latest number of the player's wins over one that waits, and what becomes of it is the answer to that one too; a step counts beside both.
    if (earlier !== undefined && earlier.current.edit.add === undefined && edit.add === undefined) {
      const before = earlier.current.answer;
      earlier.current = { edit, answer: (taken, max) => (before(taken, max), answer(taken, max)) };
      return;
    }
    const turn = { current: { edit, answer } };
    this.waiting = [...this.waiting, turn];
    this.ports.writes.take({
      from: edit.from, patient: true,
      write: () => {
        this.waiting = this.waiting.filter((waits) => waits !== turn);
        this.apply(turn.current.edit, turn.current.answer);
      },
    });
  }

  private apply(edit: TokenResourceEdit, answer: ResourceAnswer): void {
    const state = this.store.getState();
    const token = state.objects.tokens[edit.tokenId];
    const { max } = edit;
    const value = token === undefined || !loaded(state) || this.ports.ownerOf(edit.tokenId) !== edit.from ? null : editableValue(token, this.ports.definitions(), edit.key, edit.tracked, max !== undefined);
    if (token === undefined || value === null) return answer(null);
    const next = max === undefined ? withCurrent(value, currentAfter(value.current, edit)) : withMaxValue(value, currentAfter(value.current, edit), max.value, max.fixed);
    const byHand = max?.route.kind === 'hand';
    const newlyByHand = byHand && token.overriddenMax?.includes(edit.key) !== true;
    if (next.current !== value.current || next.max !== value.max || newlyByHand) {
      const update = resourceUpdate(token, edit.key, next, byHand);
      this.store.setState((draft) => {
        const live = draft.objects.tokens[edit.tokenId];
        if (live !== undefined) Object.assign(live, update);
      });
    }
    if (max === undefined) answer(next.current);
    else answer(next.current, next.max);
  }
}
