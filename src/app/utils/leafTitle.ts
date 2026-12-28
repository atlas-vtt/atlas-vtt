import type { WorkspaceLeaf } from 'obsidian';

/**
 * Has Obsidian read the view's name again for its tab. Obsidian reads it when it loads a file into the leaf itself, not
 * when a view changes its file; the call is not in its API, so a version without it keeps the old name.
 */
export function refreshLeafTitle(leaf: WorkspaceLeaf): void {
  (leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
}
