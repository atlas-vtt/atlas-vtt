import type { Translation } from '../../types';

export const notice: Translation = {
  'notice.dashboardOpenFailed': 'Erro ao abrir o painel',
  'notice.openImageFirst': 'Abra um arquivo de imagem primeiro',
  'notice.measuresFull': 'Um mapa pode guardar {count} medições. Exclua uma para guardar outra.',
  'notice.drawingsFull': 'Um mapa pode ter {count} desenhos. Apague alguns para desenhar mais.',
  'notice.textsFull': 'Um mapa pode ter {count} textos. Exclua um para adicionar outro.',
  'notice.drawingCutFull': 'Este desenho não pode mais ser cortado. Apague-o inteiro.',
  'notice.drawingsLeftOut': 'Este mapa tem mais de {count} desenhos. Só os primeiros {count} são mostrados.',
  'notice.textsLeftOut': 'Este mapa tem mais de {count} textos. Só os primeiros {count} são mostrados.',
  'notice.restartForAtlas': 'Uma versão anterior do Atlas ainda está carregada. Reinicie o Obsidian para carregar esta.',
  'notice.systemTooOld': 'O sistema deste dispositivo é antigo demais para o Atlas.',
  'notice.settingsUnread': 'O Atlas não conseguiu ler o arquivo de configurações e usa por enquanto as configurações padrão. Para proteger o arquivo, o Atlas não salva configurações até conseguir lê-lo de novo. Reinicie o Obsidian para tentar de novo.',
  'notice.settingsBroken': 'O Atlas não conseguiu ler o arquivo de configurações e o moveu para {path}; suas configurações começam do zero.',
};
