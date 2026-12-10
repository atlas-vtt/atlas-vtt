import { movementName } from './movementName';
import { conditionName } from './conditionName';
import { oneShot } from './oneShot';
import type { Translation } from '../../types';
import { align } from './align';
import { atlasLinks } from './atlasLinks';
import { am } from './am';
import { assetGrid } from './assetGrid';
import { bundle } from './bundle';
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
import { csm } from './csm';
import { dashboard } from './dashboard';
import { dice } from './dice';
import { diceLab } from './diceLab';
import { diceRoll } from './diceRoll';
import { diceSettings } from './diceSettings';
import { exportDialog } from './exportDialog';
import { grid } from './grid';
import { gridModal } from './gridModal';
import { history } from './history';
import { importReview } from './importReview';
import { initiative } from './initiative';
import { loot } from './loot';
import { lpv } from './lpv';
import { map } from './map';
import { menu } from './menu';
import { notice } from './notice';
import { online } from './online';
import { gmScreen } from './gmScreen';
import { palette } from './palette';
import { picker } from './picker';
import { settings } from './settings';
import { snapshots } from './snapshots';
import { statblock } from './statblock';
import { statblockEditor } from './statblockEditor';
import { switcher } from './switcher';
import { tabs } from './tabs';
import { timer } from './timer';
import { tokens } from './tokens';
import { transfer } from './transfer';
import { view } from './view';
import { widgets } from './widgets';
import { sbImport } from './sbImport';
import { vaultImages } from './vaultImages';
import { filters } from './filters';
import { search } from './search';
import { senses } from './senses';
import { sort } from './sort';
import { toolbar } from './toolbar';
import { toolbarEdit } from './toolbarEdit';
import { hotkey } from './hotkey';
import { pin } from './pin';
import { laser } from './laser';
import { remote } from './remote';
import { downloads } from './downloads';
import { audio } from './audio';
import { editToken } from './editToken';
import { templateEditor } from './templateEditor';
import { tables } from './tables';
import { campaign } from './campaign';
import { quest } from './quest';
import { rest } from './rest';
import { initRules } from './initRules';
import { recoveryEditor } from './recoveryEditor';
import { hex } from './hex';
import { light } from './light';
import { mapIcon } from './mapIcon';
import { pinMenu } from './pinMenu';
import { resource } from './resource';
import { token } from './token';
import { image } from './image';
import { link } from './link';
import { mapPreview } from './mapPreview';
import { names } from './names';
import { player } from './player';
import { playerInit } from './playerInit';
import { present } from './present';
import { preview } from './preview';
import { recovery } from './recovery';
import { review } from './review';
import { sbCandidate } from './sbCandidate';
import { sbToken } from './sbToken';
import { validation } from './validation';
import { issue } from './issue';
import { changelog } from './changelog';
import { tour } from './tour';
import { appearance } from './appearance';
import { creatureFilter } from './creatureFilter';
import { encounter } from './encounter';
import { migration } from './migration';
import { wall } from './wall';
import { sceneLight } from './sceneLight';
import { vision } from './vision';
import { dungeon } from './dungeon';
import { dungeonProp } from './dungeonProp';
import { dungeonScene } from './dungeonScene';
import { levels } from './levels';
import { mapFeature } from './mapFeature';
import { openings } from './openings';
import { uvtt } from './uvtt';
import { uvttFloors } from './uvttFloors';
import { videoMap } from './videoMap';
import { account } from './account';
import { armarium } from './armarium';
import { armariumFindings } from './armariumFindings';
import { armariumListing } from './armariumListing';
import { armariumShare } from './armariumShare';
import { armariumMusic } from './armariumMusic';
import { armariumUpload } from './armariumUpload';
import { deviceFiles } from './deviceFiles';
import { docs } from './docs';
import { draw } from './draw';
import { experimental } from './experimental';
import { fog } from './fog';
import { glass } from './glass';
import { graphics } from './graphics';
import { itemBundle } from './itemBundle';
import { itemReview } from './itemReview';
import { measure } from './measure';
import { playerBar } from './playerBar';
import { rooms } from './rooms';
import { selection } from './selection';
import { siteFrame } from './siteFrame';
import { table } from './table';
import { tableTv } from './tableTv';
import { tabletDiag } from './tabletDiag';

export const ru: Translation = {
  ...conditionName,
  ...oneShot,
  ...movementName,
  ...align,
  ...atlasLinks,
  ...am,
  ...assetGrid,
  ...bundle,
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
  ...csm,
  ...dashboard,
  ...dice,
  ...diceLab,
  ...diceRoll,
  ...diceSettings,
  ...exportDialog,
  ...grid,
  ...gridModal,
  ...history,
  ...importReview,
  ...initiative,
  ...loot,
  ...lpv,
  ...map,
  ...menu,
  ...notice,
  ...online,
  ...gmScreen,
  ...palette,
  ...picker,
  ...settings,
  ...snapshots,
  ...statblock,
  ...statblockEditor,
  ...switcher,
  ...tabs,
  ...timer,
  ...tokens,
  ...transfer,
  ...view,
  ...widgets,
  ...remote,
  ...sbImport,
  ...vaultImages,
  ...filters,
  ...search,
  ...senses,
  ...sort,
  ...toolbar,
  ...toolbarEdit,
  ...hotkey,
  ...pin,
  ...laser,
  ...downloads,
  ...audio,
  ...editToken,
  ...hex,
  ...light,
  ...mapIcon,
  ...pinMenu,
  ...resource,
  ...token,
  ...image,
  'index.unreadable': 'Atlas VTT не смог прочитать индекс ресурсов ({path}) и не стал его менять. Перезапустите Obsidian, чтобы попробовать снова.',
  'index.rebuilding': 'Atlas VTT не смог прочитать индекс ресурсов и восстанавливает его по файлам коллекций. Нечитаемый файл сохранён как {path}.',
  'index.folderMoved': 'Папка Atlas перемещена в «{path}». Atlas находит свою библиотеку только в папке «{folder}» в корне хранилища: верните папку туда, и ваши карты, сцены и токены вернутся.',
  ...link,
  ...mapPreview,
  ...names,
  ...player,
  ...playerInit,
  ...present,
  ...preview,
  ...recovery,
  ...review,
  ...sbCandidate,
  ...sbToken,
  ...validation,
  ...issue,
  ...changelog,
  ...tour,
  ...appearance,
  ...creatureFilter,
  ...encounter,
  ...migration,
  ...wall,
  ...sceneLight,
  ...vision,
  ...templateEditor,
  ...tables,
  ...campaign,
  ...quest,
  ...rest,
  ...initRules,
  ...recoveryEditor,
  ...dungeon,
  ...dungeonProp,
  ...dungeonScene,
  ...levels,
  ...mapFeature,
  ...openings,
  ...uvtt,
  ...uvttFloors,
  ...videoMap,
  ...account,
  ...armarium,
  ...armariumFindings,
  ...armariumListing,
  ...armariumShare,
  ...armariumMusic,
  ...armariumUpload,
  ...deviceFiles,
  ...docs,
  ...draw,
  ...experimental,
  ...fog,
  ...glass,
  ...graphics,
  ...itemBundle,
  ...itemReview,
  ...measure,
  ...playerBar,
  ...rooms,
  ...selection,
  ...siteFrame,
  ...table,
  ...tableTv,
  ...tabletDiag,
};
