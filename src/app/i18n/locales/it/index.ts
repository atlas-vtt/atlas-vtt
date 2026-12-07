import { movementName } from './movementName';
import { conditionName } from './conditionName';
import { oneShot } from './oneShot';
import { draw } from './draw';
import { measure } from './measure';
import type { Translation } from '../../types';
import { experimental } from './experimental';
import { align } from './align';
import { am } from './am';
import { atlasLinks } from './atlasLinks';
import { audio } from './audio';
import { bundle } from './bundle';
import { campaign } from './campaign';
import { changelog } from './changelog';
import { cleanup } from './cleanup';
import { clock } from './clock';
import { color } from './color';
import { command } from './command';
import { common } from './common';
import { conflict } from './conflict';
import { contents } from './contents';
import { count } from './count';
import { counter } from './counter';
import { cover } from './cover';
import { creator } from './creator';
import { creatureFilter } from './creatureFilter';
import { csm } from './csm';
import { dashboard } from './dashboard';
import { dice } from './dice';
import { diceLab } from './diceLab';
import { diceRoll } from './diceRoll';
import { diceSettings } from './diceSettings';
import { drawing } from './drawing';
import { dungeon } from './dungeon';
import { dungeonProp } from './dungeonProp';
import { dungeonScene } from './dungeonScene';
import { editToken } from './editToken';
import { encounter } from './encounter';
import { exportDialog } from './exportDialog';
import { filters } from './filters';
import { glass } from './glass';
import { graphics } from './graphics';
import { grid } from './grid';
import { gridModal } from './gridModal';
import { hex } from './hex';
import { history } from './history';
import { hotkey } from './hotkey';
import { image } from './image';
import { importReview } from './importReview';
import { initiative } from './initiative';
import { issue } from './issue';
import { laser } from './laser';
import { remote } from './remote';
import { downloads } from './downloads';
import { levels } from './levels';
import { light } from './light';
import { link } from './link';
import { loot } from './loot';
import { lpv } from './lpv';
import { map } from './map';
import { mapFeature } from './mapFeature';
import { mapIcon } from './mapIcon';
import { mapPreview } from './mapPreview';
import { menu } from './menu';
import { migration } from './migration';
import { names } from './names';
import { notice } from './notice';
import { online } from './online';
import { gmScreen } from './gmScreen';
import { palette } from './palette';
import { picker } from './picker';
import { pin } from './pin';
import { pinMenu } from './pinMenu';
import { player } from './player';
import { playerInit } from './playerInit';
import { present } from './present';
import { preview } from './preview';
import { quest } from './quest';
import { recovery } from './recovery';
import { recoveryEditor } from './recoveryEditor';
import { resource } from './resource';
import { rest } from './rest';
import { review } from './review';
import { sbCandidate } from './sbCandidate';
import { sbImport } from './sbImport';
import { sbToken } from './sbToken';
import { sceneLight } from './sceneLight';
import { search } from './search';
import { senses } from './senses';
import { settings } from './settings';
import { snapshots } from './snapshots';
import { sort } from './sort';
import { statblock } from './statblock';
import { statblockEditor } from './statblockEditor';
import { switcher } from './switcher';
import { tableTv } from './tableTv';
import { tables } from './tables';
import { tabs } from './tabs';
import { templateEditor } from './templateEditor';
import { text } from './text';
import { timer } from './timer';
import { token } from './token';
import { tokens } from './tokens';
import { toolbar } from './toolbar';
import { toolbarEdit } from './toolbarEdit';
import { tour } from './tour';
import { appearance } from './appearance';
import { transfer } from './transfer';
import { validation } from './validation';
import { vaultImages } from './vaultImages';
import { view } from './view';
import { vision } from './vision';
import { wall } from './wall';
import { widgets } from './widgets';
import { account } from './account';
import { armarium } from './armarium';
import { armariumFindings } from './armariumFindings';
import { armariumListing } from './armariumListing';
import { armariumShare } from './armariumShare';
import { armariumMusic } from './armariumMusic';
import { armariumUpload } from './armariumUpload';
import { assetGrid } from './assetGrid';
import { deviceFiles } from './deviceFiles';
import { docs } from './docs';
import { fog } from './fog';
import { initRules } from './initRules';
import { itemBundle } from './itemBundle';
import { itemReview } from './itemReview';
import { openings } from './openings';
import { playerBar } from './playerBar';
import { rooms } from './rooms';
import { selection } from './selection';
import { siteFrame } from './siteFrame';
import { table } from './table';
import { tabletDiag } from './tabletDiag';
import { uvtt } from './uvtt';
import { uvttFloors } from './uvttFloors';
import { videoMap } from './videoMap';

