// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';
import { OneShotTranslationButton } from '../../src/app/react/components/OneShotTranslationButton';

afterEach(() => {
  cleanup();
  setLocale('en', TRANSLATIONS);
});

describe('one-shot translation button', () => {
  it.each([
    { locale: 'en-GB', enabled: false, visible: false },
    { locale: 'ja', enabled: false, visible: true },
    { locale: 'it-IT', enabled: true, visible: true },
  ])('reflects translation availability for $locale', ({ locale, enabled, visible }) => {
    setLocale(locale, TRANSLATIONS);
    render(
      <OneShotTranslationButton
        label="oneShot.conditions.label"
        question="oneShot.conditions.question"
        summary="oneShot.conditions.summary"
        translate={vi.fn(() => ({ found: 0, translated: 0 }))}
      />,
    );
    const button = screen.queryByRole<HTMLButtonElement>('button');
    if (!visible) expect(button).toBeNull();
    else expect(button?.disabled).toBe(!enabled);
  });
});
