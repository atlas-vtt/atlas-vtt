import { CHECK_CONFIDENCE, READY_CONFIDENCE } from '../../rules/thresholds';
import type { Bucket, ConfidenceFactor, FieldCandidate } from './fillTypes';
import { BELOW_READY } from '../../rules/weights';

/**
 * Confidence, transparently (§6.7): a field's confidence is the product of its factors, each a
 * plain sentence; a value only one reading gave is capped below Ready. A record's confidence is its
 * lowest field's, times the share of its variant's usual labels it holds, times `BELOW_READY` when
 * text of it went nowhere.
 */


export function fieldConfidence(factors: readonly ConfidenceFactor[], agreed: boolean): number {
  const product = factors.reduce((value, factor) => value * factor.effect, 1);
  return Math.round(Math.min(product, agreed ? 1 : BELOW_READY) * 1000) / 1000;
}

export function recordConfidence(fields: readonly FieldCandidate[], usualShare: number, unmappedText: boolean): number {
  const lowest = fields.reduce((value, field) => (field.status === 'missing' ? value : Math.min(value, field.confidence)), 1);
  const value = lowest * Math.min(1, usualShare) * (unmappedText ? BELOW_READY : 1);
  return Math.round(value * 1000) / 1000;
}

export function bucketOf(confidence: number, fields: readonly FieldCandidate[]): Bucket {
  if (fields.some((field) => field.status === 'misfit')) return 'needs-you';
  if (confidence >= READY_CONFIDENCE && fields.every((field) => field.status === 'ok' || field.status === 'missing')) return 'ready';
  return confidence >= CHECK_CONFIDENCE ? 'check' : 'needs-you';
}
