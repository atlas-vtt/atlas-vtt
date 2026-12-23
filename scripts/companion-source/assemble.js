/**
 * Writes the companion's self-contained source tree: its own files at the root, the Atlas files
 * its build and typecheck read under `atlas/`, imports rewritten to match, and a package.json,
 * lockfile and tsconfig that need nothing outside the tree.
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const { builtinModules } = require('module');
const path = require('path');
const ts = require('typescript');
const { viteGraph, typeGraph, packageFiles, importedPackages } = require('./graph');
const { lockedVersion, standaloneLockfile } = require('./lockfile');
const { ATLAS_DIR, treePathOf, rewriteSpecifiers, rewriteRootPaths, rewriteStylesheet } = require('./paths');
const texts = require('./texts');

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const GENERATED = ['package.json', 'tsconfig.json'];
/** Files Obsidian's directory and the licence need at the tree's root. */
const REQUIRED = ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'manifest.json', 'versions.json'];
/** Imports the build leaves to Obsidian, or that need no package. */
const PROVIDED = new Set(['obsidian', 'electron', ...builtinModules]);

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** A tsconfig, which may hold comments and trailing commas. */
function readTsconfig(file) {
  const { config, error } = ts.readConfigFile(file, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  return config;
}

function writeFile(outDir, treePath, content) {
  const target = path.join(outDir, treePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

/** Rewrites one source file's imports for the tree; returns its content and the changes. */
function rewriteSource(repoPath, text, packageDir) {
  const { importedFiles, referencedFiles } = ts.preProcessFile(text, true, true);
  const rewritten = rewriteSpecifiers(text, [...importedFiles, ...referencedFiles], repoPath, packageDir);
  if (repoPath !== `${packageDir}/vite.config.mts`) return rewritten;
  const rooted = rewriteRootPaths(rewritten.text, packageDir);
  return { text: rooted.text, changes: [...rewritten.changes, ...rooted.changes] };
}

/** Packages the copied files or the compiler options need that the companion does not declare. */
function packageAdditions(sources, companion, atlasPackage, compilerOptions) {
  const declared = { ...companion.dependencies, ...companion.devDependencies };
  const atlasSpecs = { ...atlasPackage.devDependencies, ...atlasPackage.dependencies };
  const additions = {};
  const add = (name, dev, reason) => {
    if (declared[name] || PROVIDED.has(name) || (additions[name] && additions[name].dev <= dev)) return;
    if (!atlasSpecs[name]) throw new Error(`${reason} needs ${name}, which neither the companion nor Atlas declares.`);
    additions[name] = { spec: atlasSpecs[name], dev };
  };
  for (const { repoPath, text } of sources) {
    const dev = /\.mts$/.test(repoPath) || repoPath.includes('/vite/');
    for (const name of importedPackages(text)) add(name, dev, repoPath);
  }
  for (const type of compilerOptions.types ?? []) add(`@types/${type}`, true, 'tsconfig.json');
  return additions;
}

/**
 * Assembles the tree into `outDir` (emptied first) and runs the companion's reference build into
 * `referenceDir`. Returns what the release step needs to know.
 */
async function assembleTree({ repoRoot, packageDir, outDir, referenceDir, atlasRepositoryUrl, treeRepositoryUrl }) {
  const packageRoot = path.join(repoRoot, packageDir);
  const own = packageFiles({ repoRoot, packageDir });
  const built = await viteGraph({ repoRoot, packageDir, outDir: referenceDir });
  const typed = typeGraph({ repoRoot, packageDir });
  const files = [...new Set([...own, ...built.files, ...typed])]
    .filter((file) => !GENERATED.some((name) => file === `${packageDir}/${name}`))
    .sort();
  for (const file of files) {
    if (file.startsWith(`${packageDir}/tests/`)) throw new Error(`The build reads ${file}, a test file.`);
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const sources = [];
  const changedFiles = [];
  const atlasFiles = [];
  for (const repoPath of files) {
    const original = fs.readFileSync(path.join(repoRoot, repoPath));
    const treePath = treePathOf(repoPath, packageDir);
    let content = original;
    if (SOURCE.test(repoPath)) {
      const { text, changes } = rewriteSource(repoPath, original.toString('utf8'), packageDir);
      sources.push({ repoPath, text });
      if (changes.length) changedFiles.push({ path: treePath, changes });
      content = Buffer.from(text, 'utf8');
    }
    if (/\.(scss|sass|css)$/.test(repoPath)) {
      const { text, changes } = rewriteStylesheet(original.toString('utf8'), repoPath, packageDir);
      if (changes.length) changedFiles.push({ path: treePath, changes });
      content = Buffer.from(text, 'utf8');
    }
    writeFile(outDir, treePath, content);
    if (treePath.startsWith(`${ATLAS_DIR}/`)) atlasFiles.push({ path: treePath, sha256: sha256(content) });
  }
  const changedAtlas = changedFiles.filter((file) => file.path.startsWith(`${ATLAS_DIR}/`));
  if (changedAtlas.length) throw new Error(`Copied Atlas files would change: ${changedAtlas.map((file) => file.path).join(', ')}`);

  const atlasPackage = readJson(path.join(repoRoot, 'package.json'));
  const companion = readJson(path.join(packageRoot, 'package.json'));
  const manifest = readJson(path.join(packageRoot, 'manifest.json'));
  const tsconfig = texts.standaloneTsconfig(readTsconfig(path.join(repoRoot, 'tsconfig.json')), readTsconfig(path.join(packageRoot, 'tsconfig.json')), ATLAS_DIR);
  const additions = packageAdditions(sources, companion, atlasPackage, tsconfig.compilerOptions);
  // The tree builds what the reference build above built: `vite.config.mts` reads the same switch.
  const extracts = process.env.ASI_EXTRACTS !== 'off';
  const packageJson = texts.standalonePackageJson(companion, manifest, additions, `${treeRepositoryUrl}.git`, extracts);
  const workspaceLock = readJson(path.join(repoRoot, 'package-lock.json'));
  const lock = standaloneLockfile(workspaceLock, packageDir, packageJson);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--', ...files, 'package-lock.json'], { cwd: repoRoot, encoding: 'utf8' }).trim() !== '';

  writeFile(outDir, 'package.json', `${JSON.stringify(packageJson, null, 2)}\n`);
  writeFile(outDir, 'package-lock.json', `${JSON.stringify(lock, null, 2)}\n`);
  writeFile(outDir, 'tsconfig.json', `${JSON.stringify(tsconfig, null, 2)}\n`);
  writeFile(outDir, 'ATLAS_SOURCES.md', texts.atlasSourcesMarkdown({ commit, repositoryUrl: atlasRepositoryUrl, atlasFiles, changedFiles }));
  writeFile(outDir, '.gitignore', 'node_modules/\ndist/\n');
  writeFile(outDir, '.nvmrc', fs.readFileSync(path.join(repoRoot, '.nvmrc')));
  writeFile(outDir, 'scripts/verify-mupdf.js', fs.readFileSync(path.join(repoRoot, 'scripts', 'verify-mupdf.js')));

  // The companion's own MuPDF, wherever the workspace placed it.
  const mupdfDir = path.dirname(require.resolve('mupdf', { paths: [packageRoot] }));
  const wasm = fs.readFileSync(path.join(mupdfDir, 'mupdf-wasm.wasm'));
  const mupdf = { mupdfVersion: lockedVersion(lock, 'mupdf'), wasmSha256: sha256(wasm) };
  const problems = REQUIRED.filter((name) => !fs.existsSync(path.join(outDir, name))).map((name) => `${packageDir}/${name} is missing.`);
  if (!problems.length) {
    problems.push(...texts.readmeProblems(fs.readFileSync(path.join(outDir, 'README.md'), 'utf8'), mupdf));
    const bundled = [...built.bundled].map(([name, version]) => ({ name, version }));
    for (const missing of texts.missingNotices(fs.readFileSync(path.join(outDir, 'THIRD_PARTY_NOTICES.md'), 'utf8'), bundled)) {
      problems.push(`THIRD_PARTY_NOTICES.md has no section for ${missing}, which main.js bundles.`);
    }
    if (!fs.readFileSync(path.join(outDir, 'LICENSE')).equals(fs.readFileSync(path.join(repoRoot, 'LICENSE')))) problems.push('LICENSE differs from Atlas\'s AGPL-3.0 text.');
  }
  if (fs.existsSync(path.join(outDir, 'eslint-suppressions.json'))) problems.push('The tree must not hold eslint-suppressions.json at its root.');

  return { commit, dirty, files: files.length, atlasFiles, changedFiles, bundled: built.bundled, additions, mupdf, problems };
}

module.exports = { assembleTree, packageAdditions };
