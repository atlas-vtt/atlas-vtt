import { inventory } from './inventory';
import { noteTabs } from './noteTabs';
import { playerNotes } from './playerNotes';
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
import { campaign } from './campaign';
import { quest } from './quest';
import { dashboard } from './dashboard';
import { dice } from './dice';
import { docs } from './docs';
import { siteFrame } from './siteFrame';
import { armarium } from './armarium';
import { itemBundle } from './itemBundle';
import { itemReview } from './itemReview';
import { armariumFindings } from './armariumFindings';
import { armariumListing } from './armariumListing';
import { armariumUpload } from './armariumUpload';
import { armariumShare } from './armariumShare';
import { armariumMusic } from './armariumMusic';
import { account } from './account';
import { diceLab } from './diceLab';
import { diceRoll } from './diceRoll';
import { diceSettings } from './diceSettings';
import { exportDialog } from './exportDialog';
import { grid } from './grid';
import { gridModal } from './gridModal';
import { history } from './history';
import { importReview } from './importReview';
import { initiative } from './initiative';
import { initRules } from './initRules';
import { loot } from './loot';
import { tables } from './tables';
import { templateEditor } from './templateEditor';
import { lpv } from './lpv';
import { map } from './map';
import { mapFeature } from './mapFeature';
import { menu } from './menu';
import { notice } from './notice';
import { online } from './online';
import { gmScreen } from './gmScreen';
import { palette } from './palette';
import { picker } from './picker';
import { settings } from './settings';
import { snapshots } from './snapshots';
import { levels } from './levels';
import { measure } from './measure';
import { openings } from './openings';
import { rooms } from './rooms';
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
import { tableTv } from './tableTv';
import { table } from './table';
import { glass } from './glass';
import { toolbar } from './toolbar';
import { toolbarEdit } from './toolbarEdit';
import { hotkey } from './hotkey';
import { pin } from './pin';
import { laser } from './laser';
import { downloads } from './downloads';
import { remote } from './remote';
import { audio } from './audio';
import { draw } from './draw';
import { dungeon } from './dungeon';
import { dungeonProp } from './dungeonProp';
import { dungeonScene } from './dungeonScene';
import { editToken } from './editToken';
import { hex } from './hex';
import { light } from './light';
import { mapIcon } from './mapIcon';
import { pinMenu } from './pinMenu';
import { resource } from './resource';
import { token } from './token';
import { ringPanel } from './ringPanel';
import { image } from './image';
import { link } from './link';
import { mapPreview } from './mapPreview';
import { names } from './names';
import { player } from './player';
import { playerInit } from './playerInit';
import { playerBar } from './playerBar';
import { present } from './present';
import { preview } from './preview';
import { recovery } from './recovery';
import { recoveryEditor } from './recoveryEditor';
import { rest } from './rest';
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
import { graphics } from './graphics';
import { vision } from './vision';
import { videoMap } from './videoMap';
import { uvttFloors } from './uvttFloors';
import { uvtt } from './uvtt';
import { deviceFiles } from './deviceFiles';
import { tabletDiag } from './tabletDiag';
import { fog } from './fog';
import { selection } from './selection';

/** English, the source language: every key exists here, and other languages translate a subset of it. */
export const en = {
  ...align,
  ...deviceFiles,
  ...tabletDiag,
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
  ...campaign,
  ...quest,
  ...dashboard,
  ...dice,
  ...docs,
  ...siteFrame,
  ...armarium,
  ...diceLab,
  ...diceRoll,
  ...diceSettings,
  ...exportDialog,
  ...grid,
  ...gridModal,
  ...history,
  ...importReview,
  ...initiative,
  ...initRules,
  ...inventory,
  ...noteTabs,
  ...playerNotes,
  ...loot,
  ...tables,
  ...templateEditor,
  ...lpv,
  ...map,
  ...mapFeature,
  ...menu,
  ...notice,
  ...online,
  ...gmScreen,
  ...palette,
  ...picker,
  ...settings,
  ...snapshots,
  ...levels,
  ...measure,
  ...openings,
  ...rooms,
  ...statblock,
  ...statblockEditor,
  ...switcher,
  ...tabs,
  ...timer,
  ...tokens,
  ...transfer,
  ...view,
  ...widgets,
  ...sbImport,
  ...vaultImages,
  ...filters,
  ...search,
  ...senses,
  ...sort,
  ...tableTv,
  ...table,
  ...glass,
  ...toolbar,
  ...toolbarEdit,
  ...hotkey,
  ...pin,
  ...laser,
  ...downloads,
  ...remote,
  ...audio,
  ...draw,
  ...dungeon,
  ...dungeonProp,
  ...dungeonScene,
  ...editToken,
  ...hex,
  ...light,
  ...mapIcon,
  ...pinMenu,
  ...resource,
  ...token,
  ...ringPanel,
  ...image,
  'index.unreadable': 'Atlas VTT could not read its asset index ({path}) and left it untouched. Restart Obsidian to try again.',
  'index.rebuilding': 'Atlas VTT could not read its asset index and is rebuilding it from your collection files. The unreadable file was kept as {path}.',
  'index.folderMoved': 'The Atlas folder was moved to "{path}". Atlas finds its library only in "{folder}" at the top of the vault: move the folder back there and your maps, scenes and tokens are back.',
  'index.filesUnsaved': 'Atlas could not update {path} in your vault and will try again. Until then, your other devices do not get this change.',
  ...link,
  ...mapPreview,
  ...names,
  ...player,
  ...playerInit,
  ...playerBar,
  ...present,
  ...preview,
  ...recovery,
  ...recoveryEditor,
  ...rest,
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
  ...graphics,
  ...vision,
  ...videoMap,
  ...uvttFloors,
  ...uvtt,
  ...fog,
  ...armariumFindings,
  ...armariumListing,
  ...armariumUpload,
  ...armariumShare,
  ...armariumMusic,
  ...account,
  ...selection,
  ...itemBundle,
  ...itemReview,
} as const;
