import type { App } from 'obsidian';
import type { PlacedTokenSource } from '../../characters/playerCharacters';
import type { ResourceRules } from '../../resources/collectionResources';
import type { HeldValue } from '../../resources/resourceTypes';
import type { ViewAtlasStore } from '../../storeFactory';
import { runUntracked } from '../../stores/history';
import type { CampaignPlay } from '../campaignPlay';
import { onPlayedCampaignChange } from '../playedCampaign';
import type { CharacterFiles } from './CharacterFiles';
import { changesBetween, withChanges, type PartyChangeMap } from './partyChanges';
import { samePartyValue, type PartyValues } from './partyKeys';
import { PartyCharacters, type PartyCharactersDeps } from './PartyCharacters';
import { PartyFiles, type PartyCampaigns } from './PartyFiles';
import type { PartyContext } from './partyReconcile';
import { PartyReconciler } from './PartyReconciler';

/** How long values wait after the last change before they are written to the campaign's file. */
export const PARTY_WRITE_MS = 500;

export interface PartySyncDeps extends PartyCharactersDeps {
  app: App;
  campaigns: PartyCampaigns;
  play: CampaignPlay;
  characters: CharacterFiles;
  /** What tokens of the map at `mapPath` hold their resources by. */
  resourceRules: (mapPath: string | null) => ResourceRules;
  /** Settles once the campaigns, their characters files and the library were read, in which each value finds its name and its character; nothing is kept or taken before. */
  ready: Promise<void>;
}

interface ViewLink {
  store: ViewAtlasStore;
  reconciler: PartyReconciler;
  unsubscribe: () => void;
}

/**
 * The played campaign's values of its player characters (`characters.json`), shared by every open
 * view. One per app. It mirrors the campaign's values into every view store (`partyValues`, as
 * Atlas's own write), where each store's `PartyReconciler` keeps the characters' tokens one with
 * them; a store whose values change otherwise (an edit, an undo) has them written to the file,
 * once its changes have rested `PARTY_WRITE_MS`, and mirrored to the other stores. Changes another
 * device makes to the file arrive through the vault's events. Off while no campaign is played, the
 * campaign cannot be changed (`readOnly`, a characters file of a later format) or the files are not
 * read yet: tokens keep values of their own then.
 */
export class PartySync {
  private static readonly instances = new WeakMap<App, PartySync>();

  /** The app's sync once the plugin opened it; undefined before. */
  static forApp(app: App): PartySync | undefined {
    return PartySync.instances.get(app);
  }

  static register(app: App, sync: PartySync): void {
    PartySync.instances.set(app, sync);
  }

  static release(app: App): void {
    PartySync.instances.get(app)?.destroy();
    PartySync.instances.delete(app);
  }

  private readonly views = new Map<string, ViewLink>();
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[] = [];
  private readonly pending: PartyChangeMap = new Map();
  private loaded = false;
  private destroyed = false;
  /** The campaign whose values are kept, and those values as this device knows them. */
  private campaignId: string | null = null;
  private values: PartyValues = {};
  private timer: number | null = null;
  /** The values whose last save failed: every receipt hears of them until each is on disk. */
  private readonly unsaved = new Set<string>();

  private readonly files: PartyFiles;
  private readonly party: PartyCharacters;

  constructor(private readonly deps: PartySyncDeps) {
    this.party = new PartyCharacters(deps, () => {
      this.settle();
      this.changed();
    });
    this.files = new PartyFiles(deps.campaigns, deps.characters, this.party.homeReading);
    const update = (): void => this.update();
    this.stops.push(onPlayedCampaignChange(deps.app, update, () => deps.play, () => deps.campaigns), deps.characters.onChange(update));
    void deps.ready.then(() => {
      this.loaded = true;
      this.party.libraryRead();
      this.update();
    }, (error: unknown) => console.error('[Atlas] Reading the campaigns\' characters failed:', error));
  }

  /** Keeps the store's player characters' values with the played campaign's from now on. */
  registerStore(viewId: string, store: ViewAtlasStore): void {
    this.unregisterStore(viewId);
    const reconciler = new PartyReconciler(store);
    const unsubscribe = store.subscribe((state) => state.partyValues, (values) => this.storeChanged(viewId, values));
    this.views.set(viewId, { store, reconciler, unsubscribe });
    if (this.campaignId !== null) {
      this.mirror(store);
      reconciler.setContext(this.context(this.campaignId, store));
    }
  }

  unregisterStore(viewId: string): void {
    const view = this.views.get(viewId);
    if (!view) return;
    view.unsubscribe();
    view.reconciler.destroy();
    this.views.delete(viewId);
  }

  /** Which library tokens are player characters may have changed: every view looks at its tokens again. */
  charactersChanged(): void {
    this.party.forget();
    if (!this.loaded) return;
    this.update();
    this.settle();
  }

  /** A collection may read its resources otherwise from now on: what an older Atlas wrote by it keeps the reading it had. */
  collectionRulesChanged(): void {
    if (!this.destroyed) this.files.nameReadings(this.target());
  }

  private settle(): void {
    for (const { reconciler } of this.views.values()) reconciler.settle();
  }

  /** Calls `listener` whenever the kept values may have changed (an edit, the file, another campaign); answers how to stop. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** The value a campaign keeps of a character's resource, by the rules its maps play by; or undefined. */
  value(campaignId: string, characterId: string, resourceKey: string): HeldValue | undefined {
    const values = this.valuesOf(campaignId);
    const key = this.party.shownKey(campaignId, characterId, resourceKey, values);
    return key === null ? undefined : values[key];
  }

  private valuesOf(campaignId: string): PartyValues {
    return campaignId === this.campaignId ? this.values : this.files.values(campaignId);
  }

