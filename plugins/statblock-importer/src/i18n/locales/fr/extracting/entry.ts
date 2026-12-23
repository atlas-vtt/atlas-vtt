import type { Translation } from '../../../types';

export const entry = {
  'entry.command': 'Importer des fiches depuis un PDF…',
  'entry.startCommand': 'Afficher les livres de fiches dans Atlas VTT',
  'entry.ribbon': 'Afficher les livres de fiches dans Atlas VTT',
  'entry.fileMenu': 'Importer des fiches…',
  'entry.pill': 'Fiches : {file} {percent} %',
  'entry.pillReview': 'Fiches : {file} · vérification',
  'entry.pillMore': { one: '{pill} · {count} de plus', other: '{pill} · {count} de plus' },
  'entry.pillHint': 'Poursuivre cet import',
} satisfies Translation;
