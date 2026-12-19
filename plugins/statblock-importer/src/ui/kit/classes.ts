/** The prefix of every class name the kit gives its elements, so they never meet Atlas's `atlas-` classes in the shared window. */
const CLASS_PREFIX = 'asi-';

/** `names` with the prefix, space-separated: `cls('select', 'open')` is "asi-select asi-open". */
export function cls(...names: string[]): string {
  return names.map((name) => `${CLASS_PREFIX}${name}`).join(' ');
}
