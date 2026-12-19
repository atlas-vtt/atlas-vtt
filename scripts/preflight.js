#!/usr/bin/env node
// Local approximation of the Obsidian community directory review.
// Errors mirror findings that block a listing, plus the build's own font licence checks;
// warnings mirror the scorecard.
// Run after a production build: `npm run build:ci && npm run preflight`.
// `--plugin <dir>` checks a companion plugin of this repository (its manifest, package.json and
// dist/) instead; the repository-level checks (README, LICENSE, lock file, tracked files) apply to
// the source tree it is released from, not to its folder here. Neither do the checks of Atlas's
// own bundle (`atlasOwn`): its fonts, its budget, its stylesheet's `atlas-` scope, its tablet load.

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { parseVersion } = require('./release-channel');
const { fontNoticeProblems, fontFaceCountProblems, scriptFontProblems } = require('./font-notices');
const { rootHasProblems } = require('./root-has');
const { hostModuleProblems, loadProblems } = require('./bundle-host');

const repository = path.resolve(__dirname, '..');
const pluginFlag = process.argv.indexOf('--plugin');
const pluginDir = pluginFlag >= 0 ? process.argv[pluginFlag + 1] : null;
const root = pluginDir ? path.resolve(repository, pluginDir) : repository;
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));
const errors = [];
const warnings = [];
const atlasOwn = !pluginDir;

// --- Manifest and versions -------------------------------------------------
const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const allowedKeys = ['id', 'name', 'version', 'minAppVersion', 'description', 'author', 'authorUrl', 'fundingUrl', 'isDesktopOnly', 'helpUrl'];

for (const key of ['id', 'name', 'version', 'minAppVersion', 'description', 'author', 'isDesktopOnly']) {
  if (manifest[key] === undefined || manifest[key] === '') errors.push(`manifest.${key} is missing or empty`);
}
for (const key of Object.keys(manifest)) {
  if (!allowedKeys.includes(key)) errors.push(`manifest.${key} is not a manifest field`);
  if (manifest[key] === '') errors.push(`manifest.${key} is an empty string; remove it`);
}
if (/obsidian/i.test(manifest.id) || /plugin$/i.test(manifest.id)) errors.push('manifest.id must not contain "obsidian" or end with "plugin"');
if (/obsidian/i.test(manifest.name)) errors.push('manifest.name must not contain "Obsidian"');
let channel = null;
try {
  channel = parseVersion(manifest.version).channel;
} catch {
  errors.push('manifest.version must be x.y.z (stable) or x.y.z-beta.N (beta channel)');
}
const description = manifest.description || '';
if (/obsidian/i.test(description)) errors.push('manifest.description must not contain "Obsidian"');
if (description.length > 250) errors.push('manifest.description is longer than 250 characters');
if (!description.endsWith('.')) errors.push('manifest.description must end with a period');
if (/\p{Extended_Pictographic}/u.test(description)) errors.push('manifest.description must not contain emoji');
if (pkg.version !== manifest.version) errors.push(`package.json version ${pkg.version} != manifest version ${manifest.version}`);
if (exists('versions.json')) {
  const versions = JSON.parse(read('versions.json'));
  // Beta versions stay out of versions.json; only stable releases are installable from the directory.
  if (channel === 'stable' && versions[manifest.version] !== manifest.minAppVersion) errors.push('versions.json does not map the current version to minAppVersion');
  if (channel === 'beta' && manifest.version in versions) errors.push('versions.json must not list beta versions');
}
if (!pkg.scripts || !pkg.scripts.build) errors.push('package.json needs a "build" script for build verification');

// --- Required files --------------------------------------------------------
if (!pluginDir) {
  for (const file of ['README.md', 'LICENSE', 'package-lock.json']) {
    if (!exists(file)) errors.push(`${file} is missing`);
  }
  if (exists('README.md') && /\[Add .* information\]/i.test(read('README.md'))) errors.push('README.md still contains placeholder text');
}

