import { abilityLinkTarget, bookText, isRecord, MAX_POST_META, MAX_POST_TEXT, MAX_POST_TITLE, parseLogPost, type AbilityEntry, type AbilityPart, type BookItem, type PostedCard, type PostedThing, type SheetRaw } from '../../protocol/index.ts';
import { withoutComments } from '../../../services/noteText/noteText';
import { statblockLinksAsText } from '../../../services/statblockLinks';
import { MoveRate } from '../moveCheck.ts';
import { clippedLine, openingOf } from './bookTexts.ts';
import type { DrawnStatblock } from './statblockSheet.ts';

/** Posts a player may make: a burst of `POST_BURST`, then one every four seconds. */
export const POST_BURST = 4;
export const POSTS_PER_SECOND = 0.25;

export interface LogPostsPorts {
  now(): number;
  /** What the player was last sent of their character's statblock; null for none. */
  statblock(player: string): DrawnStatblock | null;
  /** The items the player was sent. */
  items(player: string): readonly BookItem[];
  /** The text of the note a link of the player's sheet opens, by its target there; null where it opens none for them. */
  linkedText(player: string, target: string): Promise<string | null>;
  /** The table's log takes a post. */
  posted(player: string, card: PostedCard): void;
}

const EMBED = /!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)/g;

/** A text as everyone reads it in the log: without the GM's comments, each link as its words, since what it names is only its player's to follow. */
const postText = (text: string): string => {
  const shown = statblockLinksAsText(withoutComments(text).replace(EMBED, ''));
  const plain = bookText(shown.slice(0, MAX_POST_TEXT * 4), MAX_POST_TEXT * 4) ?? '';
  const opening = openingOf(plain, MAX_POST_TEXT - 1);
  return opening === plain ? plain : `${opening}…`;
};

const words = (value: SheetRaw | undefined): string => (Array.isArray(value) ? value.map((item: SheetRaw) => words(item)).filter((each) => each !== '').join(', ') : typeof value === 'string' || typeof value === 'number' ? String(value) : '');

/** An ability's parts in one line, as its line on the page reads: a number with its label, anything else as its words. */
function partsLine(parts: readonly AbilityPart[], entry: AbilityEntry): string {
  return parts.map((part) => {
    const text = words(entry.parts[part.key]);
    return text !== '' && part.type === 'number' ? `${part.label} ${text}` : text;
  }).filter((text) => text !== '').join(' · ');
}

function card(title: string, meta: string, body: string): PostedCard | null {
  const name = clippedLine(statblockLinksAsText(title), MAX_POST_TITLE);
  const line = clippedLine(statblockLinksAsText(meta), MAX_POST_META);
  return name === null ? null : { title: name, ...(line !== null && { meta: line }), body: postText(body) };
}

function itemCard(item: BookItem): PostedCard | null {
  const rows = item.properties.map(({ label, value }) => `**${label}** ${value}`);
  const price = item.price === null ? [] : [item.price];
  return card(item.name, [item.type, item.rarity, ...price].filter((each) => each !== null && each !== '').join(' · '), [item.description ?? '', rows.join('\n')].filter((each) => each !== '').join('\n\n'));
}

/**
 * What players post to the table's log: an ability, a spell or an item of theirs, named by where it
 * stands on their page and never by its words. The GM's Atlas takes the words from what it sent that
 * player, so a post says what the sheet or the item says, and nothing the player was not sent.
 */
export class LogPosts {
  private readonly rate = new MoveRate(POST_BURST, POSTS_PER_SECOND);

  constructor(private readonly ports: LogPostsPorts) {}

  /** A player posts something; false for any other message. */
  receive(from: string, body: unknown): boolean {
    if (!isRecord(body) || body.t !== 'log-post') return false;
    const post = parseLogPost(body);
    if (post !== null && this.rate.take(from, this.ports.now())) void this.post(from, post.of);
    return true;
  }

  private async post(player: string, of: PostedThing): Promise<void> {
    const item = of.kind === 'item' ? this.ports.items(player).find((held) => held.id === of.id) : undefined;
    const posted = item !== undefined ? itemCard(item) : of.kind === 'ability' ? await this.abilityCard(player, of.list, of.key) : null;
    if (posted !== null) this.ports.posted(player, posted);
  }

  private async abilityCard(player: string, list: string, key: string): Promise<PostedCard | null> {
    const drawn = this.ports.statblock(player);
    for (const component of drawn?.statblock?.abilities ?? []) {
      const entry = component.tabs.find((tab) => tab.list === list && tab.entries.some((each) => each.key === key))?.entries.find((each) => each.key === key);
      if (entry === undefined) continue;
      const { opening, whole } = entry.text;
      const bytes = whole === undefined ? undefined : drawn?.texts.find((text) => text.ref.hash === whole.hash)?.bytes;
      const own = bytes === undefined ? opening : new TextDecoder().decode(bytes);
      const text = own.trim() !== '' ? own : await this.ports.linkedText(player, abilityLinkTarget(list, key)) ?? '';
      return card(entry.name, partsLine(component.parts, entry), text);
    }
    return null;
  }
}
