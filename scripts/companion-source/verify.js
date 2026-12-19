/**
 * Proves the assembled tree stands alone: it is committed to a scratch git repository, cloned,
 * installed from its own lockfile, typechecked, built and linted the way Obsidian's directory
 * review lints a repository, and its build is compared byte for byte with the reference build.
 */
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ASSETS = ['main.js', 'manifest.json', 'styles.css'];

function run(command, args, cwd, { capture = false } = {}) {
  // NODE_ENV=production would make npm ci leave out the build tools.
  const env = { ...process.env };
  delete env.NODE_ENV;
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    maxBuffer: 256 * 1024 * 1024,
    shell: process.platform === 'win32',
    env,
  });
  if (result.error) throw result.error;
  if (!capture && result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed in ${cwd} (exit ${result.status}).`);
  return result;
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

/** Where two buffers first differ, with a little context, or null when they are equal. */
function firstDifference(a, b) {
  if (a.equals(b)) return null;
  const length = Math.min(a.length, b.length);
  let at = 0;
  while (at < length && a[at] === b[at]) at += 1;
  const context = (buffer) => JSON.stringify(buffer.subarray(Math.max(0, at - 60), at + 60).toString('utf8'));
  return { offset: at, sizes: [a.length, b.length], reference: context(a), tree: context(b) };
}

/** Commits the tree to a scratch repository and clones it, so only committed files take part. */
function cleanClone(treeDir, workDir) {
  const source = path.join(workDir, 'source');
  const clone = path.join(fs.realpathSync(workDir), 'clone');
  fs.cpSync(treeDir, source, { recursive: true });
  const git = (args, cwd) => run('git', args, cwd, { capture: true });
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=Atlas release check', '-c', 'user.email=release-check@invalid', 'commit', '-q', '-m', 'Source tree']]) {
    const result = git(args, source);
    if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`);
  }
  const cloned = git(['clone', '-q', '--no-local', source, clone], workDir);
  if (cloned.status !== 0) throw new Error(`git clone failed: ${cloned.stderr}`);
  return clone;
}

/** Lints the clone with Atlas's copy of the directory review's setup; returns counts and fatal messages. */
function scanLint(clone, atlasRoot) {
  const eslint = path.join(atlasRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'eslint.cmd' : 'eslint');
  const result = run(eslint, ['--no-config-lookup', '--config', path.join(atlasRoot, 'eslint.scanner.mjs'), '--format', 'json', '.'], clone, { capture: true });
  if (!result.stdout.trim().startsWith('[')) throw new Error(`The scan produced no report: ${result.stderr}`);
  const report = JSON.parse(result.stdout);
  const fatal = report.flatMap((file) => file.messages.filter((m) => m.fatal).map((m) => `${path.relative(clone, file.filePath)}: ${m.message}`));
  const findings = report.flatMap((file) => file.messages.filter((m) => !m.fatal).map((m) => `${path.relative(clone, file.filePath)}:${m.line} ${m.ruleId}: ${m.message}`));
  const linted = new Set(report.map((file) => path.relative(clone, file.filePath)));
  return { files: report.length, linted, fatal, findings };
}

/** Every TypeScript and JavaScript file the clone holds outside node_modules and dist. */
function sourceFiles(dir, base = dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full, base));
    else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name)) found.push(path.relative(base, full));
  }
  return found;
}

/**
 * Builds the tree in a clean clone under `workDir` and checks it. `referenceDir` holds the
 * companion's build from the Atlas repository.
 */
function verifyTree({ treeDir, workDir, referenceDir, atlasRoot }) {
  const clone = cleanClone(treeDir, workDir);
  run('npm', ['ci', '--no-audit', '--no-fund'], clone);
  run('npm', ['run', 'typecheck'], clone);
  run('npm', ['run', 'build'], clone);
  run('npm', ['run', 'verify:mupdf'], clone);

  const scan = scanLint(clone, atlasRoot);
  const unlinted = sourceFiles(clone).filter((file) => !scan.linted.has(file));
  const assets = {};
  const differences = {};
  for (const name of ASSETS) {
    const tree = fs.readFileSync(path.join(clone, 'dist', name));
    const reference = fs.readFileSync(path.join(referenceDir, name));
    assets[name] = { bytes: tree.length, sha256: sha256(tree) };
    const difference = firstDifference(reference, tree);
    if (difference) differences[name] = difference;
  }
  return { clone, scan, unlinted, assets, differences };
}

module.exports = { verifyTree, firstDifference, ASSETS };
