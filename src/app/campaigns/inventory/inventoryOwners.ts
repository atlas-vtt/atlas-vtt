import type { App } from 'obsidian';
import { AssetService, type TokenAsset } from '../../services/AssetService';
import { CampaignFiles } from '../CampaignFiles';
import { CampaignPlay } from '../campaignPlay';
import { CampaignService } from '../CampaignService';
import { CampaignPlayers } from '../players/CampaignPlayers';

/** A character a campaign gave one of its players: whose inventory the campaign keeps. */
export interface InventoryOwner {
  readonly campaignId: string;
  readonly campaignName: string;
  /** The character's library token, which names its book. */
  readonly characterId: string;
  readonly characterName: string;
  /** The collection its library token is in, whose rules and tables are the character's. */
  readonly collection: string;
  readonly playerId: string;
  readonly playerName: string;
}

/** A campaign with the characters its players own; none in a campaign whose players have none yet. */
export interface CampaignOwners {
  readonly id: string;
  readonly name: string;
  readonly owners: readonly InventoryOwner[];
}

/**
 * The campaigns that have players, the one being played first, then the most recently played, each
 * with its players' characters. A character whose library token is gone is left out.
 */
export function campaignsWithPlayers(app: App): CampaignOwners[] {
  const files = CampaignFiles.forApp(app);
  const players = CampaignPlayers.forApp(app);
  if (files === undefined || players === undefined) return [];
  const tokens = new Map(AssetService.getInstance(app).loadedTokenAssets().map((token) => [token.id, token]));
  const playing = CampaignPlay.forApp(app).playing();
  return new CampaignService(files).list()
    .sort((a, b) => Number(b.id === playing) - Number(a.id === playing))
    .flatMap(({ id, name }) => {
      const roster = players.of(id).players;
      if (roster.length === 0) return [];
      const owners = roster.flatMap((player) => player.characters.flatMap((characterId): InventoryOwner[] => {
        const token = tokens.get(characterId);
        return token === undefined ? [] : [{ campaignId: id, campaignName: name, characterId, characterName: token.name, collection: token.collection, playerId: player.id, playerName: player.name }];
      }));
      return [{ id, name, owners }];
    });
}

/** The players' characters whose statblock or note is the note at `path`, in every campaign that has them. */
export function ownersOfNote(app: App, path: string): InventoryOwner[] {
  const linking = new Set(AssetService.getInstance(app).loadedTokenAssets().filter((token: TokenAsset) => token.statblockPath === path).map(({ id }) => id));
  if (linking.size === 0) return [];
  return campaignsWithPlayers(app).flatMap(({ owners }) => owners.filter(({ characterId }) => linking.has(characterId)));
}
