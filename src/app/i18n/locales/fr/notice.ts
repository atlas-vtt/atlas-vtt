import type { Translation } from '../../types';

export const notice: Translation = {
  'notice.dashboardOpenFailed': 'Erreur à l\'ouverture du tableau de bord',
  'notice.openImageFirst': 'Ouvrez d\'abord un fichier image',
  'notice.measuresFull': 'Une carte peut garder {count} mesures. Supprimez-en une pour en garder une autre.',
  'notice.drawingsFull': 'Une carte peut contenir {count} dessins. Effacez-en pour dessiner davantage.',
  'notice.textsFull': 'Une carte peut contenir {count} textes. Supprimez-en un pour en ajouter un autre.',
  'notice.drawingCutFull': 'Ce dessin ne peut plus être découpé. Effacez-le plutôt en entier.',
  'notice.drawingsLeftOut': 'Cette carte a plus de {count} dessins. Seuls les {count} premiers sont affichés.',
  'notice.textsLeftOut': 'Cette carte a plus de {count} textes. Seuls les {count} premiers sont affichés.',
  'notice.restartForAtlas': 'Une version antérieure d\'Atlas est encore chargée. Redémarrez Obsidian pour charger celle-ci.',
  'notice.systemTooOld': 'Le système de cet appareil est trop ancien pour Atlas.',
  'notice.settingsUnread': 'Atlas n\'a pas pu lire son fichier de paramètres et utilise pour l\'instant les paramètres par défaut. Pour protéger le fichier, Atlas n\'enregistre aucun paramètre tant qu\'il ne peut pas le relire. Redémarrez Obsidian pour réessayer.',
  'notice.settingsBroken': 'Atlas n\'a pas pu lire son fichier de paramètres et l\'a déplacé vers {path} ; vos paramètres repartent de zéro.',
};
