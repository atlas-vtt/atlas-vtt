import { addIcon } from 'obsidian';

/** The icon of a statue in menus, the toolbar's `ChessPawn`. */
export const STATUE_ICON = 'atlas-statue';

/** Lucide's chess pawn, which the icons of older Obsidian versions lack. Obsidian draws an added icon on 100 by 100, Lucide on 24 by 24. */
export function registerStatueIcon(): void {
  addIcon(
    STATUE_ICON,
    '<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M5 20a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="m14.5 10 1.5 8"/><path d="M7 10h10"/><path d="m8 18 1.5-8"/><circle cx="12" cy="6" r="4"/></g>',
  );
}
