import { characterOf, libraryTokenOf, type PlacedTokenSource } from '../../characters/playerCharacters';
import { readingIn, readingsOf, type ResourceRules } from '../../resources/collectionResources';
import { otherNames } from '../../resources/otherReadings';
import type { Reading } from '../../resources/resourceTypes';
import type { TokenAsset } from '../../services/AssetService';
import { FieldNames } from './FieldNames';
import { partyKey, type PartyKey, type PartyValues } from './partyKeys';

export interface PartyCharactersDeps {
  /** The library's tokens, read from memory. */
  tokens: () => readonly TokenAsset[];
  /** What a character of the library's `collection` holds its resources by, whatever map it is on. */
  characterRules: (collection: string | null) => ResourceRules;
  /** Whether a statblock has the names of a field that has two for one field. */
  oneField: (statblockPath: string) => Promise<boolean>;
}

/**
 * The player characters as the library knows them, for the values campaigns keep of them: which one a token stands for,
 * and by which reading its collection and the rules in force hold a resource. Of readings it says nothing until the
 * library is read (`libraryRead`): what is in memory before may be an older one, or a part.
 */
export class PartyCharacters {
  private readonly ids = new Map<string, string | null>();
  private readonly fields: FieldNames;
  private isRead = false;

  /** `known` is told whenever a statblock said what `oneField` could not before. */
  constructor(private readonly deps: PartyCharactersDeps, known: () => void) {
    this.fields = new FieldNames(deps.oneField, known);
  }

  libraryRead(): void {
    this.isRead = true;
    this.forget();
  }

  /** The library or a statblock may say otherwise from now on. */
  forget(): void {
    this.ids.clear();
    this.fields.clear();
  }

  /** The player character a token was placed from (`characterOf`: one of its forms names it), by its library token id, remembered until the library changes; null for a token of no player character. */
  idOf(token: PlacedTokenSource): string | null {
    const key = `${token.assetId ?? ''}\u0000${token.imagePath}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      const tokens = this.deps.tokens();
      const record = libraryTokenOf(token, tokens);
      id = record ? characterOf(record, tokens)?.id ?? null : null;
      this.ids.set(key, id);
    }
    return id;
  }

  private libraryToken(characterId: string): TokenAsset | undefined {
    return this.isRead ? this.deps.tokens().find((token) => token.id === characterId) : undefined;
  }

  /** Whether the names of a field that has two are one field to a statblock; undefined until it is read. */
  readonly oneField = (statblockPath: string | undefined): boolean | undefined => this.fields.areOne(statblockPath);

  /** How a character's own collection reads a resource; undefined while the library does not know the character. */
  readonly homeReading = (characterId: string, resourceKey: string): Reading | undefined => {
    const token = this.libraryToken(characterId);
    return token && readingsOf(this.deps.characterRules(token.collection), resourceKey).home;
  };

  /** The key of what a character shows of a resource by the rules that apply to its collection, among the `values` a campaign keeps; null while nobody can tell by which reading that is. */
  shownKey(campaignId: string, characterId: string, resourceKey: string, values: PartyValues): PartyKey | null {
    const token = this.libraryToken(characterId);
    const rules = this.deps.characterRules(token?.collection ?? null);
    if (!this.isRead || (!token && !(rules.plays === 'campaign' && readingIn(rules.campaign, resourceKey)))) return null;
    const { shown } = readingsOf(rules, resourceKey);
    const keyOf = (reading: Reading): PartyKey => partyKey({ campaignId, characterId, resourceKey, reading });
    const own = keyOf(shown);
    const other = values[own] ? undefined : otherNames(shown).map(keyOf).find((key) => values[key]);
    if (!other) return own;
    const one = this.oneField(token?.statblockPath);
    return one === undefined ? null : one ? other : own;
  }
}
