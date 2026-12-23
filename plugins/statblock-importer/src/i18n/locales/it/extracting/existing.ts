import type { Translation } from '../../../types';

export const existing = {
  'existing.title': 'Già importato',
  'existing.statblocks': {
    one: '{count} degli statblock che stai importando esiste già in {where}:',
    other: '{count} degli statblock che stai importando esistono già in {where}:',
  },
  'existing.rootFolder': 'questo vault',
  'existing.hint': 'Sostituisci li aggiorna sul posto: le righe e le proprietà che hai aggiunto restano, e i token mantengono la loro posizione sulle mappe e negli incontri.',
  'existing.replace': 'Sostituisci',
  'existing.keepBoth': 'Mantieni entrambi',
  'existing.skip': 'Salta',
} satisfies Translation;
