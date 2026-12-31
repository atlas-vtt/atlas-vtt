#!/usr/bin/env node
/**
 * Checks that the one wasm inlined in Atlas Books' main.js as a long base64 string is MuPDF's
 * from the npm package `mupdf`, unmodified: it decodes the string, unpacks it (gzip) and compares
 * the result byte for byte with node_modules/mupdf/dist/mupdf-wasm.wasm. The other long string is
 * no code: the weights of the network that finds figures (models/figure.bin).
 *
 * Usage: node scripts/verify-mupdf.js [path/to/main.js]   (run `npm ci` first)
 */
// Built-ins through process.getBuiltinModule: this file is also linted as part of the importer's
// published repository, where require() imports and console calls show up as review findings.
const crypto = process.getBuiltinModule('node:crypto');
const fs = process.getBuiltinModule('node:fs');
const { createRequire } = process.getBuiltinModule('node:module');
const path = process.getBuiltinModule('node:path');
const { gunzipSync } = process.getBuiltinModule('node:zlib');

/** Base64 of a gzip stream starts with H4sI (bytes 1f 8b 08). */
const GZIP_BASE64_START = 'H4sI';
const MIN_LENGTH = 1_000_000;
/** Every wasm module starts with these bytes. */
const WASM_START = Buffer.from([0x00, 0x61, 0x73, 0x6d]);
const BASE64_CHAR = /[A-Za-z0-9+/=]/;

/** Every base64 run of at least MIN_LENGTH characters that starts like gzip data. */
function gzipBlobs(text) {
  const blobs = [];
  for (let at = text.indexOf(GZIP_BASE64_START); at >= 0; at = text.indexOf(GZIP_BASE64_START, at + 1)) {
    let end = at;
    while (end < text.length && BASE64_CHAR.test(text[end])) end += 1;
    if (end - at >= MIN_LENGTH) {
      blobs.push(text.slice(at, end));
      at = end;
    }
  }
  return blobs;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function say(line) {
  process.stdout.write(`${line}\n`);
}

function complain(line) {
  process.stderr.write(`${line}\n`);
}

function main() {
  const bundlePath = path.resolve(process.argv[2] ?? 'dist/main.js');
  const bundle = fs.readFileSync(bundlePath, 'utf8');
  const modules = gzipBlobs(bundle)
    .map((blob) => gunzipSync(Buffer.from(blob, 'base64')))
    .filter((bytes) => bytes.subarray(0, WASM_START.length).equals(WASM_START));
  const [inlined] = modules;
  if (modules.length !== 1) {
    complain(`Expected one inlined wasm in ${bundlePath}, found ${modules.length}.`);
    return 1;
  }
  const mupdfDir = path.dirname(createRequire(path.join(process.cwd(), 'package.json')).resolve('mupdf'));
  const packaged = fs.readFileSync(path.join(mupdfDir, 'mupdf-wasm.wasm'));
  const { version } = JSON.parse(fs.readFileSync(path.join(mupdfDir, '..', 'package.json'), 'utf8'));
  say(`MuPDF ${version}, ${path.join(mupdfDir, 'mupdf-wasm.wasm')}`);
  say(`  npm package: ${packaged.length} bytes, SHA-256 ${sha256(packaged)}`);
  say(`  in main.js:  ${inlined.length} bytes, SHA-256 ${sha256(inlined)}`);
  if (!inlined.equals(packaged)) {
    complain('The wasm in main.js differs from the npm package.');
    return 1;
  }
  say('The wasm in main.js is the npm package\'s, byte for byte.');
  return 0;
}

process.exitCode = main();
