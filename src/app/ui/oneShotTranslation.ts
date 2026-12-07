import { getLocale, getRequestedLocale, t, type MessageKey } from '../i18n';
import { confirmAction } from './confirmDialog';
import { showNotice } from './notice';

export interface OneShotCounts {
  found: number;
  translated: number;
  failed?: number;
}

export interface OneShotAction {
  question: MessageKey;
  summary: MessageKey;
  translate: () => OneShotCounts | Promise<OneShotCounts>;
}

export function oneShotAvailability(): 'hidden' | 'unsupported' | 'available' {
  if (getRequestedLocale().split('-')[0]?.toLowerCase() === 'en') return 'hidden';
  return getLocale() === 'en' ? 'unsupported' : 'available';
}

export async function runOneShotTranslation({ question, summary, translate }: OneShotAction): Promise<void> {
  if (oneShotAvailability() !== 'available') return;
  if (!await confirmAction({ title: t(question), message: [], confirmLabel: t('oneShot.confirm'), icon: 'languages' })) return;
  try {
    const result = await translate();
    const locale = getLocale();
    const language = new Intl.DisplayNames(locale, { type: 'language' }).of(locale) ?? locale;
    showOneShotNotice(t(summary, { ...result, language }));
    if (result.failed) showOneShotNotice(t('oneShot.failed', { count: result.failed }));
  } catch (error) {
    console.error('[Atlas] One-shot translation failed:', error);
    showOneShotNotice(t('oneShot.failed', { count: 1 }));
  }
}

function showOneShotNotice(message: string): void {
  showNotice(message).containerEl?.classList.add('atlas-one-shot-notice');
}
