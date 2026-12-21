import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Trova gli statblock in questo libro',
  'reader.findStart.lede': 'Atlas legge le pagine ed elenca ogni statblock trovato, così puoi verificarlo e importarlo. Nel frattempo puoi continuare a leggere.',
  'reader.findStart.start': 'Trova statblock',
  'reader.findStart.system': 'Sistema di gioco',
  'reader.findStart.choose': 'Scegli un sistema di gioco',
  'reader.findStart.systems': 'Sistemi di gioco',
  'reader.findStart.yourTemplates': 'I tuoi modelli',
  'reader.findStart.another': 'Un altro sistema',
  'reader.findStart.scanOnly': 'Le pagine scansionate vengono lette solo per {template}.',
  'reader.noExtraction.title': 'Questo libro è solo per la lettura',
  'reader.noExtraction.lede': 'Il suo PDF non consente di copiarne il testo, quindi Atlas non vi trova statblock. Una copia priva di tale restrizione, ottenuta dall’editore, può essere letta per gli statblock.',
  'reader.noExtraction.notice': '{file} non consente di copiarne il testo: si apre in lettura e Atlas non vi trova statblock.',
} satisfies Translation;
