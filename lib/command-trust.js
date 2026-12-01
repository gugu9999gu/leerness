'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { machineStateDir } = require('./machine-cache');

function assertOutside(root, directory) {
  const relative = path.relative(root, directory);
  if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('Command trust must be stored outside the project.');
  }
}

function location(root, kind, definition, create = false) {
  const realRoot = fs.realpathSync(root);
  const base = machineStateDir();
  if (!base) throw new Error('Machine state directory is unavailable.');
  const directory = path.join(base, 'command-trust');
  assertOutside(realRoot, directory);
  let ancestor = directory;
  while (true) {
    try { fs.lstatSync(ancestor); break; }
    catch (error) {
      if (error.code !== 'ENOENT' || path.dirname(ancestor) === ancestor) throw error;
      ancestor = path.dirname(ancestor);
    }
  }
  assertOutside(realRoot, path.resolve(fs.realpathSync(ancestor), path.relative(ancestor, directory)));
  if (create) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const realDirectory = fs.realpathSync(directory);
  assertOutside(realRoot, realDirectory);
  const rootStat = fs.statSync(realRoot, { bigint: true });
  const key = crypto.createHash('sha256').update(JSON.stringify([
    realRoot, String(rootStat.dev), String(rootStat.ino), kind, definition,
  ])).digest('hex');
  return { key, file: path.join(realDirectory, key + '.json') };
}

function trusted(root, kind, definition) {
  try {
    const { key, file } = location(root, kind, definition);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 256) return false;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value.version === 1 && value.key === key;
  } catch { return false; }
}

function grant(root, kind, definition) {
  if (trusted(root, kind, definition)) return;
  try {
    const { key, file } = location(root, kind, definition, true);
    fs.writeFileSync(file, JSON.stringify({ version: 1, key }) + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (!trusted(root, kind, definition)) {
      throw Object.assign(new Error('Could not save machine-local command approval.'), { code: 'E_COMMAND_TRUST', cause: error });
    }
  }
}

function requireTrusted(root, kind, definition) {
  if (!trusted(root, kind, definition)) {
    throw Object.assign(new Error('Repository-provided command is not approved on this machine. Confirm its exact command before running it.'), { code: 'E_COMMAND_UNTRUSTED' });
  }
}

module.exports = { trusted, grant, requireTrusted };
