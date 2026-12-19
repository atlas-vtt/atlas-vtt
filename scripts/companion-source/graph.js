/**
 * Finds every file the companion's build and typecheck read, in the Atlas repository.
 *
 * - The Vite build graph: the companion's production build runs with a recorder plugin in the
 *   main build and in the worker build. It records every module Rollup parsed and every file a
 *   plugin watched (Sass reports its partials that way), and writes its output to a scratch
 *   folder: the reference build the tree's own build is compared with.
 * - The TypeScript graph: type-only imports leave no trace in the bundle, but the tree must still
 *   typecheck and lint, so the companion's tsconfig (without its tests) is loaded as a program.
 * - The package's own files, from git (tracked or new, not ignored), without its tests.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const ts = require('typescript');
const { packageNameOf, packageOfModulePath } = require('./paths');

const LEFT_OUT = ['tests/', 'dist/', 'release/', 'node_modules/'];
const STYLESHEET = /\.(scss|sass|css)$/;

function toPosix(file) {
  return file.replace(/\\/g, '/');
}

/** Repository-relative path of an absolute file, or null when it lies outside the repository. */
function repoRelative(repoRoot, file) {
  const relative = toPosix(path.relative(repoRoot, file));
  return relative.startsWith('../') || path.isAbsolute(relative) ? null : relative;
}

function recorder(name, seen) {
  return {
    name,
    moduleParsed(info) {
      seen.add(info.id);
    },
    buildEnd() {
      // Sass reports the partials it read as watched files; Vite also watches package.json files.
      for (const file of this.getWatchFiles()) if (STYLESHEET.test(file)) seen.add(file);
    },
  };
}

/** Runs the companion's production build into `outDir` and returns what it read. */
async function viteGraph({ repoRoot, packageDir, outDir }) {
  // The companion's own Vite, which may be older than Atlas's: the graph is that of its release build.
  const vite = require.resolve('vite', { paths: [path.join(repoRoot, packageDir)] });
  const { build } = await import(pathToFileURL(vite).href);
  const seen = new Set();
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({
      configFile: path.join(repoRoot, packageDir, 'vite.config.mts'),
      logLevel: 'warn',
      build: { outDir, emptyOutDir: true },
      plugins: [
        {
          name: 'asi-source-graph-worker',
          config(config) {
            const workerPlugins = config.worker?.plugins;
            if (typeof workerPlugins !== 'function') throw new Error('vite.config.mts: worker.plugins is no longer a function; update graph.js.');
            config.worker.plugins = () => [...workerPlugins(), recorder('asi-source-graph-worker-recorder', seen)];
          },
        },
        recorder('asi-source-graph-recorder', seen),
      ],
    });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
  const files = new Set();
  const bundled = new Map();
  for (const id of seen) {
    if (id.startsWith('\0') || !path.isAbsolute(id.split('?')[0])) continue;
    const file = id.split('?')[0];
    const owner = packageOfModulePath(file);
    if (owner) {
      const { version } = JSON.parse(fs.readFileSync(path.join(owner.root, 'package.json'), 'utf8'));
      bundled.set(owner.name, version);
      continue;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
    const relative = repoRelative(repoRoot, file);
    if (!relative) throw new Error(`The build read ${file}, outside the repository.`);
    files.add(relative);
  }
  return { files, bundled };
}

/** Every repository file the companion's TypeScript program loads, tests left out. */
function typeGraph({ repoRoot, packageDir }) {
  const configPath = path.join(repoRoot, packageDir, 'tsconfig.json');
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (diagnostic) => { throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')); } };
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, host);
  const testsDir = `${toPosix(path.join(repoRoot, packageDir, 'tests'))}/`;
  const rootNames = parsed.fileNames.filter((file) => !toPosix(file).startsWith(testsDir));
  const program = ts.createProgram(rootNames, parsed.options);
  const files = new Set();
  for (const source of program.getSourceFiles()) {
    if (program.isSourceFileDefaultLibrary(source) || source.fileName.includes('/node_modules/')) continue;
    const relative = repoRelative(repoRoot, source.fileName);
    if (!relative) throw new Error(`The typecheck reads ${source.fileName}, outside the repository.`);
    files.add(relative);
  }
  return files;
}

/** The package's own files from git, tests and outputs left out. */
function packageFiles({ repoRoot, packageDir }) {
  const output = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', packageDir], { cwd: repoRoot, encoding: 'utf8' });
  const prefix = `${packageDir}/`;
  return new Set(output.split('\0').filter(Boolean).filter((file) => {
    const inside = file.slice(prefix.length);
    return fs.existsSync(path.join(repoRoot, file)) && !LEFT_OUT.some((dir) => inside.startsWith(dir));
  }));
}

/** Bare package names a source file imports (externals and Node built-ins left out). */
function importedPackages(text) {
  const names = new Set();
  for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
    const name = packageNameOf(fileName);
    if (name) names.add(name);
  }
  return names;
}

module.exports = { viteGraph, typeGraph, packageFiles, importedPackages, repoRelative };
