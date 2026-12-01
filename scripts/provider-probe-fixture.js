'use strict';
require('./temp-cleanup').trackTemp(module);
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function approveVersionProbes(root, definitions) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-provider-home-'));
  const env = { HOME: home, USERPROFILE: home, LOCALAPPDATA: home, XDG_STATE_HOME: home };
  const cli = path.resolve(__dirname, '../bin/leerness.js');
  for (const [id, bin, flag] of definitions) {
    const result = cp.spawnSync(process.execPath, [cli, 'provider', 'add', id, '--bin', bin,
      '--env-flag', flag, '--version-args=--version', '--path', root], {
      cwd: root, env: { ...process.env, ...env, LEERNESS_INTERNAL: '1', LEERNESS_OFFLINE: '1' },
      encoding: 'utf8', timeout: 30000, windowsHide: true,
    });
    assert.equal(result.status, 0, result.error?.message || result.stdout + result.stderr);
  }
  return env;
}
module.exports = { approveVersionProbes };
