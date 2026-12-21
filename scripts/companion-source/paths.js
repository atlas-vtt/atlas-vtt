/**
 * Where a file of the Atlas repository lands in the companion's published source tree, and how
 * its relative imports change on the way. Pure: works on repository-relative POSIX paths only.
 *
 * The tree's root is the companion package (`plugins/statblock-importer/`); every other file of
 * the repository it needs lands under `atlas/` at its repository path.
 */
const path = require('path');

const ATLAS_DIR = 'atlas';

/** The tree path of a repository path. */
function treePathOf(repoPath, packageDir) {
  if (repoPath === packageDir) return '';
  const prefix = `${packageDir}/`;
  return repoPath.startsWith(prefix) ? repoPath.slice(prefix.length) : `${ATLAS_DIR}/${repoPath}`;
}

function isRelativeSpecifier(specifier) {
  return specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../');
}

function splitQuery(specifier) {
  const at = specifier.indexOf('?');
  return at < 0 ? [specifier, ''] : [specifier.slice(0, at), specifier.slice(at)];
}

function asRelative(from, to) {
  const relative = path.posix.relative(from, to);
  if (relative === '') return '.';
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/**
 * The specifier `fromRepoPath` must use in the tree to reach what `specifier` reaches in the
 * repository. Bare specifiers and imports that stay on their side of the package edge come back
 * unchanged; one that leaves the repository throws.
 */
function relocateSpecifier(specifier, fromRepoPath, packageDir) {
  if (!isRelativeSpecifier(specifier)) return specifier;
  const [target, query] = splitQuery(specifier);
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(fromRepoPath), target));
  if (resolved === '..' || resolved.startsWith('../')) {
    throw new Error(`${fromRepoPath} imports ${specifier}, which lies outside the repository.`);
  }
  const trailingSlash = target.endsWith('/') ? '/' : '';
  const relocated = asRelative(path.posix.dirname(treePathOf(fromRepoPath, packageDir)), treePathOf(resolved, packageDir));
  return `${relocated}${trailingSlash}${query}`;
}

/** Where a reference's specifier text starts: `preProcessFile` puts `pos` on the opening quote. */
function specifierStart(text, reference) {
  const start = /['"`]/.test(text[reference.pos] ?? '') ? reference.pos + 1 : reference.pos;
  if (text.slice(start, start + reference.fileName.length) !== reference.fileName) {
    throw new Error(`Cannot find the specifier ${reference.fileName} at offset ${reference.pos}.`);
  }
  return start;
}

/**
 * Rewrites the import specifiers of one file. `references` are TypeScript's `preProcessFile`
 * results (`fileName` and `pos`).
 */
function rewriteSpecifiers(text, references, fromRepoPath, packageDir) {
  const changes = [];
  let result = text;
  const located = references.map((reference) => ({ start: specifierStart(text, reference), original: reference.fileName }));
  for (const { start, original } of located.sort((a, b) => b.start - a.start)) {
    const relocated = relocateSpecifier(original, fromRepoPath, packageDir);
    if (relocated === original) continue;
    result = `${result.slice(0, start)}${relocated}${result.slice(start + original.length)}`;
    changes.unshift({ from: original, to: relocated });
  }
  return { text: result, changes };
}

const ROOT_PATH_LITERAL = /path\.(join|resolve)\(root, '([^']+)'\)/g;

/** Relocate quoted Sass modules when the companion moves out of the workspace. */
function rewriteStylesheet(text, fromRepoPath, packageDir) {
  const changes = [];
  const result = text.replace(/(^[ \t]*@(?:use|forward|import)\s+)(['"])([^'"\n]+)\2/gm, (match, directive, quote, original) => {
    const relocated = relocateSpecifier(original, fromRepoPath, packageDir);
    if (relocated === original) return match;
    changes.push({ from: original, to: relocated });
    return `${directive}${quote}${relocated}${quote}`;
  });
  return { text: result, changes };
}

/**
 * Rewrites `path.join(root, '../../x')` in a build config at the package's root (`root` being the
 * package directory) where the literal leaves the package, so it names the copy under `atlas/`.
 */
function rewriteRootPaths(text, packageDir) {
  const changes = [];
  const result = text.replace(ROOT_PATH_LITERAL, (match, fn, literal) => {
    if (!isRelativeSpecifier(literal)) return match;
    const resolved = path.posix.normalize(path.posix.join(packageDir, literal));
    const relocated = treePathOf(resolved, packageDir);
    if (relocated === path.posix.normalize(literal)) return match;
    changes.push({ from: literal, to: relocated });
    return `path.${fn}(root, '${relocated}')`;
  });
  return { text: result, changes };
}

/** The package a bare specifier names (`@scope/name/sub` → `@scope/name`), or null. */
function packageNameOf(specifier) {
  if (isRelativeSpecifier(specifier) || specifier.startsWith('src/') || specifier.startsWith('/') || /^[a-z]+:/.test(specifier)) return null;
  const [bare] = splitQuery(specifier);
  const parts = bare.split('/');
  return bare.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0] ?? null;
}

/** The package a file inside `node_modules` belongs to, from its absolute or relative path. */
function packageOfModulePath(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  const at = normalized.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const rest = normalized.slice(at + '/node_modules/'.length).split('/');
  const name = rest[0]?.startsWith('@') ? rest.slice(0, 2).join('/') : rest[0];
  return name ? { name, root: `${normalized.slice(0, at)}/node_modules/${name}` } : null;
}

module.exports = {
  ATLAS_DIR,
  treePathOf,
  isRelativeSpecifier,
  splitQuery,
  relocateSpecifier,
  rewriteSpecifiers,
  rewriteStylesheet,
  rewriteRootPaths,
  packageNameOf,
  packageOfModulePath,
};
