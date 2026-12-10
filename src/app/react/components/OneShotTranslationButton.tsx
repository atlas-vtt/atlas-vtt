import React, { useState } from 'react';
import { Languages } from 'lucide-react';
import { t, type MessageKey } from '../../i18n';
import { Button } from '../../packages/components/primitives/button';
import { oneShotAvailability, runOneShotTranslation, type OneShotAction } from '../../ui/oneShotTranslation';

interface OneShotTranslationButtonProps extends OneShotAction {
  label: MessageKey;
}

/** Confirms an explicit translation of stored defaults and reports its result. */
export function OneShotTranslationButton({ label, ...action }: OneShotTranslationButtonProps): React.ReactElement | null {
  const [confirming, setConfirming] = useState(false);
  const availability = oneShotAvailability();
  if (availability === 'hidden') return null;
  const unavailable = availability === 'unsupported';

  const run = async (): Promise<void> => {
    setConfirming(true);
    try {
      await runOneShotTranslation(action);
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
