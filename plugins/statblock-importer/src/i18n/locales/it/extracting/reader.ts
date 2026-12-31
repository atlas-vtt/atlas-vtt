import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Prepara questo libro scansionato',
  'reader.findStart.lede': 'Le sue pagine sono immagini, quindi Atlas deve prima leggerle. Possono volerci diversi minuti e nel frattempo puoi continuare a leggere. Poi tracci un riquadro intorno a ogni statblock che vuoi.',
  'reader.findStart.start': 'Prepara libro',
  'reader.findStart.system': 'Sistema di gioco',
  'reader.findStart.choose': 'Scegli un sistema di gioco',
  'reader.findStart.systems': 'Sistemi di gioco',
  'reader.findStart.yourTemplates': 'I tuoi modelli',
  'reader.findStart.another': 'Un altro sistema',
  'reader.findStart.scanOnly': 'Le pagine scansionate vengono lette solo per {template}.',
  'reader.noExtraction.title': 'Questo libro è solo per la lettura',
  'reader.noExtraction.lede': 'Il suo PDF non consente di copiarne il testo, quindi Atlas non può leggerne gli statblock. Una copia priva di tale restrizione, ottenuta dall’editore, può essere letta per gli statblock.',
  'reader.noExtraction.notice': '{file} non consente di copiarne il testo: si apre in lettura e Atlas non può leggerne gli statblock.',
} satisfies Translation;