// --- Files the scanner would treat as plugin source -------------------------
// The scanner ignores these patterns and nothing else; project ESLint ignores are not honoured.
// Companion plugins under plugins/ keep the same layout (main.ts, src/) in their own folder.
const ignored = /(^|\/)(node_modules|dist|build|pkg|test-vault|\.obsidian|automation|tests?|__tests__|testUtils|e2e-tests|mocks|__mocks__|vite|scripts|docs|i18n|i18next|locales?|translations|l10n)\/|\.(test|tests|spec|specs)\.|\.(cjs|mjs|cts|mts)$/;
const tracked = pluginDir ? [] : execSync('git ls-files', { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
for (const file of tracked) {
  if (!/\.(ts|tsx|js|jsx)$/.test(file) || ignored.test(file)) continue;
  const local = file.replace(/^plugins\/[^/]+\//, '');
  if (local !== 'main.ts' && !local.startsWith('src/')) warnings.push(`${file} will be scanned as plugin source; move it under scripts/ or use .mjs/.cjs/.mts`);
}

// --- Built bundle ------------------------------------------------------------
if (!exists('dist/main.js')) {
  errors.push('dist/main.js is missing; run the production build first');
} else {
  const bundle = read('dist/main.js');
  const blocking = {
    'shell execution (child_process)': /child_process/,
    'eval()': /[^.\w]eval\(/,
    'runtime script-element creation': /\.createElement\(\s*["']script["']/,
    'source map': /sourceMappingURL=/,
    'absolute local path': /\/Users\/|[A-Z]:\\\\Users\\\\/,
  };
  const scorecard = {
    'Function constructor': /new Function\(/,
    'Node fs access': /require\(["']fs["']\)/,
    'innerHTML': /\.innerHTML\s*=/,
    'WebSocket': /new WebSocket\(/,
    'XMLHttpRequest': /new XMLHttpRequest\(/,
    'clipboard access': /navigator\.clipboard/,
    'localStorage': /localStorage\./,
  };
  for (const [label, pattern] of Object.entries(blocking)) if (pattern.test(bundle)) errors.push(`dist/main.js contains ${label}`);
  for (const [label, pattern] of Object.entries(scorecard)) if (pattern.test(bundle)) warnings.push(`dist/main.js contains ${label}`);
  if (atlasOwn) {
    for (const problem of scriptFontProblems(bundle)) errors.push(`dist/main.js ${problem}`);
    // Obsidian's mobile apps have no Node: the bundle names only Obsidian's modules and loads without Node's globals.
    for (const problem of [...hostModuleProblems(bundle), ...loadProblems(bundle)]) errors.push(`dist/main.js ${problem}`);
  }
  const hosts = [...new Set((bundle.match(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/gi) || []))]
    .filter((host) => !/w3\.org|reactjs\.org|react\.dev|github\.com|mozilla\.org|pixijs\.(com|download|io)|radix-ui\.com|lucide\.dev|fb\.me|feross\.org|howlerjs\.com|goldfirestudios\.com|motion\.dev|example\.com|bit\.ly|stuartk\.com|stuk\.github\.io/.test(host));
  if (hosts.length) warnings.push(`dist/main.js references hosts that must be disclosed in README: ${hosts.join(', ')}`);
}
if (exists('dist/styles.css')) {
  const css = read('dist/styles.css');
  const important = (css.match(/!important/g) || []).length;
  const has = (css.match(/:has\(/g) || []).length;
  if (important) warnings.push(`styles.css uses !important ${important} times`);
  if (has) warnings.push(`styles.css uses :has() ${has} times`);
  // styles.css is the only copy of the fonts users get, so it must carry their notice and hold only the fonts the list names.
  if (atlasOwn) for (const problem of [...fontNoticeProblems(css), ...fontFaceCountProblems(css)]) errors.push(`styles.css: ${problem}`);
  // main.scss wraps every file in .atlas-vtt-plugin, so a nested `[x] > &` compiles to `[x]>.atlas-vtt-plugin .y`, which never matches.
  const wrapped = [...new Set((css.match(/[^{},]*>\.atlas-vtt-plugin [^{,]*/g) ?? []).map((selector) => selector.split("\n").pop()?.trim() ?? selector))];
  if (wrapped.length) errors.push(`styles.css has selectors that put .atlas-vtt-plugin behind a child combinator, which never match (write the parent out instead of \`> &\`): ${wrapped.join(' | ')}`);
  // One such rule makes Chromium restyle the whole of Obsidian for every element that comes or goes.
  if (atlasOwn) for (const problem of rootHasProblems(css)) errors.push(`styles.css ${problem}`);
} else {
  errors.push('dist/styles.css is missing');
}

// --- Bundle size ---------------------------------------------------------------
const budgetFile = 'scripts/bundle-budget.json';
for (const [file, budget] of Object.entries(atlasOwn ? JSON.parse(read(budgetFile)) : {})) {
  const size = exists(file) ? fs.statSync(path.join(root, file)).size : 0;
  if (size > budget) errors.push(`${file} is ${size} bytes, budget ${budget} (${budgetFile}). Find what grew before raising the budget.`);
}

// --- Dungeon drawings ---------------------------------------------------------
// A dungeon furniture kind, terrain kind or cave part the generator would use but no painter draws
// yet waits in this list; nothing ships while one does.
const awaitingDrawings = 'tests/unit/dungeons/awaitingDrawings.json';
if (exists(awaitingDrawings)) {
  for (const [list, ids] of Object.entries(JSON.parse(read(awaitingDrawings)))) {
    if (Array.isArray(ids) && ids.length) errors.push(`${ids.length} dungeon ${list} drawings still awaited: ${ids.join(', ')}`);
  }
}

// --- Report ------------------------------------------------------------------
warnings.forEach((message) => console.warn(`warning  ${message}`));
errors.forEach((message) => console.error(`error    ${message}`));
console.log(`\n${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
