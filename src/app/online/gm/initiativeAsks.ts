import { initiativeRulesForMap } from '../../gameSystems/initiativeRules';
import { InitiativeFormulas } from '../../initiative/initiativeFormulas';
import type { ModifierStatblock } from '../../initiative/modifierFields';
import { waitingTurns, type WaitingTurn } from '../../initiative/playersAsks';
import { nameplateShownToPlayers } from '../../pixi/token-renderer/nameplateVisibility';
import { textForPlayers } from '../../services/noteText/noteText';
import type { InitiativeRules } from '../../types/initiativeRulesTypes';
import { MAX_NAME, type RollAsk } from '../protocol/index.ts';
import type { MapLayerSource } from './atlasMapLayers.ts';
import type { SceneStore } from './atlasView.ts';
import { HeldInitiative, type HeldInitiativePorts } from './heldInitiative.ts';
import { gatedStatblocks } from './book/statblockGate.ts';
import { standingAsks, type InitiativeAsksPorts, type InitiativeTab } from './PlayerInitiative.ts';
import type { AtlasInputs } from './sceneSignal.ts';

export interface SceneAsksPorts extends Pick<HeldInitiativePorts, 'setTimer'> {
  /** The shared tab's map with its rules, or null while it cannot be read. */
  mapLayers(): MapLayerSource | null;
  atlas(): Pick<AtlasInputs, 'settings'>;
  /** A statblock note as initiative reads it (`readModifierStatblock`); without it statblocks add nothing. */
  readStatblock?: ((path: string) => Promise<ModifierStatblock | null>) | undefined;
  /** What the asks are told as changed, without a change of the scene or of Atlas: a statblock was read, or one was answered while the GM works on another scene. */
  changed(): void;
}

/**
 * Which rolls the shared scene's tracker waits for from players, one for the scene and all its floors. An ask
 * says who is asked; what they roll is worked out by the map's rules at each reading, for what its player
 * is told and again as they answer.
 */
export class InitiativeAsks implements InitiativeAsksPorts {
  readonly held: HeldInitiative;
  private readonly formulas: InitiativeFormulas;
  private last: InitiativeRules | null = null;
  private stopStatblocks: (() => void) | null = null;

  constructor(private readonly store: SceneStore, private readonly ports: SceneAsksPorts) {
    this.formulas = new InitiativeFormulas(async (path) => (await ports.readStatblock?.(path)) ?? null, () => ports.changed());
    this.held = new HeldInitiative(store, {
      setTimer: (run, ms) => ports.setTimer(run, ms),
      changed: () => ports.changed(),
      thrown: (state) => waitingTurns(state, this.rules()).flatMap(({ asked }) => (asked?.thrown ? [asked.id] : [])),
    });
  }

  start(): void {
    this.stopStatblocks ??= gatedStatblocks.onChange((path) => this.formulas.refresh(path));
  }

  stop(): void {
    this.stopStatblocks?.();
    this.stopStatblocks = null;
  }

  tab(): InitiativeTab {
    return this.store.getState();
  }

  /** The map's initiative rules; while the tab cannot be read (the GM works on another scene) as last read. */
  rules(): InitiativeRules {
    const layers = this.ports.mapLayers();
    if (layers !== null || this.last === null) this.last = initiativeRulesForMap(layers?.rules() ?? null, layers?.presets() ?? [], this.store.getState().mapPath);
    return this.last;
  }

  taken(): boolean {
    return this.ports.atlas().settings.playersRollInitiative === true;
  }

  formulaOf(entry: WaitingTurn): string | null {
    return this.formulas.of(entry, this.store.getState().objects.tokens, this.rules());
  }

  /** The initiative the GM asks for each token now, by GM id, as its player is told it: the token's name only where players read it. */
  shared(): ReadonlyMap<string, readonly RollAsk[]> {
    const asks = new Map<string, RollAsk[]>();
    const { objects, tokenSettings } = this.store.getState();
    for (const { id, tokenId, formula } of standingAsks(this)) {
      const token = objects.tokens[tokenId];
      const named = token?.kind === 'character' && nameplateShownToPlayers(token, tokenSettings?.showNameplates ?? false, this.ports.atlas().settings.showNames);
      const name = named ? textForPlayers(token.name, 'a token') : '';
      const ask: RollAsk = { id, formula, ...(name !== '' && { name: name.slice(0, MAX_NAME) }) };
      asks.set(tokenId, [...(asks.get(tokenId) ?? []), ask]);
    }
    return asks;
  }
}
