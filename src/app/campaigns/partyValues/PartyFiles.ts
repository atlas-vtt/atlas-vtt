import { collectionResources, readingIn } from '../../resources/collectionResources';
import type { ResourceDefinition } from '../../resources/resourceTypes';
import { campaignFolderOf } from '../campaignPaths';
import type { CampaignStorage } from '../CampaignFiles';
import type { Campaign } from '../campaignTypes';
import { parseCampaign } from '../campaignValidation';
import type { CharacterFiles } from './CharacterFiles';
import { charactersPathIn, emptyCharacters, isWritable, partyValuesOf, withPartyChanges, withReadingsNamed, type OlderReading, type StoredCharacters } from './charactersFile';
import type { PartyChangeMap } from './partyChanges';
import type { PartyValues } from './partyKeys';

/** What the sync needs of the vault's campaigns: their files, and the file that holds a campaign (null for none). */
export type PartyCampaigns = CampaignStorage & { pathOf(id: string): string | null };

/** The campaigns' characters files as `PartySync` reads and writes them: a campaign's values, and whether they can be changed. */
export class PartyFiles {
  /** `collectionReading` is how a character's own collection reads a resource; undefined while the library does not know the character. */
  constructor(private readonly campaigns: PartyCampaigns, private readonly characters: CharacterFiles, private readonly collectionReading: OlderReading) {}

  isWritable(campaignId: string): boolean {
    const campaign = this.campaign(campaignId);
    if (!campaign || campaign.readOnly === true) return false;
    const stored = this.stored(campaignId);
    return !stored || isWritable(stored);
  }

  private campaign(campaignId: string): Campaign | null {
    const entry = this.campaigns.entries().find((stored) => stored.id === campaignId);
    return entry ? parseCampaign(entry) : null;
  }

  /** How an older Atlas reads the values of the campaign, also while its system rests, of which it does not know. */
  private olderReading(campaignId: string): OlderReading {
    let tracked: readonly ResourceDefinition[] | null | undefined;
    return (characterId, resourceKey) => {
      if (tracked === undefined) {
        const campaign = this.campaign(campaignId);
        const system = campaign?.system ?? campaign?.restingSystem;
        tracked = system ? collectionResources(system) : null;
      }
      return readingIn(tracked, resourceKey) ?? this.collectionReading(characterId, resourceKey);
    };
  }

  /** Names the readings an older Atlas left out, in every campaign, by its system as it is now: those it can tell. */
  nameReadings(): void {
    for (const stored of this.characters.entries()) {
      const named = (each: StoredCharacters): StoredCharacters => withReadingsNamed(each, this.olderReading(stored.id));
      if (named(stored) !== stored && this.isWritable(stored.id)) this.characters.update(stored.id, named);
    }
  }

  /** Writes changes into the campaign's characters file, creating it in the campaign's folder. */
  write(campaignId: string, changes: PartyChangeMap): void {
    const change = (stored: StoredCharacters): StoredCharacters => withPartyChanges(stored, changes, this.olderReading(campaignId));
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
