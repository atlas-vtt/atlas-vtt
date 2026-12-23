import { decodeStatblockLinks } from '../statblockLinks';
import { placesNamedIn, withoutLinesOf } from './lastLook';
import { withoutComments } from './noteText';
import { LinkWriter, type TextLeads, type TextPlace } from './playerLinks';
import { withoutAddresses, withoutDefinitions, withoutTags } from './playerTags';

/** A note's text as a player reads it, and what the marks it now carries stand for. */
export interface PlayerText<Place> {
  readonly text: string;
  /** Where its links and embedded notes lead, by the target each is now written with. */
  readonly links: ReadonlyMap<string, Place>;
  /** The images it embeds, by the name each is now written with: the target the note wrote. */
  readonly images: ReadonlyMap<string, string>;
}

/** Leads of a text whose links open nothing and whose images are not shown. */
const NOWHERE: TextLeads<TextPlace> = { note: () => null, image: () => false };

/**
 * A note's text (`noteTextForPlayers`) as a player is sent it, naming no file, folder or address of
 * the vault. It is read in one order, whatever stands in code, since a backtick tells nobody for sure
 * where code ends: the addresses set apart from their links go, then every tag of HTML, for which the
 * words between them stand, then each link and embed is written anew. A link that opens a note for
 * them keeps its words and gets a number for its target; any other is its words alone, whether its
 * note exists or not, and an embed of what they may not see is left out. An image gets a number for a
 * name. Last, a line that still names a place the note's links name is left out (`withoutLinesOf`).
 */
export function playerText<Place extends TextPlace>(written: string, leads: TextLeads<Place>, mostImages: number): PlayerText<Place> {
  const whole = decodeStatblockLinks(written);
  const { text, labels } = withoutDefinitions(whole);
  const writer = new LinkWriter(withoutTags(text), labels, leads, mostImages);
  const read = withoutAddresses(writer.write());
  return { text: withoutLinesOf(read, placesNamedIn(whole)).trim(), links: writer.links, images: writer.images };
}

/** A text as everyone reads it: without the GM's comments, each link its words, no embed. */
export const plainText = (text: string, name: string): string => playerText(withoutComments(text, name), NOWHERE, 0).text;
