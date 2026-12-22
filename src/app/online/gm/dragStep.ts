import { holdTokens } from '../../lighting/sightOnDrop';
import { abandonHistoryTransaction, beginHistoryTransaction, endHistoryTransaction } from '../../stores/history';
import type { HeldTokens } from '../../types/viewUIState';
import type { MoveState, MoveStore } from './playerMoves.ts';

/**
 * The one undo step and the one hold the players' drags share while any runs: their tokens are held
 * from where each was taken (`holdTokens`, so sight on drop waits as for the GM's drag), and every
 * write between the first drag's begin and the last one's end is one step back.
 */
export class DragStep {
  private readonly store: MoveStore;
  /** Whether the history transaction is open, and whether something in it moved for good. */
  private open = false;
  private changed = false;
  /** The held tokens as these drags last wrote them: any other value means the GM holds tokens. */
  private held: HeldTokens | null = null;
  /** Whether these drags write now: the store's listeners then hear of no change of the GM's. */
  writing = false;

  constructor(store: MoveStore) {
    this.store = store;
  }

  /** Whether the hold in `state` is still the one these drags wrote. */
  owns(state: MoveState): boolean {
    return state.heldTokens === this.held;
  }

  /** A drag begins, or takes on more tokens: `tokenIds` are all that are held now. */
  begin(tokenIds: readonly string[]): void {
    if (!this.open) {
      beginHistoryTransaction(this.store);
      this.open = true;
      this.changed = false;
    }
    this.hold(tokenIds);
  }

  /** Notes these tokens as held, each from the place it was taken at. */
  hold(tokenIds: readonly string[]): void {
    holdTokens({
      getState: () => {
        const { objects, heldTokens } = this.store.getState();
        const setHeldTokens = (held: HeldTokens): void => this.write((draft) => {
          draft.heldTokens = held;
        });
        return { objects, heldTokens, setHeldTokens };
      },
    }, [...tokenIds]);
    this.held = this.store.getState().heldTokens;
  }

  /** Something moved for good: the step stays in the history. */
  moved(): void {
    this.changed = true;
  }

  /** The last drag ended: lets go of a hold that is still these drags' own (the drop's write may have let go already), and closes the step. */
  end(): void {
    const state = this.store.getState();
    if (this.owns(state) && !state.isDragging && Object.keys(state.heldTokens).length > 0) this.write((draft) => {
      draft.heldTokens = {};
    });
    this.held = null;
    if (!this.open) return;
    this.open = false;
    if (this.changed) endHistoryTransaction(this.store);
    else abandonHistoryTransaction(this.store);
  }

  write(recipe: (draft: MoveState) => void): void {
    this.writing = true;
    try {
      this.store.setState(recipe);
    } finally {
      this.writing = false;
    }
  }
}
