import { formatList, t } from '../i18n';
import { showNotice } from '../ui/notice';
import atlasIconUrl from '../assets/brand/atlas-icon.webp';
import { createAtlasButton } from '../ui/atlasButton';
import { BUILT_VERSION, isPartUpdate } from './partUpdate';

/** A part as a notice names it. */
export interface NoticePart {
  readonly name: string;
  readonly version: string;
  /** A data URL; Atlas's icon where null. */
  readonly icon: string | null;
}

interface NoticeButton {
  readonly text: string;
  readonly run: () => void;
  readonly filled?: boolean;
}

/** One card: icon, title, text, buttons and a close button; every press tells `acted` first, once. */
function showCard(icon: string | null, title: string | null, text: string, buttons: readonly NoticeButton[], acted: () => void): void {
  const message = createFragment();
  const card = message.createDiv({ cls: 'atlas-vtt-plugin atlas-update-notice' });
  const picture = card.createEl('img', { cls: 'atlas-update-notice__icon', attr: { alt: '' } });
  // Not in a `??`: the bundler would paste the imported data URL again there.
  if (icon === null) picture.src = atlasIconUrl;
  else picture.src = icon;
  const body = card.createDiv({ cls: 'atlas-update-notice__body' });
  if (title) body.createDiv({ cls: 'atlas-update-notice__title', text: title });
  body.createDiv({ cls: 'atlas-update-notice__text', text });
  const actions = body.createDiv({ cls: 'atlas-update-notice__actions' });
  const close = createAtlasButton(card, { variant: 'ghost', size: 'icon', icon: 'x', cls: ['atlas-close-btn', 'atlas-update-notice__close'], attr: { 'aria-label': t('common.close') } });
  const notice = showNotice(message, 0);
  let done = false;
  const press = (run: () => void) => () => {
    if (!done) acted();
    done = true;
    notice.hide();
    run();
  };
  close.addEventListener('click', press(() => undefined));
  for (const button of buttons) {
    const element = createAtlasButton(actions, { text: button.text, size: 'sm', ...(button.filled ? {} : { variant: 'outline' as const }) });
    element.addEventListener('click', press(button.run));
  }
}

const named = (parts: readonly NoticePart[]): string => formatList(parts.map((part) => part.name));

/** Says that newer releases are out, with Install with Obsidian and What's new; it stays until it is pressed. */
export function announceUpdates(parts: readonly NoticePart[], actions: { install: () => void; whatsNew: () => void }, acted: () => void): void {
  const [only] = parts;
  if (!only) return;
  const several = parts.length > 1;
  showCard(several ? null : only.icon, several ? t('changelog.notice.titleSeveral') : t('changelog.notice.title'),
    several ? t('changelog.notice.several', { names: named(parts) }) : t('changelog.notice.one', { name: only.name, version: only.version }),
    [{ text: t('changelog.install'), run: actions.install, filled: true }, { text: t('changelog.whatsNew'), run: actions.whatsNew }], acted);
}

/** Says that parts went up by a patch only, in place of the window, with What's new. */
export function announcePatch(parts: readonly NoticePart[], whatsNew: () => void, acted: () => void): void {
  const [only] = parts;
  if (!only) return;
  const text = parts.length > 1
    ? t('changelog.patch.several', { names: formatList(parts.map((part) => `${part.name} ${part.version}`)) })
    : t('changelog.patch.one', { name: only.name, version: only.version });
  showCard(parts.length > 1 ? null : only.icon, null, text, [{ text: t('changelog.whatsNew'), run: whatsNew }], acted);
}

/** Says that this device runs another Atlas than its manifest names; it stays until it is clicked. */
export function warnOfPartUpdate(installed: string, built: string = BUILT_VERSION): void {
  if (isPartUpdate(installed, built)) showNotice(t('settings.updates.partUpdate', { running: built, installed }), 0);
}
