import type { Translation } from '../../types';

export const oneShot = {
  "oneShot.movement.label": "Traducir pasos de movimiento integrados",
  "oneShot.movement.question": "¿Traducir los pasos de movimiento predeterminados en inglés de Atlas al idioma actual?",
  "oneShot.movement.summary": "Pasos integrados encontrados: {found}. Traducidos ({language}): {translated}.",
  "oneShot.vault.heading": "Traducción puntual",
  "oneShot.vault.label": "Traducir todos los valores predeterminados compatibles",
  "oneShot.vault.description": "Traduce los nombres en inglés de condiciones y movimientos de las colecciones y campañas guardadas.",
  "oneShot.vault.question": "¿Traducir las condiciones y los pasos de movimiento predeterminados de este almacén al idioma actual?",
  "oneShot.vault.summary": "Nombres predeterminados encontrados: {found}. Traducidos ({language}): {translated}.",
  "oneShot.failed": "No se pudo guardar la traducción en {count} lugares. Consulta la consola.",
  "oneShot.conditions.label": "Traducir condiciones integradas",
  "oneShot.conditions.question": "¿Traducir las condiciones predeterminadas en inglés de Atlas al idioma actual?",
  "oneShot.conditions.summary": "Condiciones integradas encontradas: {found}. Traducidas ({language}): {translated}.",
  "oneShot.confirm": "Traducir",
  "oneShot.unsupported": "Atlas no tiene traducción para el idioma actual.",
} satisfies Translation;
