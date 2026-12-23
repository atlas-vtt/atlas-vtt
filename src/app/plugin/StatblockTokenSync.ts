import { App, TFile, type EventRef } from 'obsidian';
import type { ViewAtlasStore } from '../storeFactory';
import type { TokenEntity } from '../types';
import type { TokenUpdates } from '../types/viewState';
import { heldResources, playedResources, type ResourceRulesProvider } from '../resources/collectionResources';
import { atHome, namedBefore } from '../resources/otherReadings';
import { collectionReadings, followStatblockResources, type CollectionReadings, type ResourceTokens } from '../resources/rulesFollowing';
import type { StatblockFields } from '../resources/statblockResourceSync';
import { isHistoryTravelling, runUntracked } from '../stores/history';
import { everyLevelObjects } from '../levels/levelObjects';
import { sceneTokens } from '../tokens/offMap';
import { COLLECTION_SETTINGS_CHANGED } from '../services/assetEvents';
import type { TokenStatblockLinkService, LinkChangeEvent } from '../services/TokenStatblockLinkService';
import { buildStatblockLinkUpdates } from '../pixi/token-renderer/statblockFrontmatter';
import { applyLinkChange, syncLinkedTokens } from '../pixi/token-renderer/statblockTokenSync';
import { runInBackground } from '../utils/backgroundTask';
import { statblockTokenAppearance } from './statblockTokenAppearance';

interface StatblockTokenLinks extends Pick<TokenStatblockLinkService,
  'readStatblockImage' | 'findAssetByAnyPath' | 'getStatblockLinkedToToken' |
  'linkTokenToStatblock' | 'readStatblockRecord'> {
  on(event: 'link-changed', listener: (change: LinkChangeEvent) => void): void;
  off(event: 'link-changed', listener: (change: LinkChangeEvent) => void): void;
}

/** Keeps the tokens of one map in step with their linked notes, read through the statblock resolver. */
export class StatblockTokenSync {
  private readonly metadataChange: EventRef;
  private readonly settingsChange: EventRef;
  /** Link changes of the statblock link service, applied in the order they came. */
  private linkChanges: Promise<void> = Promise.resolve();
  private destroyed = false;
  /** How the map's collection last read each resource as its tokens followed, the map that was for, and whether a campaign's system applied. */
  private followed: { mapPath: string | null; readings: CollectionReadings; played: boolean } | null = null;
  private readonly stopTokens: () => void;

  constructor(
    private readonly obsApp: App,
    private readonly store: ViewAtlasStore,
    private readonly tokenStatblockLinkService: StatblockTokenLinks,
    private readonly resourceRules: ResourceRulesProvider,
  ) {
    this.metadataChange = obsApp.metadataCache.on('changed', (file) => this.metadataChanged(file));
    // While a campaign's system applies, a saved collection changes no rules in force, but by what its tokens go home to
    this.settingsChange = obsApp.workspace.on(COLLECTION_SETTINGS_CHANGED, () => { if (this.followed?.played) this.followRules(); });
    tokenStatblockLinkService.on('link-changed', this.handleLinkChange);
    this.stopTokens = store.subscribe((state, before) => this.tokensChanged(state.objects.tokens, before.objects.tokens));
  }

  public prepareToken(token: TokenEntity): Promise<TokenEntity> {
    // A copy made while a campaign's system applied, pasted after its table closed
    if (token.shownReadings && this.followed && !this.followed.played) this.follow(new Set([token.id]));
    return statblockTokenAppearance(this.obsApp, token, this.tokenStatblockLinkService, () => playedResources(this.resourceRules()));
  }

  public destroy(): void {
    this.destroyed = true;
    this.stopTokens();
    this.obsApp.metadataCache.offref(this.metadataChange);
    this.obsApp.workspace.offref(this.settingsChange);
    this.tokenStatblockLinkService.off('link-changed', this.handleLinkChange);
  }

  private async metadataChanged(file: TFile): Promise<void> {
    const frontmatter = this.obsApp.metadataCache.getFileCache(file)?.frontmatter;
    if (!frontmatter) return;

    // A character or statblock note: it has hit points or is marked as one.
    const isCharacter = frontmatter.hp !== undefined ||
                       frontmatter.statblock !== undefined ||
                       frontmatter.isCharacter === true ||
                       frontmatter.type === 'character';
    if (!isCharacter) return;

    const statblockPath = file.path;
    await this.linkTokenNamedByImage(file);

    // Linked tokens follow the statblock as the resolver reads it (renamed keys, meanings),
    // untracked: a statblock edit must not become an undo step of this map. Their art stays:
    // a statblock is shared by many tokens, and its picture is only one of them.
    const statblock = await this.tokenStatblockLinkService.readStatblockRecord(statblockPath);
    if (statblock && !this.destroyed) {
      syncLinkedTokens(this.store, statblockPath, statblock, heldResources(this.resourceRules()), null);
    }
  }

