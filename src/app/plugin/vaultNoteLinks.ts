import { getFrontMatterInfo, TFile, type App, type EventRef, type TAbstractFile } from 'obsidian';
import type { OpenFolders } from '../campaigns/playedPlayerFolders';
import { liesIn } from '../campaigns/playerFolders';
import { isQuestFrontmatter } from '../campaigns/quests/questProperties';
import type { AssetStoring } from '../online/gm/assets/assetUses.ts';
import type { LinkedReading, NoteLinkGate, NotePlace } from '../online/gm/book/noteLinkGate.ts';
import { foundHandout, readNotePart } from '../online/gm/pins/foundNotes.ts';
import { MAX_QUEST_IMAGES } from '../online/protocol/index.ts';
import { headingSection } from '../services/noteHeadings';
import { playerText } from '../services/noteText/playerText';
import { frontmatterSource } from '../statblocks/notes/statblockSource';
import { noteFile, pinNoteLink } from '../tools/pinNoteLink';
import { QuestImages, type ResolvedEmbed } from './questImages';

/**
 * The notes links lead to, over the vault: found as Obsidian finds them from the note the link stands
 * in. Whoever wrote a link, it opens a note only while the note lies in a folder the GM opened to the
 * players of the campaign (`playerFolders`), which is asked anew at every request. A quest is never
 * opened (players get it as a quest, where the GM shows it), and of a statblock's note only a heading
 * the link names. What is sent of a note is `noteTextForPlayers`, then `playerText`.
 */
export function vaultNoteLinks(app: App, folders: OpenFolders): NoteLinkGate {
  const vaultImages = new QuestImages(app);

  const isOpen = (file: TFile, heading: string | null): boolean => {
    const cache = app.metadataCache.getFileCache(file);
    if (file.extension !== 'md' || cache === null || !liesIn(file.path, folders.now()) || isQuestFrontmatter(cache.frontmatter)) return false;
    if (heading !== null) return headingSection(cache, heading) !== null;
    return frontmatterSource(cache.frontmatter) === null && cache.frontmatter?.statblock !== 'inline';
  };

  const placeOf = (target: string, source: string): NotePlace | null => {
    if (folders.now().length === 0) return null;
    const { linkpath, heading } = pinNoteLink(target);
    if (heading?.startsWith('^') === true || (linkpath === '' && (source === '' || heading === null))) return null;
    const file = noteFile(app, linkpath === '' ? source : linkpath, source);
    return file !== null && isOpen(file, heading) ? { path: file.path, heading } : null;
  };

  const read = async ({ path, heading }: NotePlace, stored: AssetStoring | undefined): Promise<LinkedReading | null> => {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || !isOpen(file, heading)) return null;
    // The note may be moved, or its folder closed, while it is read and while what it shows is stored
    const isStill = (): boolean => app.vault.getAbstractFileByPath(path) === file && isOpen(file, heading);
    const content = await app.vault.cachedRead(file);
    if (!isStill()) return null;
    const part = readNotePart(app, file, heading, content, getFrontMatterInfo(content).contentStart);
    if (part === null) return null;
    const isImage = (target: string): boolean => vaultImages.resolve(path, [{ target, width: null, height: null }]).length > 0;
    const { text, links, images } = playerText(part.body, { note: (target) => placeOf(target, path), image: isImage }, MAX_QUEST_IMAGES);
    const { note } = await foundHandout({ path, title: part.title, body: text }, {
      // Each image has a name for each size it is shown in, so a name stands for one embed
      resolve: (_path, embeds) => [...new Map(embeds.map((embed) => [embed.target, embed])).values()].flatMap((embed): ResolvedEmbed[] => {
        const target = images.get(embed.target);
        const found = target === undefined ? undefined : vaultImages.resolve(path, [{ ...embed, target }])[0];
        return found === undefined ? [] : [{ ...found, target: embed.target }];
      }),
      refOf: (image) => vaultImages.refOf(image),
    }, stored);
    return isStill() ? { note, links, text } : null;
  };

  return {
    placeOf,
    read,
    onChange: (listener) => {
      const heard = (file: TAbstractFile): void => {
        if (file instanceof TFile && file.extension === 'md') listener();
      };
      const meta = app.metadataCache.on('changed', heard);
      const refs: EventRef[] = [app.vault.on('create', heard), app.vault.on('delete', heard), app.vault.on('rename', heard)];
      const stopFolders = folders.onChange(listener);
      return () => {
        app.metadataCache.offref(meta);
        for (const ref of refs) app.vault.offref(ref);
        stopFolders();
      };
    },
    held: () => {
      const open = [...folders.now()];
      return vaultNoteLinks(app, { now: () => open, onChange: () => () => undefined });
    },
  };
}
