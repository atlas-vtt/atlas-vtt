import type { CampaignChoices } from '../campaignChoices.ts';
import type { RulesOwner } from '../tableRules.ts';
import { campaignPick, type CampaignPick } from './campaignPicker.ts';

/** What the campaign step needs of the control it stands in. */
export interface CampaignStepHost {
  readonly campaigns: CampaignChoices;
  /** The map the GM is on. */
  mapPath(): string | null;
  /** Draws the open surface again. */
  redraw(): void;
  /** Starts a table of the campaign. */
  start(campaignId: string): void;
}

/**
 * The GM's answers in the start menu, kept while its surface is drawn anew: the campaign picked,
 * what is typed into the search, and the name of the first campaign in a vault without any.
 */
export class CampaignStep {
  /** The campaign the GM picked for the next table; null until they pick one. */
  private picked: string | null = null;
  private query = '';
  private name = '';
  private nameError: string | null = null;

  constructor(private readonly host: CampaignStepHost) {}

  /** The campaigns and the one a table plays: `running` while one runs, else the one the next would. */
  pick(running: string | null = null): CampaignPick {
    const { campaigns } = this.host;
    const pick = campaignPick(campaigns.list(), running ?? this.picked, this.query);
    const rules = pick.chosen === null ? null : campaigns.rules(pick.chosen, this.host.mapPath());
    return { ...pick, rules, name: this.name, nameError: this.nameError };
  }

  /** The menu closed: a search is not kept for the next time. */
  closed(): void {
    this.query = '';
    this.nameError = null;
  }

  readonly actions = {
    choose: (campaignId: string): void => {
      this.picked = campaignId;
      this.host.redraw();
    },
    search: (query: string): void => {
      this.query = query;
    },
    typeName: (name: string): void => {
      this.name = name;
      this.nameError = null;
    },
    start: (): void => this.start(),
  };

  /** Lets the maps of the campaign the surface shows play by its rules or their collections'. */
  useRules(owner: RulesOwner, running: string | null): void {
    const { chosen } = this.pick(running);
    if (chosen !== null) this.host.campaigns.useRules(chosen, owner);
  }

  /** Starts on the chosen campaign; in a vault without one, makes the campaign the GM named first. */
  private start(): void {
    const { list, chosen } = this.pick();
    if (chosen !== null) return this.host.start(chosen);
    if (list === null) return;
    this.nameError = this.host.campaigns.nameError(this.name);
    if (this.nameError !== null) return this.host.redraw();
    const made = this.host.campaigns.create(this.name);
    this.name = '';
    this.picked = made;
    this.host.start(made);
  }
}
