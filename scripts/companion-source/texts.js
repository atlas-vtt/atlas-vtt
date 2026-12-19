/**
 * The generated files of the companion's source tree and the checks on its hand-written ones.
 * Pure: every function takes the parsed inputs and returns text, objects or a list of problems.
 */

const TREE_SCRIPTS = {
  build: 'cross-env NODE_ENV=production vite build --config vite.config.mts',
  'build:dev': 'cross-env NODE_ENV=development vite build --config vite.config.mts',
  typecheck: 'tsc --noEmit -p tsconfig.json',
  'verify:mupdf': 'node scripts/verify-mupdf.js dist/main.js',
};

/** The tree's scripts, whose `build` builds what the release ships: without statblock extraction where `extracts` is false. */
function treeScripts(extracts) {
  return extracts ? TREE_SCRIPTS : { ...TREE_SCRIPTS, build: 'cross-env NODE_ENV=production ASI_EXTRACTS=off vite build --config vite.config.mts' };
}

function sortedObject(object) {
  return Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b, 'en')));
}

/**
 * The tree's package.json: the companion's own, versioned like its manifest, with the packages
 * that copied Atlas files or the TypeScript config need (`additions`: name → { spec, dev }), and
 * a build of the plugin that extracts statblocks or not (`extracts`), as the release was built.
 */
function standalonePackageJson(companion, manifest, additions, repositoryUrl, extracts = true) {
  const dependencies = { ...(companion.dependencies ?? {}) };
  const devDependencies = { ...(companion.devDependencies ?? {}) };
  for (const [name, { spec, dev }] of Object.entries(additions)) {
    if (dependencies[name] || devDependencies[name]) continue;
    (dev ? devDependencies : dependencies)[name] = spec;
  }
  return {
    name: companion.name,
    version: manifest.version,
    private: true,
    description: companion.description,
    author: companion.author,
    license: companion.license,
    repository: { type: 'git', url: repositoryUrl },
    scripts: treeScripts(extracts),
    dependencies: sortedObject(dependencies),
    devDependencies: sortedObject(devDependencies),
    engines: { node: '>=22' },
  };
}

/**
 * The tree's tsconfig.json: Atlas's compiler options under the companion's, without `extends`,
 * covering every TypeScript and JavaScript file the tree holds (the directory review lints
 * them all with type information). Atlas's `paths` stay out: they point to files of Atlas's own
 * (slim declarations under scripts/types/) that the tree does not hold.
 */
function standaloneTsconfig(atlasConfig, companionConfig, atlasDir) {
  const { paths: _atlasPaths, ...atlasOptions } = atlasConfig.compilerOptions ?? {};
  const compilerOptions = { ...atlasOptions, ...companionConfig.compilerOptions };
  if (compilerOptions.paths?.['src/*']) compilerOptions.paths = { ...compilerOptions.paths, 'src/*': [`${atlasDir}/src/*`] };
  const own = (companionConfig.include ?? []).filter((pattern) => !pattern.startsWith('tests/'));
  const include = [...own, `${atlasDir}/**/*.ts`, `${atlasDir}/**/*.tsx`, `${atlasDir}/**/*.mts`, 'scripts/**/*.js'];
  return { compilerOptions, include };
}

/** `ATLAS_SOURCES.md`: which Atlas files the tree holds, from which commit, and what changed. */
function atlasSourcesMarkdown({ commit, repositoryUrl, atlasFiles, changedFiles }) {
  const lines = [
    '# Atlas sources',
    '',
    `The importer is developed in the Atlas VTT repository (${repositoryUrl}), in \`plugins/statblock-importer/\`. It compiles in some of Atlas's own modules, and its build reuses Atlas's styles and one of Atlas's Vite plugins. Those files are copied here under \`atlas/\`, at the paths they have in Atlas VTT, from commit \`${commit}\`:`,
    '',
    `${repositoryUrl}/tree/${commit}`,
    '',
    'The copies are byte for byte the files of that commit. Only the importer\'s own imports of them were changed, from paths into the Atlas repository to paths into `atlas/`; those files are listed at the end.',
    '',
    '## Files',
    '',
    '| Path | SHA-256 |',
    '|---|---|',
    ...atlasFiles.map(({ path, sha256 }) => `| \`${path}\` | \`${sha256}\` |`),
  ];
  if (changedFiles.length) {
    lines.push('', '## Changed imports', '');
    for (const { path, changes } of changedFiles) {
      lines.push(`- \`${path}\``);
      for (const { from, to } of changes) lines.push(`  - \`${from}\` → \`${to}\``);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** What the README must say about MuPDF so the inlined wasm reads as what it is. */
function readmeProblems(readme, { mupdfVersion, wasmSha256 }) {
  const problems = [];
  if (!readme.includes(`MuPDF ${mupdfVersion}`)) problems.push(`README.md does not name MuPDF ${mupdfVersion}.`);
  if (!readme.includes(wasmSha256)) problems.push(`README.md does not give the wasm's SHA-256 ${wasmSha256}.`);
  if (!readme.includes('vite/mupdfBundle.mts')) problems.push('README.md does not name vite/mupdfBundle.mts, the script that inlines the wasm.');
  return problems;
}

/** Bundled packages without a `### name@version` section in the third-party notices. */
function missingNotices(notices, bundled) {
  const headings = new Set(notices.split('\n').filter((line) => line.startsWith('### ')).map((line) => line.slice(4).trim()));
  return bundled.filter(({ name, version }) => !headings.has(`${name}@${version}`)).map(({ name, version }) => `${name}@${version}`);
}

/** The body of the changelog section `## <version>`, or null. */
function releaseNotes(changelog, version) {
  const lines = changelog.split('\n');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = lines.findIndex((line) => new RegExp(`^## \\[?v?${escaped}\\]?(\\s|$)`).test(line));
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
  return body || null;
}

/** Problems with the manifest and versions.json for a release of `version` (null: any version). */
function versionProblems(manifest, versions, version) {
  const problems = [];
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) problems.push(`manifest.json version ${manifest.version} is not x.y.z (Obsidian takes no pre-release tags).`);
  if (version !== null && manifest.version !== version) problems.push(`manifest.json is at ${manifest.version}, not ${version}.`);
  if (versions[manifest.version] !== manifest.minAppVersion) {
    problems.push(`versions.json must map ${manifest.version} to ${manifest.minAppVersion} (minAppVersion).`);
  }
  if (manifest.id !== 'atlas-statblock-importer') problems.push(`manifest.json id is ${manifest.id}.`);
  if (manifest.isDesktopOnly !== true) problems.push('manifest.json must set isDesktopOnly, as Atlas VTT does.');
  return problems;
}

module.exports = {
  TREE_SCRIPTS,
  standalonePackageJson,
  standaloneTsconfig,
  atlasSourcesMarkdown,
  readmeProblems,
  missingNotices,
  releaseNotes,
  versionProblems,
};
