import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Statblöcke in diesem Buch finden',
  'reader.findStart.lede': 'Atlas liest die Seiten und listet jeden gefundenen Statblock auf, damit du ihn prüfen und importieren kannst. Währenddessen kannst du weiterlesen.',
  'reader.findStart.start': 'Statblöcke finden',
  'reader.findStart.system': 'Spielsystem',
  'reader.findStart.choose': 'Spielsystem wählen',
  'reader.findStart.systems': 'Spielsysteme',
  'reader.findStart.yourTemplates': 'Deine Vorlagen',
  'reader.findStart.another': 'Anderes System',
  'reader.findStart.scanOnly': 'Gescannte Seiten werden nur für {template} gelesen.',
  'reader.noExtraction.title': 'Dieses Buch ist nur zum Lesen',
  'reader.noExtraction.lede': 'Das PDF erlaubt kein Kopieren von Text, daher findet Atlas darin keine Statblöcke. Eine Kopie ohne diese Einschränkung vom Verlag kann nach Statblöcken durchsucht werden.',
  'reader.noExtraction.notice': '{file} erlaubt kein Kopieren von Text: Es öffnet zum Lesen, und Atlas findet darin keine Statblöcke.',
} satisfies Translation;
