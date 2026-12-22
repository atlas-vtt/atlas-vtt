import type { App } from 'obsidian';
import { t } from '../../i18n';
import { showNotice } from '../../ui/notice';
import { noteName } from '../../utils/pathUtils';
import { boundedFields } from '../../creatures/statblockValues';
import { fieldPatches } from '../../statblocks/editor/statblock-pane/valuePatches';
import { noteBodyAt } from '../../statblocks/editor/gallery/statblockNotes';
import type { FieldValue, TemplateField } from '../../statblocks/model/templateTypes';
import { deepEqual } from '../../statblocks/notes/listIdentity';
import { NoteFieldWriter } from '../../statblocks/notes/NoteFieldWriter';
import type { NotePatch } from '../../statblocks/notes/patchTypes';
import { toFieldValue } from '../../statblocks/values/fieldValueOf';
import { entryItems } from '../../statblocks/values/entryValues';
import { readField } from '../../statblocks/values/fieldValues';
import type { AbilityList } from './abilityLists';
import type { AbilityReceiver } from './AbilityReceivers';
import { readyAbility, readyAbilityItem } from './readyAbility';

/** The ability at the end of its list, as the note holds the list when it is written. */
export function appendedAbility(field: TemplateField, frontmatter: Readonly<Record<string, unknown>>, item: FieldValue): NotePatch[] {
  const read = readField(frontmatter, field);
  const items = Array.isArray(read.value) ? read.value : entryItems(read.value);
  const last = items[items.length - 1] ?? null;
  // The writer finds the item before it by content: one that stands twice needs the list whole
  const placed = !read.viaFormerKey && (Array.isArray(read.value) || items.length === 0) && (last === null || items.filter((held) => deepEqual(held, last)).length === 1);
  return placed && read.value !== null ? [{ op: 'insert', list: read.key, after: last, item }] : fieldPatches(field.key, read, [...items, item]);
}

/** Writes the ability the note at `source` holds to the end of a character's list; false where nothing came of it. */
export async function giveAbility(app: App, source: string, receiver: AbilityReceiver, list: AbilityList): Promise<boolean> {
  const file = app.vault.getFileByPath(source);
  if (file === null || receiver.path === null) return false;
  const read = boundedFields(app.metadataCache.getFileCache(file)?.frontmatter ?? {});
  const properties = Object.fromEntries(Object.entries(read).map(([key, value]) => [key, toFieldValue(value) ?? null]));
  const item = readyAbilityItem(readyAbility(file.basename, properties, await noteBodyAt(app, source)), list.field.entry, receiver.template?.recovery ?? []);
  const outcome = await NoteFieldWriter.forApp(app).patchNow(receiver.path, (frontmatter) => (frontmatter === null ? [] : appendedAbility(list.field, frontmatter, item)));
  return outcome.applied.length > 0;
}

/** `giveAbility`, saying what came of it. */
export async function giveAbilityWithNotice(app: App, source: string, receiver: AbilityReceiver, list: AbilityList): Promise<void> {
  const values = { ability: noteName(source), name: receiver.name };
  const given = await giveAbility(app, source, receiver, list).catch((error: unknown) => {
    console.error(`[Atlas] Giving ${source} to ${receiver.name} failed:`, error);
    return false;
  });
  showNotice(given ? t('statblock.give.done', values) : t('statblock.give.failed', values));
}
