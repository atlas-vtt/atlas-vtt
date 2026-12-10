import type { Translation } from './types';

/**
 * Joins locale tables into one without spreading 130+ `Partial<Record<MessageKey, Message>>`
 * literals in TypeScript, which otherwise generates millions of transient checker symbols.
 */
export function mergeTranslations(...parts: readonly Translation[]): Translation {
  const merged: Translation = {};
  for (const part of parts) Object.assign(merged, part);
  return merged;
}
