import type { View, WorkspaceLeaf } from 'obsidian';
import { getActiveWorkspaceLeaf } from '../utils/embeddedLeafFocus';

/**
 * Keeps Obsidian's active window and leaf the GM's while `view`, the players' screen in a window of its own, is open.
 * Obsidian makes a window the active one when it takes the focus (`activeWindow`, `activeDocument`, then 100 ms later
 * its most recent leaf), and the player window takes it as it opens, as Obsidian restores it and when the GM clicks it
 * to move it: everything that asks for the active window, document or leaf then acted on the players' screen (notices,
 * modals and pickers of Atlas, Obsidian and other plugins, the map's hotkeys). Given back without focusing anything, so
 * the GM's keyboard stays where it is, and the player window stays shown where it is. Nothing in the player window needs
 * to be the active one: its own keys and buttons listen on its document.
 */
export function keepGmWindowActive(view: View): void {
  const { workspace } = view.app;
  const players = view.leaf;
  const recent = (): WorkspaceLeaf | null => workspace.getMostRecentLeaf(workspace.rootSplit);
  const active = getActiveWorkspaceLeaf(workspace);
  let gm = active && active !== players ? active : recent();
  const giveBack = (): void => {
    const leaf = gm?.view?.containerEl.isConnected ? gm : recent();
    const win = leaf?.view.containerEl.win ?? window;
    window.activeWindow = win;
    window.activeDocument = win.document;
    if (leaf && getActiveWorkspaceLeaf(workspace) === players) workspace.setActiveLeaf(leaf, { focus: false });
  };
  view.registerEvent(workspace.on('active-leaf-change', (leaf) => {
    if (leaf === players) giveBack();
    else if (leaf) gm = leaf;
  }));
  // Runs after Obsidian's own listener, which the window had from its making.
  view.registerDomEvent(view.containerEl.win, 'focus', giveBack);
  giveBack();
}
