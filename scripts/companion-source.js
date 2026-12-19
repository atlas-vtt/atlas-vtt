#!/usr/bin/env node
/**
 * Assembles the self-contained source tree of the Atlas Statblock Importer that a release
 * publishes to its own repository, and with --verify proves that it builds there alone.
 *
 *   node scripts/companion-source.js --out <dir> [--version x.y.z] [--verify]
 *     [--assets <dir>] [--notes <file>] [--require-notes] [--keep-work]
 *
 * --out            where the tree is written (emptied first; keep it outside the repository)
 * --version        the version being released; manifest.json and versions.json must agree
 * --verify         clean clone, npm ci, typecheck, build, MuPDF check, directory-review lint,
 *                  and a byte comparison of the built files with the in-repository build
 * --assets         copy the verified main.js, manifest.json and styles.css here (needs --verify)
 * --notes          write the changelog section of this version here
 * --require-notes  fail when CHANGELOG.md has no section for the version
 * --keep-work      keep the scratch folder of the reference build and the clean clone
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { assembleTree } = require('./companion-source/assemble');
const { releaseNotes, versionProblems } = require('./companion-source/texts');
const { verifyTree, ASSETS } = require('./companion-source/verify');

const REPO_ROOT = path.resolve(__dirname, '..');
const PACKAGE_DIR = 'plugins/statblock-importer';
const ATLAS_REPOSITORY = 'https://github.com/atlas-vtt/atlas-vtt';
const TREE_REPOSITORY = 'https://github.com/atlas-vtt/atlas-statblock-importer';

function parseArgs(argv) {
  const options = { verify: false, requireNotes: false, keepWork: false };
  const valued = { '--out': 'out', '--version': 'version', '--assets': 'assets', '--notes': 'notes' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--verify') options.verify = true;
    else if (arg === '--require-notes') options.requireNotes = true;
    else if (arg === '--keep-work') options.keepWork = true;
    else if (valued[arg] && argv[i + 1]) options[valued[arg]] = argv[++i];
    else throw new Error(`Unknown or incomplete argument ${arg}. See the comment at the top of scripts/companion-source.js.`);
  }
  if (!options.out) throw new Error('--out is required.');
  if (options.assets && !options.verify) throw new Error('--assets needs --verify: only verified files are release assets.');
  return options;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function fail(lines) {
  for (const line of lines) console.error(`  ${line}`);
  process.exitCode = 1;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const packageRoot = path.join(REPO_ROOT, PACKAGE_DIR);
  const outDir = path.resolve(options.out);
  if (!path.relative(REPO_ROOT, outDir).startsWith('..')) throw new Error('--out must lie outside the Atlas repository, or the repository lint would scan the tree.');

  const manifest = readJson(path.join(packageRoot, 'manifest.json'));
  const versionIssues = versionProblems(manifest, readJson(path.join(packageRoot, 'versions.json')), options.version ?? null);
  if (versionIssues.length) return fail(['Version:', ...versionIssues]);

  const changelogPath = path.join(packageRoot, 'CHANGELOG.md');
  const notes = fs.existsSync(changelogPath) ? releaseNotes(fs.readFileSync(changelogPath, 'utf8'), manifest.version) : null;
  if (!notes && options.requireNotes) return fail([`CHANGELOG.md has no section "## ${manifest.version}".`]);
  if (options.notes) fs.writeFileSync(path.resolve(options.notes), `${notes ?? `Atlas Statblock Importer ${manifest.version}`}\n`);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-importer-release-'));
  const referenceDir = path.join(workDir, 'reference');
  try {
    const tree = await assembleTree({
      repoRoot: REPO_ROOT, packageDir: PACKAGE_DIR, outDir, referenceDir,
      atlasRepositoryUrl: ATLAS_REPOSITORY, treeRepositoryUrl: TREE_REPOSITORY,
    });
    console.log(`Tree: ${outDir}`);
    console.log(`  ${tree.files} files, ${tree.atlasFiles.length} from Atlas at ${tree.commit}${tree.dirty ? ' (with uncommitted changes)' : ''}`);
    console.log(`  imports rewritten in ${tree.changedFiles.length} files; packages added: ${Object.keys(tree.additions).join(', ') || 'none'}`);
    console.log(`  bundled packages: ${[...tree.bundled].map(([name, version]) => `${name}@${version}`).join(', ')}`);
    console.log(`  MuPDF ${tree.mupdf.mupdfVersion}, wasm SHA-256 ${tree.mupdf.wasmSha256}`);
    if (tree.problems.length) return fail(['Tree:', ...tree.problems]);
    if (!options.verify) return undefined;

    const result = verifyTree({ treeDir: outDir, workDir, referenceDir, atlasRoot: REPO_ROOT });
    console.log(`Clean clone: ${result.clone}`);
    console.log(`  directory-review lint: ${result.scan.files} files, ${result.scan.findings.length} finding(s), ${result.scan.fatal.length} fatal`);
    for (const finding of result.scan.findings.slice(0, 20)) console.log(`    ${finding}`);
    for (const name of ASSETS) console.log(`  ${name}: ${result.assets[name].bytes} bytes, SHA-256 ${result.assets[name].sha256}`);
    const problems = [
      ...result.scan.fatal.map((message) => `fatal lint: ${message}`),
      ...result.unlinted.map((file) => `not linted (outside every tsconfig?): ${file}`),
      ...Object.entries(result.differences).map(([name, d]) => `${name} differs from the in-repository build at byte ${d.offset} (sizes ${d.sizes.join(' / ')}):\n      reference ${d.reference}\n      tree      ${d.tree}`),
    ];
    if (problems.length) return fail(['Verification:', ...problems]);
    console.log('  built files are byte-identical to the in-repository build');
    if (options.assets) {
      fs.mkdirSync(path.resolve(options.assets), { recursive: true });
      for (const name of ASSETS) fs.copyFileSync(path.join(result.clone, 'dist', name), path.join(path.resolve(options.assets), name));
    }
    return undefined;
  } finally {
    if (options.keepWork) console.log(`Scratch folder kept: ${workDir}`);
    else fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