  /** The player character a token was placed from, by its library token id; null for a token of no player character. */
  characterOf(token: PlacedTokenSource): string | null {
    return this.party.idOf(token);
  }

  /**
   * Sets a value the campaign keeps of a character, as Atlas's own write: no undo step. Every open
   * scene that holds the character shows it, when the campaign is played. False when the campaign
   * cannot be changed (gone, or written by a newer Atlas), or nobody knows yet by which reading the value is.
   */
  setValue(campaignId: string, characterId: string, resourceKey: string, value: HeldValue): boolean {
    const key = this.party.shownKey(campaignId, characterId, resourceKey, this.valuesOf(campaignId));
    if (key === null) return false;
    const changes: PartyChangeMap = new Map([[key, value]]);
    if (campaignId === this.campaignId) {
      this.take(changes, null);
      return true;
    }
    if (!this.files.isWritable(campaignId)) return false;
    this.files.write(campaignId, changes);
    return true;
  }

  /** Writes what waits for the file now; settles once it is on disk. */
  flush(): Promise<void> {
    this.startSave();
    return this.deps.characters.flush();
  }

  /** Starts saving ahead of the receipt. A failed save keeps the changes that still apply for the next try. */
  startSave(): void {
    const id = this.campaignId;
    if (id !== null) this.writePending(id, (saved, changes) => {
      if (this.campaignId !== id) return;
      for (const [key, value] of changes) {
        if (!saved && samePartyValue(this.values[key], value)) this.pending.set(key, value);
        if (saved || !this.pending.has(key)) this.unsaved.delete(key); else this.unsaved.add(key);
      }
    });
  }

  async written(): Promise<void> {
    await this.flush();
    while (this.deps.characters.hasUnwritten()) await this.deps.characters.flush(); // A newer value may be behind the one that failed.
    if (this.unsaved.size > 0) throw new Error('The character values could not be saved.');
  }

  destroy(): void {
    void this.flush();
    this.destroyed = true;
    this.listeners.clear();
    for (const stop of this.stops.splice(0)) stop();
    for (const viewId of [...this.views.keys()]) this.unregisterStore(viewId);
    this.campaignId = null;
  }

  /** The campaign whose values are kept now: the played one, once read, while it can be changed. */
  private target(): string | null {
    if (!this.loaded || this.destroyed) return null;
    const id = this.deps.play.playing();
    return id !== null && this.files.isWritable(id) ? id : null;
  }

  private update(): void {
    if (this.destroyed) return;
    // What an older Atlas wrote has its name before anything can change the system it was by, played or not; the file of a campaign nobody plays stays as it is
    this.files.nameReadings(this.target());
    const target = this.target();
    if (target === null || target !== this.campaignId) this.stop();
    if (target === null) return;
    // Naming and stopping change files, each of which comes back here at once and may have started the campaign by now
    if (target === this.campaignId) this.followFile(target);
    else this.start(target);
  }

  private start(campaignId: string): void {
    this.values = this.files.values(campaignId);
    // Every scene first, before the campaign counts as started: what one still remembers of an earlier table is no edit
    for (const { store } of this.views.values()) this.mirror(store);
    this.campaignId = campaignId;
    this.party.forget();
    for (const { store, reconciler } of this.views.values()) reconciler.setContext(this.context(campaignId, store));
    this.changed();
  }

  private stop(): void {
    const campaignId = this.campaignId;
    if (campaignId === null) return;
    this.campaignId = null;
    this.values = {};
    this.unsaved.clear();
    for (const { reconciler } of this.views.values()) reconciler.setContext(null);
    this.writePending(campaignId);
    this.changed();
  }

  /** Hands what waits to the campaign's file now. */
  private writePending(campaignId: string, report?: (saved: boolean, changes: PartyChangeMap) => void): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    if (this.pending.size === 0) return;
    const changes = new Map(this.pending);
    this.pending.clear();
    this.files.write(campaignId, changes, report && ((saved) => report(saved, changes)));
  }

  /** The file changed (here or on another device): its values reach the views, except where this device has changes waiting. */
  private followFile(campaignId: string): void {
    const onFile = this.files.values(campaignId);
    const changes = changesBetween(this.values, onFile, campaignId);
    for (const key of this.pending.keys()) changes.delete(key);
    if (changes.size === 0) return;
    this.values = withChanges(this.values, changes);
    for (const { store } of this.views.values()) this.mirror(store);
    this.changed();
  }

  /** A store's values changed by anything but this sync: they are the campaign's now. */
  private storeChanged(viewId: string, next: PartyValues): void {
    if (this.campaignId === null) return;
    const changes = changesBetween(this.values, next, this.campaignId);
    if (changes.size > 0) this.take(changes, viewId);
  }

  /** Takes changes as the campaign's: written to its file soon and shown in every view but `from`. */
  private take(changes: PartyChangeMap, from: string | null): void {
    this.values = withChanges(this.values, changes);
    for (const [key, value] of changes) this.pending.set(key, value);
    this.schedule();
    for (const [viewId, { store }] of this.views) if (viewId !== from) this.mirror(store);
    this.changed();
  }

  private schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), PARTY_WRITE_MS);
  }

  /** Shows a store the campaign's values, all of them as they are now: a part would leave the rest to look like changes of the store's. */
  private mirror(store: ViewAtlasStore): void {
    const { values } = this;
    if (store.getState().partyValues !== values) runUntracked(store, () => store.setState({ partyValues: values }));
  }

  private context(campaignId: string, store: ViewAtlasStore): PartyContext {
    return { campaignId, characterOf: (token) => this.characterOf(token), resourceRules: () => this.deps.resourceRules(store.getState().mapPath), oneField: this.party.oneField };
  }
}
