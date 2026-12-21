import { diceOf } from './dice';

/** "27 (4d10 + 5)": the average tells what the dice in the brackets were, where they read as dice or as a glued number. */
function repairDice(text: string): string {
  return text.replace(/(\d+) \(([^()]{2,16})\)/g, (all: string, average: string, inner: string) => {
    const mayBeDice = /\d\s*[dD]|[dD]\s*\d/.test(inner) || /^\d{2,}\s*(?:[+\u2212\u2013-]\s*\d+)?$/.test(inner);
    const dice = mayBeDice ? diceOf(inner, Number(average)) : null;
    return dice?.checked ? `${average} (${dice.text})` : all;
  });
}

/** "Hit: l4 (2d8 + 5)": an average that read as no number is worked out from its dice. */
function repairAverages(text: string): string {
  return text.replace(/(Hit|Failure|Success): (\S{1,3}) \((\d+d\d+(?: [+\u2212\u2013-] \d+)?)\)/g, (all: string, lead: string, average: string, printed: string) => {
    if (/^\d+$/.test(average)) return all;
    const dice = diceOf(printed);
    return dice ? `${lead}: ${dice.average} (${printed})` : all;
  });
}

/**
 * Text as printed, with the slips a reading makes put right where the text itself says what they
 * are: numbers and dice, the colon after a keyword ("Hit:", "Failure:") that read as a semicolon, a
 * bare stroke before a unit in the singular ("After T minute" is 1 minute), and the comma between an
 * attack's bonus and its reach or range, whatever a speck made of it.
 */
export function tidy(text: string): string {
  return repairAverages(repairDice(text.replace(/\b(Hit|Failure|Success|Trigger|Response|Attack Roll);(?= )/g, '$1:')))
    .replace(/\bO(?= Hit Points?\b)/g, '0')
    .replace(/(\d)d(\d+) ?([+\u2212\u2013-]) ?(\d)/g, '$1d$2 $3 $4')
    .replace(/\b(reach|range|within) [Ss] (ft|feet)/g, '$1 5 $2')
    .replace(/(?<= )[TlI|](?= (?:minute|hour|day|round|mile|week|year)\b)/g, '1')
    .replace(/(Attack Roll: [+\u2212\u2013-]\d+)\s?[;,.]?\s?[-\u2013]?\s?(?=(?:reach|range)\b)/g, '$1, ')
    .replace(/\bft\s\./g, 'ft.')
    .replace(/\bft(?=[;,)])/g, 'ft.')
    .replace(/[\u2019'`\u2018]{2,}/g, '\u2019')
    .replace(/(\w)['\u2019](?=\d|(?!s\b|t\b|d\b|ll\b|re\b|ve\b|m\b)[a-z]{2,})/g, '$1 ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+/g, ' ')
    .trim();
}
