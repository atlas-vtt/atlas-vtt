import { roleOfKey } from '../../ownSchema/tokenFields';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import type { FieldRegions } from '../fieldRegions';
import type { DraftStatblock } from './bookDraft';
import { editedOver } from './editedOver';
import { changedKeys, sameValue, withoutKeys } from './fieldChanges';

/**
 * What the user said of the book's words since a statblock was read, laid over the reading it keeps: only the values
 * those words change, though the book would read more of it otherwise by now. Pure.
 */

const only = <T>(all: Readonly<Record<string, T>> | undefined, is: (key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(all ?? {}).filter(([key]) => is(key)));

/** `was` with what differs between `now` and what was read before that was said (`now.before`); `null` where it holds those values otherwise than read then, so that they have no place in it, and where that is not known. */
export function withSaid(was: DraftStatblock, now: ReadStatblock): DraftStatblock | null {
  const { before } = now;
  if (!before) return null;
  const keys = changedKeys({ read: before, fields: now.fields });
  if (keys.length === 0) return was;
  // A number of the token's stands in a field of its own, whatever it was.
  if (!keys.every((key) => roleOfKey(key) !== null || sameValue(before[key], was.read[key]))) return null;
  const said = (path: string): boolean => keys.includes(path.split('.')[0] ?? '');
  const isLeft = (path: string): boolean => !said(path);
  const over = <T>(old: Readonly<Record<string, T>> | undefined, next: Readonly<Record<string, T>> | undefined): Record<string, T> => ({ ...only(old, isLeft), ...only(next, said) });
  const read: StatblockFields = { ...withoutKeys(was.read, keys), ...only(now.fields, said) };
  const pages = new Set([...Object.keys(was.regionsBeyond ?? {}), ...Object.keys(now.regionsBeyond ?? {})].map(Number));
  const beyond = Object.fromEntries([...pages].map((page): [number, FieldRegions] => [page, over(was.regionsBeyond?.[page], now.regionsBeyond?.[page])]));
  const doubts = [...was.doubts.filter(({ paths }) => paths.length === 0 || paths.some(isLeft)), ...now.doubts.filter(({ paths }) => paths.some(said))].filter((doubt, at, all) => all.findIndex(({ flag }) => flag === doubt.flag) === at);
  const sources = over(was.tokenSources, now.tokenSources);
  const { regions: _regions, regionsBeyond: _beyond, tokenSources: _sources, accepted = [], ...rest } = was;
  const stillAccepted = accepted.filter((flag) => doubts.some((doubt) => doubt.flag === flag));
  return {
    ...rest,
    read,
    fields: editedOver(was, read),
    doubts,
    ...(was.regions || now.regions ? { regions: over(was.regions, now.regions) } : {}),
    ...(pages.size > 0 ? { regionsBeyond: beyond } : {}),
    ...(Object.keys(sources).length > 0 ? { tokenSources: sources } : {}),
    ...(stillAccepted.length > 0 ? { accepted: stillAccepted } : {}),
  };
}
