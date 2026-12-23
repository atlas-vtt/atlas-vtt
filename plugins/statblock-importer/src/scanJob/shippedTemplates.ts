import { allBuiltInTemplates, builtInTemplate } from '../atlasModel/statblocks/library/builtInTemplates';
import type { BuiltInTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { BUILD_EXTRACTS } from '../plugin/extracts';

/**
 * Atlas's built-in templates as this build has them: none in a build that extracts no statblocks, which leaves the
 * templates and their licences out of its bundle. Such a build shows no statblock and writes back only what it read.
 */
export function shippedTemplates(): readonly BuiltInTemplate[] {
  return BUILD_EXTRACTS ? allBuiltInTemplates() : [];
}

/** The built-in template with this id, as this build has it. */
export function shippedTemplate(id: string): BuiltInTemplate | null {
  return BUILD_EXTRACTS ? builtInTemplate(id) : null;
}
