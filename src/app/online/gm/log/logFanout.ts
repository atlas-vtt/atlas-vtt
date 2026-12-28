import type { FoundEntry, GmMessage, LogEntry } from '../../protocol/index.ts';
import { entryForPlayers } from './entryForPlayers.ts';
import { entriesWithin, isOpen, sharedEntry, viewOf, type FoundLogEntry, type GmLogEntry } from './logEntries.ts';

/*
 * The one place that tells players of the log (lint: `atlas/log-to-players`). It takes entries as the GM keeps them, and
 * each leaves through `entryForPlayers`.
 */

type Send = (body: GmMessage, to?: string) => void;
type Log = readonly GmLogEntry[];

/** The entries of `list` by their id. */
function entriesOf(list: Log): (id: string) => GmLogEntry | undefined {
  let byId: Map<string, GmLogEntry> | null = null;
  return (id) => (byId ??= new Map(list.map((entry) => [entry.id, entry]))).get(id);
}

/** An entry of `list` added or changed, to each player as they may see it: once to all where everyone sees it alike. */
export function publishEntry(send: Send, players: Iterable<string>, list: Log, entry: GmLogEntry): void {
  const shown = entryForPlayers(entry, entriesOf(list));
  if (isOpen(shown)) return send({ t: 'log-entry', entry: sharedEntry(shown) });
  for (const player of players) sendView(send, player, shown);
}

/** One entry of `list` to one player, as they may see it; false where they may not. */
export function sendEntry(send: Send, to: string, list: Log, entry: GmLogEntry): boolean {
  return sendView(send, to, entryForPlayers(entry, entriesOf(list)));
}

function sendView(send: Send, to: string, shown: GmLogEntry): boolean {
  const view = viewOf(shown, to);
  if (view !== null) send({ t: 'log-entry', entry: view }, to);
  return view !== null;
}

/** A found note the log shows no line of, to a player who opened its pin. */
export function sendQuiet(send: Send, to: string, entry: FoundLogEntry): void {
  const shared = sharedEntry(entryForPlayers(entry, () => undefined));
  if (shared.kind === 'found') send({ t: 'log-entry', entry: { ...shared, quiet: true } }, to);
}

/** Found notes as any player who opens their pins reads them: what a saved book holds of its world map's signs. */
export function foundForPlayers(entries: readonly FoundLogEntry[]): FoundEntry[] {
  return entries.flatMap((entry) => {
    const shared = sharedEntry(entryForPlayers(entry, () => undefined));
    return shared.kind === 'found' ? [shared] : [];
  });
}

/** An entry removed, for the players who held it. */
export function retractEntry(send: Send, players: Iterable<string>, entry: GmLogEntry): void {
  if (isOpen(entry)) return send({ t: 'log-remove', id: entry.id });
  for (const player of players) if (viewOf(entry, player) !== null) send({ t: 'log-remove', id: entry.id }, player);
}

/** The newest entries one player may see that fit `bytes`, or of a log everyone sees alike (`null`). */
function snapshotFor(shown: Log, player: string | null, bytes: number): LogEntry[] {
  const seen = shown.flatMap((entry) => (player === null ? (entry.hidden === true ? null : sharedEntry(entry)) : viewOf(entry, player)) ?? []);
  return entriesWithin(seen, bytes);
}

/** The log to one player or to all: alike where every entry is open, else each as they may see it. */
export function sendLog(send: Send, players: Iterable<string>, list: Log, bytes: number, to?: string): void {
  const entryOf = entriesOf(list);
  const shown = list.map((entry) => entryForPlayers(entry, entryOf));
  if (to !== undefined) return send({ t: 'log', entries: snapshotFor(shown, to, bytes) }, to);
  if (shown.every(isOpen)) return send({ t: 'log', entries: snapshotFor(shown, null, bytes) });
  for (const player of players) send({ t: 'log', entries: snapshotFor(shown, player, bytes) }, player);
}

/** An emptied log, to everyone. */
export const sendEmptied = (send: Send): void => send({ t: 'log', entries: [] });
