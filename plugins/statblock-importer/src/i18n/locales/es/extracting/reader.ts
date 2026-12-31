import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Preparar este libro escaneado',
  'reader.findStart.lede': 'Sus páginas son imágenes, así que Atlas tiene que leerlas primero. Puede tardar varios minutos y mientras tanto puedes seguir leyendo. Después trazas un recuadro alrededor de cada bloque de estadísticas que quieras.',
  'reader.findStart.start': 'Preparar libro',
  'reader.findStart.system': 'Sistema de juego',
  'reader.findStart.choose': 'Elige un sistema de juego',
  'reader.findStart.systems': 'Sistemas de juego',
  'reader.findStart.yourTemplates': 'Tus plantillas',
  'reader.findStart.another': 'Otro sistema',
  'reader.findStart.scanOnly': 'Las páginas escaneadas solo se leen para {template}.',
  'reader.noExtraction.title': 'Este libro es solo para lectura',
  'reader.noExtraction.lede': 'Su PDF no permite copiar el texto, así que Atlas no puede leer bloques de estadísticas de él. Una copia sin esa restricción, de la editorial, sí puede leerse para extraer bloques de estadísticas.',
  'reader.noExtraction.notice': '{file} no permite copiar el texto: se abre para lectura y Atlas no puede leer bloques de estadísticas de él.',
} satisfies Translation;
