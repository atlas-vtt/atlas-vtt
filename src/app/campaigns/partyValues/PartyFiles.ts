import { campaignFolderOf } from '../campaignPaths';
import type { CampaignStorage } from '../CampaignFiles';
import type { Campaign } from '../campaignTypes';
import { parseCampaign } from '../campaignValidation';
import type { CharacterFiles } from './CharacterFiles';
import { charactersPathIn, emptyCharacters, isWritable, partyValuesOf, withPartyChanges, type StoredCharacters } from './charactersFile';
import type { PartyChangeMap } from './partyChanges';
import type { PartyValues } from './partyKeys';

/** What the sync needs of the vault's campaigns: their files, and the file that holds a campaign (null for none). */
export type PartyCampaigns = CampaignStorage & { pathOf(id: string): string | null };

/** The campaigns' characters files as `PartySync` reads and writes them: a campaign's values, and whether they can be changed. */
export class PartyFiles {
  constructor(private readonly campaigns: PartyCampaigns, private readonly characters: CharacterFiles) {}

  private campaign(campaignId: string): Campaign | null {
    const entry = this.campaigns.entries().find((stored) => stored.id === campaignId);
    return entry ? parseCampaign(entry) : null;
  }

  /** Whether the campaign's maps play by their collections' rules while it keeps a system of its own. */
  isResting(campaignId: string): boolean {
    return this.campaign(campaignId)?.restingSystem !== undefined;
  }

  isWritable(campaignId: string): boolean {
    const campaign = this.campaign(campaignId);
    if (!campaign || campaign.readOnly === true) return false;
    const stored = this.stored(campaignId);
    return !stored || isWritable(stored);
  }

  /** Writes changes into the campaign's characters file, creating it in the campaign's folder. */
  write(campaignId: string, changes: PartyChangeMap): void {
    const change = (stored: StoredCharacters): StoredCharacters => withPartyChanges(stored, changes);
    if (this.characters.pathOf(campaignId) !== null) {
      this.characters.update(campaignId, change);
      return;
    }
    const campaignPath = this.campaigns.pathOf(campaignId);
    if (campaignPath === null) return;
    this.characters.createAt(charactersPathIn(campaignFolderOf(campaignPath)), change(emptyCharacters(campaignId)), change);
  }

  private stored(campaignId: string): StoredCharacters | undefined {
    return this.characters.entries().find((stored) => stored.id === campaignId);
  }

  values(campaignId: string): PartyValues {
    const stored = this.stored(campaignId);
    return stored ? partyValuesOf(stored) : {};
  }
}
