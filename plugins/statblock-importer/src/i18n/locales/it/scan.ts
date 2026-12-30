import type { Translation } from '../../types';

export const scan = {
  'scan.unnamed': 'Statblock senza nome',
  'scan.opening': 'Apertura di {file}…',
  'scan.page': 'Pagina {page} di {total}',
  'scan.fit.lackMore': { one: '{count} in più', other: '{count} in più' },
  'scan.undo.hint': 'I file rimossi vanno nel cestino. Ciò che hai modificato nel frattempo resta, così come il modello.',
} satisfies Translation;
