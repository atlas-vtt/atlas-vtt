import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Buscar los bloques de estadísticas de este libro',
  'reader.findStart.lede': 'Atlas lee las páginas y enumera cada bloque de estadísticas que encuentra para que los revises e importes. Mientras tanto puedes seguir leyendo.',
  'reader.findStart.start': 'Buscar bloques de estadísticas',
  'reader.findStart.system': 'Sistema de juego',
  'reader.findStart.choose': 'Elige un sistema de juego',
  'reader.findStart.systems': 'Sistemas de juego',
  'reader.findStart.yourTemplates': 'Tus plantillas',
  'reader.findStart.another': 'Otro sistema',
  'reader.findStart.scanOnly': 'Las páginas escaneadas solo se leen para {template}.',
  'reader.noExtraction.title': 'Este libro es solo para lectura',
  'reader.noExtraction.lede': 'Su PDF no permite copiar el texto, así que Atlas no encuentra bloques de estadísticas en él. Una copia sin esa restricción, de la editorial, sí puede leerse para extraer bloques de estadísticas.',
  'reader.noExtraction.notice': '{file} no permite copiar el texto: se abre para lectura y Atlas no busca bloques de estadísticas en él.',
} satisfies Translation;
