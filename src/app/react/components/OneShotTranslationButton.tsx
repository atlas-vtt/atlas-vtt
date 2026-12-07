import React, { useState } from 'react';
import { Languages } from 'lucide-react';
import { getLocale, getRequestedLocale, t, type MessageKey } from '../../i18n';
import { Button } from '../../packages/components/primitives/button';
import { confirmAction } from '../../ui/confirmDialog';
import { showNotice } from '../../ui/notice';

interface OneShotTranslationButtonProps {
  label: MessageKey;
  question: MessageKey;
  summary: MessageKey;
  translate: () => { found: number; translated: number };
}

/** Confirms an explicit translation of stored defaults and reports its result. */
export function OneShotTranslationButton({ label, question, summary, translate }: OneShotTranslationButtonProps): React.ReactElement | null {
  const [confirming, setConfirming] = useState(false);
  if (getRequestedLocale().split('-')[0]?.toLowerCase() === 'en') return null;
  const locale = getLocale();
  const unavailable = locale === 'en';

  const run = async (): Promise<void> => {
    setConfirming(true);
    try {
      if (!await confirmAction({ title: t(question), message: [], confirmLabel: t('oneShot.confirm'), icon: 'languages' })) return;
      const result = translate();
      const language = new Intl.DisplayNames(locale, { type: 'language' }).of(locale) ?? locale;
      const notice = showNotice(t(summary, { ...result, language }));
      notice.containerEl?.classList.add('atlas-one-shot-notice');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div>
      <Button
        variant="outline"
        disabled={unavailable || confirming}
        title={unavailable ? t('oneShot.unsupported') : undefined}
        onClick={() => void run()}
      >
        <Languages />
        {t(label)}
      </Button>
    </div>
  );
}
