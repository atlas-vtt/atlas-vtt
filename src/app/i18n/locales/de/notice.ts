import type { Translation } from '../../types';

export const notice: Translation = {
  'notice.dashboardOpenFailed': 'Fehler beim Öffnen der Übersicht',
  'notice.openImageFirst': 'Öffne zuerst eine Bilddatei',
  'notice.measuresFull': 'Eine Karte kann {count} Messungen behalten. Lösche eine, um eine weitere zu behalten.',
  'notice.drawingsFull': 'Eine Karte kann {count} Zeichnungen enthalten. Radiere welche weg, um mehr zu zeichnen.',
  'notice.textsFull': 'Eine Karte kann {count} Texte enthalten. Lösche einen, um einen weiteren hinzuzufügen.',
  'notice.drawingCutFull': 'Diese Zeichnung lässt sich nicht weiter zerschneiden. Radiere sie stattdessen ganz weg.',
  'notice.drawingsLeftOut': 'Diese Karte hat mehr als {count} Zeichnungen. Nur die ersten {count} werden gezeigt.',
  'notice.textsLeftOut': 'Diese Karte hat mehr als {count} Texte. Nur die ersten {count} werden gezeigt.',
  'notice.restartForAtlas': 'Eine ältere Version von Atlas ist noch geladen. Starte Obsidian neu, um diese zu laden.',
  'notice.systemTooOld': 'Das System dieses Geräts ist zu alt für Atlas.',
  'notice.settingsUnread': 'Atlas konnte seine Einstellungsdatei nicht lesen und nutzt vorerst die Standardeinstellungen. Damit die Datei erhalten bleibt, speichert Atlas keine Einstellungen, bis es die Datei wieder lesen kann. Starte Obsidian neu, um es erneut zu versuchen.',
  'notice.settingsBroken': 'Atlas konnte seine Einstellungen nicht lesen und hat eine Kopie als {path} behalten; deine Einstellungen beginnen neu.',
};
