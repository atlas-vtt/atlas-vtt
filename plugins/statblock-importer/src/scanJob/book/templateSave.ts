import { TEMPLATE_EXTENSION, TEMPLATE_FOLDER, writeTemplateFile } from '../../atlas/vaultTemplates';
import type { BookTemplate } from '../../extract/extractionState';
import { withNewFields } from '../../ownSchema/ownTemplates';
import { textFingerprint } from '../fingerprint';
import { freeName, pathIn } from '../noteNames';
import type { NoteVault } from '../noteWriter';
import { templateFileText } from '../templateDraft';
import type { FileOf, WrittenFile } from './bookDraft';

/** The template files of a book's Import. */

/** The file of a template made of the book itself, brought to what the book is read as now: one the user changed in Atlas keeps their changes and takes the fields it lacks. */
async function templateNow(vault: NoteVault, { template }: BookTemplate, saved: WrittenFile): Promise<WrittenFile> {
  const text = templateFileText(template.raw);
  const now = saved.made === textFingerprint(text) ? null : await vault.read(saved.path);
  if (now === null) return saved;
  const next = textFingerprint(now) === saved.written ? text : withNewFields(now, template.template);
  if (next === null || next === now) return saved;
  await vault.replace(saved.path, next);
  return { ...saved, made: textFingerprint(text), written: next === text ? textFingerprint(text) : saved.written };
}

/**
 * A template file the notes name (`of`): one an earlier save wrote, else written now where it is made and `named` by a
 * note, under a name no file there has by now; written again where the user deleted it, since notes name it by its id.
 */
export async function templateFile(vault: NoteVault, { template, made, own }: BookTemplate, of: FileOf, saved: WrittenFile | undefined, named: boolean): Promise<WrittenFile | null> {
  const there = saved?.templateId === undefined ? null : saved;
  const gone = there !== null && own && named && (await vault.read(there.path)) === null;
  if (there && !gone) return own && named ? templateNow(vault, { template, made }, there) : there;
  if (!made || !named) return null;
  const text = templateFileText(template.raw);
  const name = freeName(template.name, new Set(vault.fileNames(TEMPLATE_FOLDER, TEMPLATE_EXTENSION).map((each) => each.toLowerCase())));
  await writeTemplateFile(vault, name, text);
  const path = pathIn(TEMPLATE_FOLDER, `${name}.${TEMPLATE_EXTENSION}`);
  return { of, path, written: textFingerprint(text), made: textFingerprint(text), templateId: template.id };
}
