import type { Translation } from '../../types';

export const itemBundle: Translation = {
  'itemBundle.notItem': 'Diese Datei ist kein Atlas-Export.',
  'itemBundle.tooNew': 'Diese Datei wurde mit einer neueren Atlas-Version exportiert. Aktualisiere Atlas, um sie zu importieren.',
  'itemBundle.damaged': 'Diese Datei ist beschädigt.',
  'itemBundle.unsafe': 'Diese Datei enthält eine Datei, die Atlas nicht schreibt: {path}',
  'itemBundle.builtIn': 'Was in Atlas integriert ist, gibt es schon in jedem Tresor, daher wird es nicht geteilt.',
  'itemBundle.missing': 'Das ist nicht mehr in deinem Tresor.',
  'itemBundle.unreadable': 'Diese Vorlage konnte nicht gelesen werden.',
  'itemBundle.newerTemplate': 'Die Vorlage „{name}“ ist als mit einem neueren Atlas erstellt markiert und wird daher nicht geteilt. Aktualisiere Atlas oder setze "version" in ihrer Datei wieder auf {version}.',
  'itemBundle.exported': '{name} als {file} gespeichert.',
  'itemBundle.exportFailed': 'Export fehlgeschlagen: {reason}',
};
