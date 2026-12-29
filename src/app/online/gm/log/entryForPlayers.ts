import { bookText, MAX_FLAVOR, type LogSpeaker, type SharedRoll } from '../../protocol/index.ts';
import { textForPlayers } from '../../../services/noteText/noteText';
import { cutLine } from '../shownText.ts';
import { loggedUnnamed, rollForAll, withheldFromSome, type GmLogEntry } from './logEntries.ts';
import { FORMULA_LIMITS, parseFormula } from '../../../tools/parseFormula';
import { unnamedRoll, withoutLabels } from '../../../tools/unnamedRoll';

/** What a name that is nothing but a comment is called. */
const UNNAMED = 'Unnamed';

const words = (text: string): string => {
  const shown = textForPlayers(text, 'the table\'s log');
  return shown === text ? text : bookText(shown, text.length) ?? '';
};
/** A line without the GM's comments; null where nothing of it shows. */
const line = (text: string): string | null => cutLine(text, text.length);

/** An optional line of an entry, absent where nothing of it shows. */
function optional<K extends string>(key: K, text: string | undefined): Partial<Record<K, string>> {
  const shown = text === undefined ? null : line(text);
  return shown === null ? {} : ({ [key]: shown } as Record<K, string>);
}

const spokenBy = (speaker: LogSpeaker | undefined): { readonly speaker?: LogSpeaker } => (speaker === undefined ? {} : { speaker: { ...speaker, name: line(speaker.name) ?? UNNAMED } });

const rollShown = (roll: SharedRoll): SharedRoll => (roll.source === undefined ? roll : { ...roll, source: { type: roll.source.type, ...optional('abilityName', roll.source.abilityName) } });

/** An optional list of lines of an entry, absent where nothing of it shows: a page reads no empty one. */
function optionalList<K extends string>(key: K, list: readonly string[] | undefined): Partial<Record<K, string[]>> {
  const shown = (list ?? []).flatMap((text) => line(text) ?? []);
  return shown.length === 0 ? {} : ({ [key]: shown } as Record<K, string[]>);
}

/** The changes of a rest whose label shows, each still beside the players it is told to. */
function changesShown({ changes, changePlayers }: Extract<GmLogEntry, { kind: 'rest' }>): Pick<Extract<GmLogEntry, { kind: 'rest' }>, 'changes' | 'changePlayers'> {
  const shown = (changes ?? []).flatMap((change, index) => {
    const label = line(change.label);
    return label === null ? [] : [{ change: { ...change, label, ...(change.character !== undefined && { character: line(change.character) ?? UNNAMED }) }, players: changePlayers?.[index] ?? [] }];
  });
  return { ...(changes !== undefined && { changes: shown.map(({ change }) => change) }), ...(changePlayers !== undefined && { changePlayers: shown.map(({ players }) => players) }) };
}

function cleaned(entry: GmLogEntry): GmLogEntry {
  switch (entry.kind) {
    case 'chat':
      return { ...entry, ...spokenBy(entry.speaker) };
    case 'roll': {
      const { flavor, request, ...rest } = entry;
      const label = request === undefined ? '' : line(request.label) ?? cutLine(rollForAll(entry).formula, MAX_FLAVOR) ?? UNNAMED;
      return { ...rest, roll: rollShown(loggedUnnamed(entry) ? unnamedRoll(entry.roll) : entry.roll), ...optional('flavor', flavor), ...spokenBy(entry.speaker), ...(request !== undefined && { request: { ...request, label } }) };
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
      const { picks, changes: _changes, skipped, changePlayers: _players, ...rest } = entry;
      return { ...rest, character: line(entry.character) ?? UNNAMED, button: line(entry.button) ?? UNNAMED, ...optionalList('picks', picks), ...changesShown(entry), ...optionalList('skipped', skipped) };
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

const isDiceFormula = (text: string): boolean => {
  const parsed = parseFormula(text, FORMULA_LIMITS.completed);
  return parsed.ok && parsed.terms.some((term) => term.kind === 'dice');
};

/**
 * Whether a quote is a roll's (`quotedText`), as the dice's own grammar tells it: a formula with dice before its total,
 * or, where the quote was cut, a formula up to the first label, which stands right behind a term.
 */
function quotesRoll(preview: string): boolean {
  if (!preview.endsWith('…')) return isDiceFormula(preview.replace(/ = -?\d+$/, ''));
  const before = /^[^[]*\S(?=\[)/.exec(preview)?.[0] ?? '';
  const open = before.split('(').length - before.split(')').length;
  return isDiceFormula(before + ')'.repeat(Math.max(0, open)));
}

/** What an answer quotes of `answered`, or of an entry that has left the log: of a roll some player is not told the names of, or may not have been, none of them. */
function quoteShown(preview: string, answered: GmLogEntry | undefined): string {
  if (answered?.kind === 'chat') return preview;
  const named = answered === undefined ? quotesRoll(preview) : answered.kind === 'roll' && withheldFromSome(answered);
  return line(named ? withoutLabels(preview) : preview) ?? '';
}

/** Each entry cleaned once: a changed entry is another object. */
const kept = new WeakMap<GmLogEntry, GmLogEntry>();

/**
 * An entry of the log without the GM's comments in whatever of it was taken from a statblock, an item or a note. What
 * was put into the log since holds none; a log kept by an older Atlas does, and is sent again to whoever joins. What
 * someone typed into the chat is as they typed it, and so is a quote of it: `entryOf` tells what an answer quotes, and
 * where that has left the log and nobody knows, its quote is cleaned.
 */
export function entryForPlayers(entry: GmLogEntry, entryOf: (id: string) => GmLogEntry | undefined): GmLogEntry {
  let shown = kept.get(entry);
  if (shown === undefined) kept.set(entry, (shown = cleaned(entry)));
  if (shown.kind !== 'chat' || shown.reply === undefined) return shown;
  return { ...shown, reply: { ...shown.reply, preview: quoteShown(shown.reply.preview, entryOf(shown.reply.id)) } };
}
