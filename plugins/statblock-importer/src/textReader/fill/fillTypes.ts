import type { FieldKey, FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { ValueMisfit } from '../../atlasModel/statblocks/values/valueFit';
import type { SpanId } from '../../pipeline/analysisTypes';

/** What filling gives per field and per record (§5.4, §6.6–6.7). Plain data: it crosses the worker. */

export type FieldOrigin = 'label' | 'slot' | 'entry' | 'user';
export type FieldStatus = 'ok' | 'check' | 'misfit' | 'missing';

export interface ConfidenceFactor {
  /** A plain sentence the field's tooltip shows ("The label "HP" names this field."). */
  readonly sentence: string;
  /** Multiplies the confidence: 1 leaves it, below 1 lowers it. */
  readonly effect: number;
}

export interface FieldCandidate {
  readonly key: FieldKey;
  readonly value: FieldValue | undefined;
  readonly sourceText: string;
  /** Spans the value was read from; empty only for `missing` and `user`. */
  readonly sources: readonly SpanId[];
  readonly origin: FieldOrigin;
  readonly status: FieldStatus;
  readonly confidence: number;
  readonly factors: readonly ConfidenceFactor[];
  readonly misfit?: ValueMisfit;
}

export type AttentionReason = 'low-confidence' | 'misfit' | 'missing-field' | 'unmapped-text' | 'art-doubt' | 'clash';

export type Bucket = 'ready' | 'check' | 'needs-you';

export interface RecordResult {
  readonly record: string;
  readonly key: string;
  readonly variant: string;
  readonly name: string;
  readonly fields: Readonly<Record<FieldKey, FieldCandidate>>;
  /** Text of the record no field took: shown, never dropped. */
  readonly unmapped: readonly SpanId[];
  readonly unmappedText: readonly string[];
  /**
   * Of that text, what opens with a label naming a field of the template ("Speed: 40"): a value the reading may have
   * left out, which the statblock is doubted for. Text the template has no field for is only shown.
   */
  readonly leftOut: readonly string[];
  readonly confidence: number;
  readonly attention: readonly AttentionReason[];
  readonly bucket: Bucket;
}
