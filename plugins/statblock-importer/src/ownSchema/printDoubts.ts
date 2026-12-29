import { SIGN_UNCLEAR } from '../bookSchema/printedNumber';
import type { TokenValues } from '../bookSchema/schemaTypes';
import type { WrittenDoubt } from '../bookSchema/writeStatblock';
import { detailDoubt, type DetailKind, type Doubt } from '../scanJob/doubtKind';
import { TOKEN_FIELDS } from './tokenFields';

/** The reading's reasons, which are for the log, as the few Doubts a user is told. */

const KINDS: readonly (readonly [RegExp, DetailKind])[] = [
  [/number may be misread/, 'print-number'],
  [/letter/, 'print-letters'],
  [/bracket|breaks off|under it/, 'print-cut'],
  [/^holds |without a label|other values than labels|longer|columns are not clear/, 'print-mixed'],
  [/siblings/, 'print-unlike'],
  [/name|sentence/, 'print-name'],
  [/no value/, 'print-empty'],
  [/drawn/, 'print-drawn'],
];

const kindOf = (reason: string): DetailKind => KINDS.find(([says]) => says.test(reason))?.[1] ?? 'print-check';

export const printDoubts = (doubts: readonly WrittenDoubt[]): Doubt[] => doubts.map(({ path, reason }) => detailDoubt(kindOf(reason), path));

const OPEN: Readonly<Record<string, DetailKind>> = { 'printed more than once': 'token-twice', 'no single number': 'token-none', [SIGN_UNCLEAR]: 'token-sign' };

/** Why a number the statblock prints is left open for the user to set. */
export function openTokens(tokens: TokenValues): Doubt[] {
  return TOKEN_FIELDS.flatMap(({ role, key }) => {
    const token = tokens[role];
    return token && token.value === null ? [detailDoubt(OPEN[token.doubt ?? ''] ?? 'token-unsure', key)] : [];
  });
}
