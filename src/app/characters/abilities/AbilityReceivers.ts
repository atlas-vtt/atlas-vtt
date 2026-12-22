import type { App } from 'obsidian';
import { onOwnersChange } from '../../campaigns/inventory/campaignInventories';
import { campaignsWithPlayers } from '../../campaigns/inventory/inventoryOwners';
import { AssetService } from '../../services/AssetService';
import { TemplateLibrary } from '../../statblocks/library/TemplateLibrary';
import type { StatblockTemplate } from '../../statblocks/model/templateTypes';
import { TEMPLATE_KEY } from '../../statblocks/notes/statblockSource';
import { abilityLists, type AbilityList } from './abilityLists';

/** A campaign's character an ability can be given to. */
export interface AbilityReceiver {
  readonly id: string;
  readonly name: string;
  readonly player: string;
  readonly campaign: string;
  /** The note its token names as its statblock, whatever stands in it; null for none. */
  readonly note: string | null;
  /** Its statblock note; null where it has none Atlas writes, and then nothing can be given to it. */
  readonly path: string | null;
  readonly template: StatblockTemplate | null;
  readonly lists: readonly AbilityList[];
}

/** The template the note at `path` names, as saved; null for a note without one. */
function templateOf(app: App, path: string): StatblockTemplate | null {
  const file = app.vault.getFileByPath(path);
  const id: unknown = file === null ? undefined : app.metadataCache.getFileCache(file)?.frontmatter?.[TEMPLATE_KEY];
  return typeof id === 'string' ? TemplateLibrary.forApp(app).get(id)?.template ?? null : null;
}

/** The characters of every campaign's players, each with the ability lists of its statblock. */
export function readReceivers(app: App): AbilityReceiver[] {
  const statblocks = new Map(AssetService.getInstance(app).loadedTokenAssets().map(({ id, statblockPath }): [string, string | null | undefined] => [id, statblockPath]));
  return campaignsWithPlayers(app).flatMap(({ name: campaign, owners }) => owners.map((owner): AbilityReceiver => {
    const path = statblocks.get(owner.characterId) || null;
    const template = path === null ? null : templateOf(app, path);
    return {
      id: `${owner.campaignId}/${owner.characterId}`, name: owner.characterName, player: owner.playerName, campaign, note: path,
      path: template === null ? null : path, template, lists: template === null ? [] : abilityLists(template),
    };
  }));
}

/** `readReceivers` kept up to date while something listens; every give button of a base reads the one list. */
export class AbilityReceivers {
  private static readonly instances = new WeakMap<App, AbilityReceivers>();

  static forApp(app: App): AbilityReceivers {
    const held = AbilityReceivers.instances.get(app) ?? new AbilityReceivers(app);
    AbilityReceivers.instances.set(app, held);
    return held;
  }

  private readonly listeners = new Set<() => void>();
  private stops: (() => void)[] = [];
  private list: readonly AbilityReceiver[] = [];

  private constructor(private readonly app: App) {}

  readonly current = (): readonly AbilityReceiver[] => this.list;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.follow();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  };

  private follow(): void {
    const { metadataCache } = this.app;
    const read = (): void => {
      this.list = readReceivers(this.app);
      for (const listener of [...this.listeners]) listener();
    };
    const changed = metadataCache.on('changed', (file) => {
      if (this.list.some(({ note }) => note === file.path)) read();
    });
    this.stops = [onOwnersChange(this.app, read), TemplateLibrary.forApp(this.app).subscribe(read), () => metadataCache.offref(changed)];
    read();
  }

  private stop(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
  }
}
