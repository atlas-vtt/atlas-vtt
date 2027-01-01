import { collectionResources, readingIn } from '../../resources/collectionResources';
import type { ResourceDefinition } from '../../resources/resourceTypes';
import { campaignFolderOf } from '../campaignPaths';
import type { CampaignStorage } from '../CampaignFiles';
import type { Campaign } from '../campaignTypes';
import { parseCampaign } from '../campaignValidation';
import type { CharacterFiles } from './CharacterFiles';
import { charactersPathIn, emptyCharacters, isWritable, partyValuesOf, readingsNamedIn, withPartyChanges, withReadingsNamed, type OlderReading, type StoredCharacters } from './charactersFile';
import type { PartyChangeMap } from './partyChanges';
import type { PartyValues } from './partyKeys';

/** What the sync needs of the vault's campaigns: their files, and the file that holds a campaign (null for none). */
export type PartyCampaigns = CampaignStorage & { pathOf(id: string): string | null };

/** The campaigns' characters files as `PartySync` reads and writes them: a campaign's values, and whether they can be changed. */
export class PartyFiles {
  /** The files that wait for their readings' names (`nameReadings`), by campaign: as stored, and with the names as they were first told. */
  private readonly unnamed = new Map<string, { readonly stored: StoredCharacters; readonly named: StoredCharacters }>();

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

  /**
   * Names the readings an older Atlas left out, those it can tell. The names are written into the file of
   * the campaign that is `played`; of any other they are kept in mind, and its file stays as it is until
   * they would be others by now, as once the GM gave it another system: then those first told are written.
   */
  nameReadings(played: string | null): void {
    for (const stored of this.characters.entries()) {
      const { id } = stored;
      const now = this.isWritable(id) ? withReadingsNamed(stored, this.olderReading(id)) : stored;
      const known = this.unnamed.get(id);
      const named = known?.stored === stored ? withReadingsNamed(known.named, this.olderReading(id)) : now;
      this.unnamed.delete(id);
      if (named === stored) continue;
      if (id !== played && JSON.stringify(named) === JSON.stringify(now)) this.unnamed.set(id, { stored, named });
      else this.characters.update(id, (each) => withReadingsNamed(withReadingsNamed(each, readingsNamedIn(named)), this.olderReading(id)));
    }
  }

  /** Writes changes into the campaign's characters file, creating it in the campaign's folder. */
  write(campaignId: string, changes: PartyChangeMap, report?: (saved: boolean) => void): void {
    const change = (stored: StoredCharacters): StoredCharacters => withPartyChanges(stored, changes, this.olderReading(campaignId));
    if (this.characters.pathOf(campaignId) !== null) {
      this.characters.update(campaignId, change, report);
      return;
    }
    const campaignPath = this.campaigns.pathOf(campaignId);
    if (campaignPath === null) return report?.(false);
    this.characters.createAt(charactersPathIn(campaignFolderOf(campaignPath)), change(emptyCharacters(campaignId)), change, report);
  }

  private stored(campaignId: string): StoredCharacters | undefined {
    return this.characters.entries().find((stored) => stored.id === campaignId);
  }

  values(campaignId: string): PartyValues {
    const stored = this.stored(campaignId);
    const waiting = this.unnamed.get(campaignId);
    return stored ? partyValuesOf(waiting?.stored === stored ? waiting.named : stored) : {};
  }
}
