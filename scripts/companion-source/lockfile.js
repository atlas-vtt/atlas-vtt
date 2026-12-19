/**
 * Derives the companion's own `package-lock.json` from the Atlas workspace lockfile, so the
 * published tree installs exactly the versions Atlas's CI built and tested with. Pure.
 *
 * The workspace lockfile places packages for every workspace together. Starting at the companion's
 * package.json, this walks the dependencies the way Node resolves them (the workspace's own
 * `node_modules` first, then the repository's), keeps what is reached and moves the workspace's
 * own `node_modules` to the tree's root. The `dev`, `optional`, `devOptional` and `peer` flags
 * are computed anew, since a package Atlas needs only for development may ship in the companion.
 */

const FLAGS = ['dev', 'optional', 'devOptional', 'peer'];

function parentLocation(location) {
  const at = location.lastIndexOf('/node_modules/');
  return at < 0 ? '' : location.slice(0, at);
}

/** The lockfile location `name` resolves to from `from`, or null. */
function resolveLocation(packages, from, name) {
  let location = from;
  for (;;) {
    const candidate = `${location ? `${location}/` : ''}node_modules/${name}`;
    const entry = packages[candidate];
    if (entry && !entry.link) return candidate;
    if (!location) return null;
    location = parentLocation(location);
  }
}

/** Edges out of an entry: [name, kind] with kind prod, optional, peer or peerOptional. */
function edgesOf(entry) {
  const edges = [];
  for (const name of Object.keys(entry.dependencies ?? {})) edges.push([name, 'prod']);
  for (const name of Object.keys(entry.optionalDependencies ?? {})) edges.push([name, 'optional']);
  for (const name of Object.keys(entry.peerDependencies ?? {})) {
    edges.push([name, entry.peerDependenciesMeta?.[name]?.optional ? 'peerOptional' : 'peer']);
  }
  return edges;
}

function stateKey(location, bits) {
  return `${bits.dev ? 1 : 0}${bits.optional ? 1 : 0}${bits.peer ? 1 : 0}${location}`;
}

/**
 * Walks from the workspace and returns each reached location with the ways it was reached by.
 * An optional peer is never installed for its own sake, but npm counts the edge when its target
 * is in the tree anyway, so those edges are followed only into `present` (the first walk's result).
 */
function reach(packages, workspace, manifest, present = null) {
  const reached = new Map();
  const queue = [];
  const visit = (from, name, bits, required) => {
    const location = resolveLocation(packages, from, name);
    if (!location) {
      if (required) throw new Error(`The lockfile has no ${name} for ${from || 'the root'}. Run npm install in the Atlas repository.`);
      return;
    }
    const key = stateKey(location, bits);
    if (!reached.has(location)) reached.set(location, new Set());
    if (reached.get(location).has(key)) return;
    reached.get(location).add(key);
    queue.push([location, bits]);
  };
  const root = { dev: false, optional: false, peer: false };
  for (const name of Object.keys(manifest.dependencies ?? {})) visit(workspace, name, root, true);
  for (const name of Object.keys(manifest.devDependencies ?? {})) visit(workspace, name, { ...root, dev: true }, true);
  for (const name of Object.keys(manifest.optionalDependencies ?? {})) visit(workspace, name, { ...root, optional: true }, false);
  while (queue.length) {
    const [location, bits] = queue.shift();
    for (const [name, kind] of edgesOf(packages[location])) {
      if (kind === 'peerOptional') {
        const target = resolveLocation(packages, location, name);
        if (!present || !target || !present.has(target)) continue;
      }
      const optional = bits.optional || kind === 'optional' || kind === 'peerOptional';
      const next = { dev: bits.dev, optional, peer: bits.peer || kind === 'peer' || kind === 'peerOptional' };
      visit(location, name, next, kind === 'prod' || kind === 'peer');
    }
  }
  return reached;
}

/** npm's flags from the set of ways a location was reached. */
function flagsOf(keys) {
  const ways = [...keys].map((key) => ({ dev: key[0] === '1', optional: key[1] === '1', peer: key[2] === '1' }));
  const dev = ways.every((way) => way.dev);
  const optional = ways.every((way) => way.optional);
  const flags = {};
  if (dev) flags.dev = true;
  if (optional) flags.optional = true;
  if (!dev && !optional && ways.every((way) => way.dev || way.optional)) flags.devOptional = true;
  if (ways.every((way) => way.peer)) flags.peer = true;
  return flags;
}

function withoutFlags(entry) {
  const copy = { ...entry };
  for (const flag of FLAGS) delete copy[flag];
  return copy;
}

/**
 * The standalone lockfile for `manifest` (the tree's package.json), given the workspace lockfile
 * and the workspace's directory in it (`plugins/statblock-importer`).
 */
function standaloneLockfile(workspaceLock, workspace, manifest) {
  if (workspaceLock.lockfileVersion !== 3) throw new Error(`Expected lockfileVersion 3, found ${workspaceLock.lockfileVersion}.`);
  const packages = workspaceLock.packages;
  const reached = reach(packages, workspace, manifest, reach(packages, workspace, manifest));
  const placed = new Map();
  for (const [location, keys] of reached) {
    const prefix = `${workspace}/`;
    const target = location.startsWith(prefix) ? location.slice(prefix.length) : location;
    if (placed.has(target)) {
      throw new Error(`${placed.get(target)} and ${location} both land at ${target}; the companion needs a version Atlas hoists differently.`);
    }
    placed.set(target, location);
  }
  const rootEntry = { name: manifest.name, version: manifest.version, license: manifest.license };
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'engines']) {
    if (manifest[field] && Object.keys(manifest[field]).length) rootEntry[field] = manifest[field];
  }
  const out = { '': rootEntry };
  const targets = [...placed.keys()].sort((a, b) => a.localeCompare(b, 'en'));
  for (const target of targets) {
    const location = placed.get(target);
    const entry = withoutFlags(packages[location]);
    const flags = flagsOf(reached.get(location));
    out[target] = { ...entry, ...flags };
  }
  return { name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true, packages: out };
}

/** The version a lockfile installs at the root for `name`. */
function lockedVersion(lock, name) {
  const version = lock.packages[`node_modules/${name}`]?.version;
  if (!version) throw new Error(`The lockfile installs no ${name}.`);
  return version;
}

module.exports = { standaloneLockfile, resolveLocation, parentLocation, flagsOf, lockedVersion };
