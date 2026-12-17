import type { Translation } from '../../types';

export const itemBundle: Translation = {
  'itemBundle.notItem': 'Este archivo no es una exportación de Atlas.',
  'itemBundle.tooNew': 'Este archivo se exportó con una versión más reciente de Atlas. Actualiza Atlas para importarlo.',
  'itemBundle.damaged': 'Este archivo está dañado.',
  'itemBundle.unsafe': 'Este archivo contiene un archivo que Atlas no escribirá: {path}',
  'itemBundle.builtIn': 'Lo que viene integrado en Atlas ya está en todas las bóvedas, así que no se comparte.',
  'itemBundle.missing': 'Esto ya no está en tu bóveda.',
  'itemBundle.unreadable': 'No se pudo leer esta plantilla.',
  'itemBundle.newerTemplate': 'La plantilla “{name}” está marcada como hecha con un Atlas más reciente, así que no se comparte. Actualiza Atlas o vuelve a poner "version" en su archivo a {version}.',
  'itemBundle.exported': '{name} se guardó como {file}.',
  'itemBundle.exportFailed': 'Falló la exportación: {reason}',
};
