import { GM_AUTHOR, type LogEntry, type LogSpeaker, type RestChange, type SharedRoll } from '../../protocol/index.ts';
import { textForPlayers } from '../../../services/noteText/noteText';
import { cutLine } from '../shownText.ts';

/** What a name that is nothing but a comment is called. */
const UNNAMED = 'Unnamed';

const words = (text: string): string => textForPlayers(text, 'the table\'s log').trim();
/** A line without the GM's comments; null where nothing of it shows. */
const line = (text: string): string | null => cutLine(text, text.length);
const lines = (list: readonly string[]): string[] => list.flatMap((text) => line(text) ?? []);

/** An optional line of an entry, absent where nothing of it shows. */
function optional<K extends string>(key: K, text: string | undefined): Partial<Record<K, string>> {
  const shown = text === undefined ? null : line(text);
  return shown === null ? {} : ({ [key]: shown } as Record<K, string>);
}

const spokenBy = (speaker: LogSpeaker | undefined): { readonly speaker?: LogSpeaker } => (speaker === undefined ? {} : { speaker: { ...speaker, name: line(speaker.name) ?? UNNAMED } });

const rollShown = (roll: SharedRoll): SharedRoll => (roll.source === undefined ? roll : { ...roll, source: { type: roll.source.type, ...optional('abilityName', roll.source.abilityName) } });

const changesShown = (changes: readonly RestChange[]): RestChange[] => changes.flatMap((change) => {
  const label = line(change.label);
  return label === null ? [] : [{ ...change, label, ...(change.character !== undefined && { character: line(change.character) ?? UNNAMED }) }];
});

/**
 * An entry as it leaves for a player, without the GM's comments in whatever of it was taken from a statblock, an item
 * or a note. What was put into the log since holds none; a log kept by an older Atlas does, and is sent again to
 * whoever joins. What someone typed into the chat is as they typed it.
 */
export function entryForPlayers(entry: LogEntry): LogEntry {
  switch (entry.kind) {
    case 'chat': {
      const { reply } = entry;
      // An answer to something of the GM's quotes what an item or a rest is called
      return { ...entry, ...spokenBy(entry.speaker), ...(reply?.who === GM_AUTHOR && { reply: { ...reply, preview: line(reply.preview) ?? '' } }) };
    }
    case 'roll': {
      const { flavor, request, ...rest } = entry;
      return { ...rest, roll: rollShown(entry.roll), ...optional('flavor', flavor), ...spokenBy(entry.speaker), ...(request !== undefined && { request: { ...request, label: line(request.label) ?? entry.roll.formula } }) };
    }
    case 'loot': {
      const { name, rarity, type, price, description, properties } = entry.item;
      return {
        ...entry,
        item: {
          name: line(name) ?? UNNAMED,
          properties: properties.flatMap((property) => {
            const [label, value] = [line(property.label), line(property.value)];
            return label === null || value === null ? [] : [{ label, value }];
          }),
          ...optional('rarity', rarity), ...optional('type', type), ...optional('price', price), ...optional('description', description),
        },
      };
    }
    case 'rest': {
      const { picks, changes, skipped } = entry;
      return {
        ...entry, character: line(entry.character) ?? UNNAMED, button: line(entry.button) ?? UNNAMED,
        ...(picks !== undefined && { picks: lines(picks) }), ...(changes !== undefined && { changes: changesShown(changes) }), ...(skipped !== undefined && { skipped: lines(skipped) }),
      };
    }
    case 'found':
      return { ...entry, title: line(entry.title) ?? '…', body: words(entry.body) };
    case 'post': {
      const { meta: _meta, ...rest } = entry;
      return { ...rest, title: line(entry.title) ?? UNNAMED, ...optional('meta', entry.meta), body: words(entry.body) };
    }
    case 'secret':
      return { ...entry, ...spokenBy(entry.speaker) };
    case 'image': case 'joined': case 'left':
      return entry;
  }
}