  /**
   * A note whose picture names a token that links no statblock links that
   * token too. The picture alone never unlinks a token, takes one from another
   * statblock or changes the art of placed tokens: a statblock is shared by
   * many tokens, and its picture is only one of them.
   */
  private async linkTokenNamedByImage(file: TFile): Promise<void> {
    // Read through the link service so this listener and the writer agree
    // on which frontmatter key holds the statblock's image.
    const image = this.tokenStatblockLinkService.readStatblockImage(file);
    if (!image) return;
    const asset = await this.tokenStatblockLinkService.findAssetByAnyPath(image);
    if (!asset || asset.statblockPath) return;
    await this.tokenStatblockLinkService.linkTokenToStatblock(asset.imagePath, file.path, { updateStatblockAvatar: false, fromNote: true });
  }

  // A link reads its statblock first, so the changes are applied one after another, in order.
  private readonly handleLinkChange = (event: LinkChangeEvent): void => {
    this.linkChanges = this.linkChanges.then(() => this.applyStatblockLinkChange(event));
  };

  /**
   * The map's tokens follow its rules as they are now (a map loaded, a collection's settings
   * saved, a campaign played or no longer): each shows what it holds by them, and starts what it
   * never held by them.
   */
  public followRules(): void {
    const { isPlayerView, mapPath } = this.store.getState();
    if (isPlayerView) return;
    const rules = this.resourceRules();
    const now = collectionReadings(rules);
    // Another map's rules say nothing of what this map's tokens hold
    const before = this.followed?.mapPath === mapPath ? this.followed.readings : now;
    this.followed = { mapPath, readings: new Map([...before, ...now]), played: rules.plays === 'campaign' };
    this.nameBefore(before, now);
    this.follow();
  }

  /** What tokens hold by a reading the collection no longer has says so at once: until each is brought over, nobody takes its number for the new reading's. */
  private nameBefore(before: CollectionReadings, now: CollectionReadings): void {
    if ([...now].every(([key, reading]) => (before.get(key) ?? reading) === reading)) return;
    const host = this.resourceTokens(this.store.getState().mapPath);
    const entries = Object.entries(host.tokens()).flatMap(([id, token]) => {
      const { shownReadings } = namedBefore(token, before, now);
      return shownReadings === token.shownReadings ? [] : [{ id, changes: { shownReadings } }];
    });
    if (entries.length > 0) host.apply(entries);
  }

  /** The tokens `ids` name, or all of the map, follow the rules once everyone heard of them: the party lets go of the tokens before those go home. */
  private follow(ids?: ReadonlySet<string>): void {
    const { mapPath } = this.store.getState();
    runInBackground(
      Promise.resolve().then(() => followStatblockResources(this.resourceTokens(mapPath, ids), this.resourceRules, this.readStatblock)),
      'Following token resources',
    );
  }

  /** Tokens that joined the scene in play, or that an undo put back, show their values by the rules of then. Any other write looks at no token. */
  private tokensChanged(tokens: Readonly<Record<string, TokenEntity>>, before: Readonly<Record<string, TokenEntity>>): void {
    if (tokens === before || !this.followed) return;
    const { played } = this.followed;
    const travelling = isHistoryTravelling(this.store);
    if ((!played && !travelling) || this.store.getState().isMapLoading) return;
    const joined = Object.entries(tokens)
      .filter(([id, token]) => token !== before[id] && (travelling || before[id] === undefined) && (played || token.shownReadings))
      .map(([id]) => id);
    if (joined.length > 0) this.follow(new Set(joined));
  }

  private resourceTokens(mapPath: string | null, ids?: ReadonlySet<string>): ResourceTokens {
    const isGone = (): boolean => this.destroyed || this.store.getState().mapPath !== mapPath;
    return {
      tokens: () => {
        const tokens = isGone() ? {} : sceneTokens(everyLevelObjects(this.store.getState()));
        return ids ? Object.fromEntries(Object.entries(tokens).filter(([id]) => ids.has(id))) : tokens;
      },
      // Not an edit of the game master's: it must not become an undo step.
      apply: (entries) => runUntracked(this.store, () => this.store.getState().updateTokens(entries)),
    };
  }

  private readonly readStatblock = (path: string): Promise<StatblockFields | null> => this.tokenStatblockLinkService.readStatblockRecord(path);

  /**
   * Applies a link change to the open map. A link reads its statblock through the resolver first,
   * as closed maps are linked, so renamed keys and the template's meanings count.
   */
  private async applyStatblockLinkChange(event: LinkChangeEvent): Promise<void> {
    try {
      const statblock = event.type === 'linked' && event.statblockPath
        ? await this.tokenStatblockLinkService.readStatblockRecord(event.statblockPath)
        : null;
      if (this.destroyed) return;
      applyLinkChange(this.store, event, (token, statblockPath) => statblock && this.statblockLinkUpdates(token, statblockPath, statblock));
      // A link starts the token by its collection's rules, whatever is played
      if (this.followed?.played) this.followRules();
    } catch (error) {
      console.error('[StatblockTokenSync] Failed to apply a statblock link change:', error);
    }
  }

  private statblockLinkUpdates(token: TokenEntity, statblockPath: string, statblock: StatblockFields): TokenUpdates {
    const currentName = token.kind === 'character' ? token.name : undefined;
    return {
      statblockPath,
      // Maxima set by hand belonged to the previous statblock.
      overriddenMax: undefined,
      otherReadings: undefined,
      shownReadings: undefined,
      ...buildStatblockLinkUpdates(statblock, currentName, this.resourceRules().collection, atHome(token).resources),
    };
  }
}
