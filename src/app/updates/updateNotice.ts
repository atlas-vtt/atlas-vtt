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

/** A notice that stands until it is pressed, or taken away. */
export interface StandingNotice {
  hide(): void;
}

/** One card: icon, title, text, buttons and a close button. A press takes it away and runs once. */
function showCard(icon: string | null, title: string | null, text: string, buttons: readonly NoticeButton[], closed: () => void): StandingNotice {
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
  // Set with the first press or once it is taken away: while it leaves, a focused button could still be pressed.
  let done = false;
  const press = (run: () => void) => () => {
    if (done) return;
    done = true;
    notice.hide();
    run();
  };
  close.addEventListener('click', press(closed));
  for (const button of buttons) {
    const element = createAtlasButton(actions, { text: button.text, size: 'sm', ...(button.filled ? {} : { variant: 'outline' as const }) });
    element.addEventListener('click', press(button.run));
  }
  return {
    hide: () => {
      done = true;
      notice.hide();
    },
  };
}

const named = (parts: readonly NoticePart[]): string => formatList(parts.map((part) => part.name));

/** Says that newer releases are out, with Install with Obsidian and What's new; every press tells `acted` first. */
export function announceUpdates(parts: readonly NoticePart[], actions: { install: () => void; whatsNew: () => void }, acted: () => void): StandingNotice | null {
  const [only] = parts;
  if (!only) return null;
  const several = parts.length > 1;
  const after = (run: () => void) => () => {
    acted();
    run();
  };
  return showCard(several ? null : only.icon, several ? t('changelog.notice.titleSeveral') : t('changelog.notice.title'),
    several ? t('changelog.notice.several', { names: named(parts) }) : t('changelog.notice.one', { name: only.name, version: only.version }),
    [{ text: t('changelog.install'), run: after(actions.install), filled: true }, { text: t('changelog.whatsNew'), run: after(actions.whatsNew) }], acted);
}

/** Says that parts went up by a patch only, in place of the window: What's new opens it, `closed` hears the close button. */
export function announcePatch(parts: readonly NoticePart[], whatsNew: () => void, closed: () => void): StandingNotice | null {
  const [only] = parts;
  if (!only) return null;
  const text = parts.length > 1
    ? t('changelog.patch.several', { names: formatList(parts.map((part) => `${part.name} ${part.version}`)) })
    : t('changelog.patch.one', { name: only.name, version: only.version });
  return showCard(parts.length > 1 ? null : only.icon, null, text, [{ text: t('changelog.whatsNew'), run: whatsNew }], closed);
}

/** Says that this device runs another Atlas than its manifest names; it stays until it is clicked. */
export function warnOfPartUpdate(installed: string, built: string = BUILT_VERSION): void {
  if (isPartUpdate(installed, built)) showNotice(t('settings.updates.partUpdate', { running: built, installed }), 0);
}
