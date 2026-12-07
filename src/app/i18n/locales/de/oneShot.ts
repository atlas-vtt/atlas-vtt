import type { Translation } from '../../types';

export const oneShot = {
  "oneShot.movement.label": "Mitgelieferte Bewegungsschritte übersetzen",
  "oneShot.movement.question": "Die englischen Standardbewegungsschritte von Atlas in die aktuelle Sprache übersetzen?",
  "oneShot.movement.summary": "Mitgelieferte Schritte gefunden: {found}. Übersetzt ({language}): {translated}.",
  "oneShot.vault.heading": "Einmalige Übersetzung",
  "oneShot.vault.label": "Alle unterstützten Standardwerte übersetzen",
  "oneShot.vault.description": "Übersetzt englische Zustands- und Bewegungsnamen in gespeicherten Sammlungen und Kampagnen.",
  "oneShot.vault.question": "Die Standardzustände und Bewegungsschritte in diesem Vault in die aktuelle Sprache übersetzen?",
  "oneShot.vault.summary": "Standardnamen gefunden: {found}. Übersetzt ({language}): {translated}.",
  "oneShot.failed": "Die Übersetzung konnte an {count} Stellen nicht gespeichert werden. Details stehen in der Konsole.",
  "oneShot.conditions.label": "Mitgelieferte Zustände übersetzen",
  "oneShot.conditions.question": "Die englischen Standardzustände von Atlas in die aktuelle Sprache übersetzen?",
  "oneShot.conditions.summary": "Mitgelieferte Zustände gefunden: {found}. Übersetzt ({language}): {translated}.",
  "oneShot.confirm": "Übersetzen",
  "oneShot.unsupported": "Atlas hat keine Übersetzung für die aktuelle Sprache.",
} satisfies Translation;
