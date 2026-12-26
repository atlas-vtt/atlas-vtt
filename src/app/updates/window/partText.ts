import { getLocale, t } from '../../i18n';
import type { MessageKey } from '../../i18n/types';
import type { PartStatus } from '../parts/partStatus';
import type { UpdatePart } from '../parts/updateParts';

const GROUP_HEADINGS: Record<PartStatus, MessageKey> = {
  updated: 'changelog.group.updated',
  waiting: 'changelog.group.waiting',
  needsAtlas: 'changelog.group.needsAtlas',
  current: 'changelog.group.current',
};

export const groupHeading = (status: PartStatus): string => t(GROUP_HEADINGS[status]);

/** The versions an entry names: where it came from and went to, what waits, or what is installed. */
export function versionLine(part: UpdatePart): string {
  if (part.status === 'needsAtlas') return t('changelog.needsAtlasShort');
  if (part.status === 'waiting' && part.published) return `${part.installed} → ${part.published}`;
  if (part.status === 'updated' && part.acknowledged) return `${part.acknowledged} → ${part.installed}`;
  return part.installed;
}

/** Who made an add-on: Atlas's makers or the community; null for Atlas itself. */
export function makerText({ maker }: Pick<UpdatePart, 'maker'>): string | null {
  if (!maker) return null;
  if (maker.official) return t('changelog.official');
  return maker.author ? t('changelog.communityBy', { author: maker.author }) : t('changelog.community');
}

/** When the last look was, in words. */
export function checkedText(checking: boolean, checkedAt: number | null, now: number): string {
  if (checking) return t('changelog.checking');
  if (checkedAt === null) return t('changelog.notChecked');
  const minutes = Math.floor((now - checkedAt) / 60_000);
  if (minutes < 1) return t('changelog.checkedNow');
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'always' });
  const time = minutes < 60 ? format.format(-minutes, 'minute') : format.format(-Math.floor(minutes / 60), 'hour');
  return t('changelog.checkedAgo', { time });
}

export function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(getLocale(), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