export const it = {
  ...conditionName,
  ...oneShot,
  ...movementName,
  'index.unreadable': 'Atlas VTT non ha potuto leggere il suo indice delle risorse ({path}) e lo ha lasciato invariato. Riavvia Obsidian per riprovare.',
  'index.rebuilding': 'Atlas VTT non ha potuto leggere il suo indice delle risorse e lo sta ricostruendo dai file delle tue collezioni. Il file illeggibile è stato conservato come {path}.',
  'index.folderMoved': 'La cartella di Atlas è stata spostata in "{path}". Atlas trova la sua libreria solo in "{folder}" al primo livello del vault: riporta lì la cartella e mappe, scene e token torneranno disponibili.',
  ...draw,
  ...measure,
  ...experimental,
  ...align,
  ...am,
  ...atlasLinks,
  ...audio,
  ...bundle,
  ...campaign,
  ...changelog,
  ...cleanup,
  ...clock,
  ...color,
  ...command,
  ...common,
  ...conflict,
  ...contents,
  ...count,
  ...counter,
  ...cover,
  ...creator,
  ...creatureFilter,
  ...csm,
  ...dashboard,
  ...dice,
  ...diceLab,
  ...diceRoll,
  ...diceSettings,
  ...drawing,
  ...dungeon,
  ...dungeonProp,
  ...dungeonScene,
  ...editToken,
  ...encounter,
  ...exportDialog,
  ...filters,
  ...glass,
  ...graphics,
  ...grid,
  ...gridModal,
  ...hex,
  ...history,
  ...hotkey,
  ...image,
  ...importReview,
  ...initiative,
  ...issue,
  ...laser,
  ...downloads,
  ...levels,
  ...light,
  ...link,
  ...loot,
  ...lpv,
  ...map,
  ...mapFeature,
  ...mapIcon,
  ...mapPreview,
  ...menu,
  ...migration,
  ...names,
  ...notice,
  ...online,
  ...gmScreen,
  ...palette,
  ...picker,
  ...pin,
  ...pinMenu,
  ...player,
  ...playerInit,
  ...present,
  ...preview,
  ...quest,
  ...recovery,
  ...recoveryEditor,
  ...resource,
  ...rest,
  ...review,
  ...sbCandidate,
  ...sbImport,
  ...sbToken,
  ...sceneLight,
  ...search,
  ...senses,
  ...settings,
  ...snapshots,
  ...sort,
  ...statblock,
  ...statblockEditor,
  ...switcher,
  ...tableTv,
  ...tables,
  ...tabs,
  ...templateEditor,
  ...text,
  ...timer,
  ...token,
  ...tokens,
  ...toolbar,
  ...toolbarEdit,
  ...tour,
  ...appearance,
  ...transfer,
  ...validation,
  ...vaultImages,
  ...view,
  ...vision,
  ...wall,
  ...widgets,
  ...remote,
  ...account,
  ...armarium,
  ...armariumFindings,
  ...armariumListing,
  ...armariumShare,
  ...armariumMusic,
  ...armariumUpload,
  ...assetGrid,
  ...deviceFiles,
  ...docs,
  ...fog,
  ...initRules,
  ...itemBundle,
  ...itemReview,
  ...openings,
  ...playerBar,
  ...rooms,
  ...selection,
  ...siteFrame,
  ...table,
  ...tabletDiag,
  ...uvtt,
  ...uvttFloors,
  ...videoMap,
} satisfies Translation;
