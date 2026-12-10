import type { FieldValue, TemplateField } from '../../model/templateTypes';
import type { PaneEditController } from './paneEditContext';
import { fieldPatches } from './valuePatches';

/** Writes a changed Counters field against its latest value. */
export async function writeCounters(pane: PaneEditController, field: TemplateField, change: (value: FieldValue | undefined) => FieldValue | null): Promise<void> {
  const read = pane.readFresh(field);
  const next = change(read.value);
  if (next === null) return;
  await pane.write(field, fieldPatches(field.key, read, next), { base: read.value, mine: next });
}
