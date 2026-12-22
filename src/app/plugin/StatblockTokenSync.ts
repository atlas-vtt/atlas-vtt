import { App, TFile, type EventRef } from 'obsidian';
import type { ViewAtlasStore } from '../storeFactory';
import type { TokenEntity } from '../types';
import type { TokenUpdates } from '../types/viewState';
import { playedResources, type ResourceRules, type ResourceRulesProvider } from '../resources/collectionResources';
import { atHome } from '../resources/otherReadings';
import type { ResourceDefinition } from '../resources/resourceTypes';
import { followStatblockResources, type ResourceTokens } from '../resources/rulesFollowing';
import { refieldedResources, type StatblockFields } from '../resources/statblockResourceSync';
import { isHistoryTravelling, runUntracked } from '../stores/history';
import { everyLevelObjects } from '../levels/levelObjects';
import { sceneTokens } from '../tokens/offMap';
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
  /** Link changes of the statblock link service, applied in the order they came. */
  private linkChanges: Promise<void> = Promise.resolve();
  private destroyed = false;
  /** What this map's tokens last followed, the collection's resources and those only the campaign has, and the map they were read for. */
  private followedRules: { mapPath: string | null; definitions: readonly ResourceDefinition[] } | null = null;
  private readonly stopTokens: () => void;

  constructor(
    private readonly obsApp: App,
    private readonly store: ViewAtlasStore,
    private readonly tokenStatblockLinkService: StatblockTokenLinks,
    private readonly resourceRules: ResourceRulesProvider,
  ) {
    this.metadataChange = obsApp.metadataCache.on('changed', (file) => this.metadataChanged(file));
    tokenStatblockLinkService.on('link-changed', this.handleLinkChange);
    this.stopTokens = store.subscribe((state, before) => this.tokensChanged(state.objects.tokens, before.objects.tokens));
  }

  public prepareToken(token: TokenEntity): Promise<TokenEntity> {
    return statblockTokenAppearance(this.obsApp, token, this.tokenStatblockLinkService, () => playedResources(this.resourceRules()));
  }

  public destroy(): void {
    this.destroyed = true;
    this.stopTokens();
    this.obsApp.metadataCache.offref(this.metadataChange);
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
      syncLinkedTokens(this.store, statblockPath, statblock, playedResources(this.resourceRules()), null);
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
   * saved, a campaign played or no longer): each turns to what it holds by them, and linked ones
   * start the resources they do not hold yet and read those again whose statblock field is another
   * than when they last followed.
   */
  public followRules(): void {
    const { isPlayerView, mapPath } = this.store.getState();
    if (isPlayerView) return;
    const definitions = trackedResources(this.resourceRules());
    const seen = this.followedRules;
    this.followedRules = { mapPath, definitions };
    // Another map's rules say nothing of what this map's tokens hold
    const refielded = seen?.mapPath === mapPath ? refieldedResources(seen.definitions, definitions) : [];
    // Once everyone heard of the new rules: the party's values part from the tokens before those turn home
    runInBackground(
      Promise.resolve().then(() => followStatblockResources(this.resourceTokens(mapPath), this.resourceRules, refielded, this.readStatblock)),
      'Following token resources',
    );
  }

  /** Tokens that joined the scene, or that an undo put back, hold their values by the rules of then. */
  private tokensChanged(tokens: Readonly<Record<string, TokenEntity>>, before: Readonly<Record<string, TokenEntity>>): void {
    if (tokens === before || this.followedRules === null || this.store.getState().isMapLoading) return;
    const travelling = isHistoryTravelling(this.store);
    const joined = Object.entries(tokens).filter(([id, token]) => token !== before[id] && (travelling || before[id] === undefined));
    if (joined.length === 0) return;
    if (this.resourceRules().plays === 'campaign' || joined.some(([, token]) => token.otherReadings !== undefined)) this.followRules();
  }

  private resourceTokens(mapPath: string | null): ResourceTokens {
    const isGone = (): boolean => this.destroyed || this.store.getState().mapPath !== mapPath;
    return {
      tokens: () => (isGone() ? {} : sceneTokens(everyLevelObjects(this.store.getState()))),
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
      if (this.resourceRules().plays === 'campaign') this.followRules();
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
      ...buildStatblockLinkUpdates(statblock, currentName, this.resourceRules().collection, atHome(token).resources),
    };
  }
}

/** Every resource the map's tokens hold a value of: its collection's, and those the played campaign alone has. */
function trackedResources({ collection, campaign }: ResourceRules): ResourceDefinition[] {
  const own = new Set(collection.map(({ key }) => key));
  return [...collection, ...(campaign ?? []).filter(({ key }) => !own.has(key))];
}
