import type { Translation } from '../../types';

export const notice: Translation = {
  'notice.dashboardOpenFailed': 'Error al abrir el panel',
  'notice.openImageFirst': 'Abre primero un archivo de imagen',
  'notice.measuresFull': 'Un mapa puede guardar {count} mediciones. Elimina una para guardar otra.',
  'notice.drawingsFull': 'Un mapa puede tener {count} dibujos. Borra alguno para dibujar más.',
  'notice.textsFull': 'Un mapa puede tener {count} textos. Elimina uno para añadir otro.',
  'notice.drawingCutFull': 'Este dibujo no se puede cortar más. Bórralo entero.',
  'notice.drawingsLeftOut': 'Este mapa tiene más de {count} dibujos. Solo se muestran los {count} primeros.',
  'notice.textsLeftOut': 'Este mapa tiene más de {count} textos. Solo se muestran los {count} primeros.',
  'notice.restartForAtlas': 'Todavía hay cargada una versión anterior de Atlas. Reinicia Obsidian para cargar esta.',
  'notice.systemTooOld': 'El sistema de este dispositivo es demasiado antiguo para Atlas.',
  'notice.settingsUnread': 'Atlas no pudo leer su archivo de ajustes y usa por ahora los ajustes predeterminados. Para proteger el archivo, Atlas no guarda ajustes hasta que pueda volver a leerlo. Reinicia Obsidian para intentarlo de nuevo.',
  'notice.settingsBroken': 'Atlas no pudo leer sus ajustes y guardó una copia como {path}; tus ajustes empiezan de nuevo.',
};
