import type { Translation } from '../../types';

export const panel = {
  'panel.stashKey': 'Apartar ({key})',
  'panel.closeKey': 'Cerrar ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'Pantalla completa',
  'panel.float': 'Salir de pantalla completa',
  'panel.stashed': 'Libros apartados',
  'panel.stashCount': { one: '{count} libro apartado', other: '{count} libros apartados' },
  'panel.closeNamed': 'Cerrar {name}',
  'panel.showStashed': 'Trae el libro de vuelta',
  'panel.failed': 'No se pudo mostrar el libro.',
  'panel.window': 'Abrir en una ventana nueva',
  'panel.back': 'Volver a Atlas',
} satisfies Translation;
