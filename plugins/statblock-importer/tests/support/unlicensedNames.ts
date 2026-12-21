/**
 * Publishers, games and books without a licence route (the template rule's `UNLICENSED_MARKS`) and
 * the names of the corpus's books. The importer names none of them: not in what it ships, and not in
 * its source or tests, which describe a layout by what it looks like.
 */
export const UNLICENSED_NAMES: readonly RegExp[] = [
  /D\s*&\s*D/i, /Dungeons\s*(&|and)\s*Dragons/i, /Pathfinder/i, /Daggerheart/i, /Shadowdark/i, /Cthulhu/i, /Old[-\s]School Essentials/i, /\bOSE\b/,
  /Cyberpunk/i, /Paizo/i, /Chaosium/i, /Darrington/i, /Necrotic Gnome/i, /Talsorian/i, /Bunkers/i,
  /Dolmenwood/i, /Veins/i, /Worlds Without Number/i, /\bWWN\b/i, /Hope\s*(&|and)\s*Fear/i, /Arcane Library/i,
  /Monster Manual/i, /Player'?s Handbook/i, /Ravenloft/i,
];
