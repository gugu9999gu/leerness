'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnNpmSync } = require('../lib/npm-process');
const root = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const r = spawnNpmSync(['pack', '--dry-run', '--json', '--ignore-scripts'], {
  cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024,
});
assert.equal(r.status, 0, r.stderr || String(r.error));
const [pack] = JSON.parse(r.stdout);
const files = new Set(pack.files.map(f => f.path));
const scripts = [...files].filter(f => f.startsWith('scripts/')).sort();
assert.deepEqual(scripts, pkg.files.filter(f => f.startsWith('scripts/')).sort());
assert.ok(scripts.length > 0 && scripts.length < 30, 'explicit installed diagnostic resources');
assert.ok(pack.unpackedSize < 8 * 1024 * 1024, `unpacked bytes: ${pack.unpackedSize}`);
for (const file of ['bin/leerness.js', 'lib/mcp-tools.js', 'docs/clean-room-evaluations.md',
  'scripts/brief-text-probe.js', 'scripts/session-close-text-probe.js', 'scripts/lock-probe.js',
  'scripts/lint.js', 'scripts/e2e-core.js', 'scripts/e2e-command-surface.js', 'scripts/temp-cleanup.js']) {
  assert.ok(files.has(file), `missing installed resource: ${file}`);
}
for (const file of ['scripts/e2e.js', 'scripts/ci-shard.js', 'scripts/release-bump.js',
  'scripts/ui-review-publication-probe.js', 'scripts/package-contents-probe.js']) {
  assert.equal(files.has(file), false, `development resource shipped: ${file}`);
}
assert.equal([...files].some(f => f.startsWith('.leerness/') || f.startsWith('.git/')), false);
console.log(`PASS package contents: ${pack.entryCount} files, ${pack.unpackedSize} unpacked bytes, ${pack.size} packed bytes, ${scripts.length} diagnostic scripts`);
