'use strict';
require('./temp-cleanup').trackTemp(module);  
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const { createHash } = require('crypto');
if (!process.argv.includes('--worker')) {
  // Windows CI can spend over ten minutes on the sequential installation and
  // migration fixtures. Each command retains its own 90- or 120-second limit.
  const suiteTimeout = process.platform === 'win32' ? 1200000 : 600000;
  require('./temp-cleanup').runIsolatedWorker(__filename, 'leerness-install-text-', 'INSTALL_PROBE_ROOT', suiteTimeout);
  return;
}
const arena = process.env.INSTALL_PROBE_ROOT, cli = path.resolve(__dirname, '../bin/leerness.js');
const sample = '한글 English 日本語 中文 🐝 e\u0301 \uFFFD', authored = '# Authored ' + sample + '\r\n';
let sequence = 0, passed = 0, failed = 0;
const at = process.argv.indexOf('--match'), filter = at < 0 ? '' : process.argv[at + 1];
function test(name, fn) { if (filter && !name.includes(filter)) return;try { fn();passed++;console.log('PASS ' + name); } catch (e) { failed++;console.error('FAIL ' + name + ': ' + e.stack); } }
function state(file) { if (!fs.existsSync(file)) return null;const s = fs.statSync(file, { bigint: true });return { sha: createHash('sha256').update(fs.readFileSync(file)).digest('hex'), mtime: String(s.mtimeNs) }; }
function fixture(name, value = authored) {
  const dir = path.join(arena, (++sequence) + '-한글 project'), ws = path.join(dir, '.leerness');fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'HARNESS_VERSION'), require('../package.json').version);fs.writeFileSync(path.join(ws, 'LANGUAGE'), 'en');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'install-text-test', version: '1.0.0' }));
  const file = path.join(dir, name);if (value !== null) fs.writeFileSync(file, value);
  return { dir, ws, file };
}
const hook = path.join(arena, 'boundary-hook.cjs');
fs.writeFileSync(hook, String.raw`
const fs=require('fs'),cp=require('child_process'),path=require('path'),base=process.env.INSTALL_LIB,target=process.env.INSTALL_TARGET,mode=process.env.INSTALL_MODE;
const write=fs.writeFileSync.bind(fs),bytes=Buffer.from(process.env.INSTALL_WINNER,'base64');let fired=false;
if(mode==='reject-bulk-walk'){
  const list=fs.readdirSync.bind(fs);
  fs.readdirSync=function(p,...args){if(path.resolve(p)===target)throw Error('unexpected walk into raw evidence');return list(p,...args);};
}
const inject=p=>{if(!fired&&p===target){fired=true;write(p,bytes);}};
const io=require(path.join(base,'io')),read=io.read;
io.read=function(p){const result=read(p);if(mode==='after-capture')inject(p);return result;};
const mod=require(path.join(base,'managed-text')),capture=mod.captureTextEdit,publish=mod.publishTextEdit;let publications=0;
mod.captureTextEdit=function(p){if(mode==='before-capture')inject(p);const result=capture(p);if(mode==='after-capture')inject(p);return result;};
mod.publishTextEdit=function(s,p,t){if(p===target){publications++;if(mode==='copy-failure'&&publications===2)throw Error('injected config copy refusal');if(mode==='surrogate')t+='\uD800';if(mode==='oversize')t='a'.repeat(4*1024*1024+1);}return publish(s,p,t);};
const rename=fs.renameSync.bind(fs);fs.renameSync=function(a,b){if(mode==='archive-publication' && path.basename(a).startsWith('.building-') && /^leerness-(?:install|compact)-/.test(path.basename(b))) throw Error('injected archive publication failure');if(mode==='publication'&&a===target)inject(a);return rename(a,b);};
const open=fs.openSync.bind(fs);fs.openSync=function(p,flags,...rest){if(mode==='publication'&&p===target&&flags==='wx')inject(p);return open(p,flags,...rest);};
const spawn=cp.spawnSync.bind(cp);cp.spawnSync=function(a,b,o){if(o?.env?.LEERNESS_REPLACE_TO===target){if(mode==='publication')inject(target);return spawn(a,b,o);}return spawn(a,b,o);};
const link=fs.linkSync.bind(fs);fs.linkSync=function(a,b){if(mode==='publication')inject(b);return link(a,b);};
`);
const init = (f, env = false) => ['init', f.dir, '--yes', ...(env ? [] : ['--minimal']), '--no-setup-agents', '--no-mcp', '--no-auto-roadmap', '--no-official-skills', '--no-banner'];
const command = f => path.basename(f.file) === 'README.md' ? ['readme', 'sync', f.dir] : init(f, path.basename(f.file) === '.env' || path.basename(f.file) === '.env.example');
function call(f, args = command(f), opts = {}) {
  const r = cp.spawnSync(process.execPath, [...(opts.mode ? ['--require', hook] : []), cli, ...args], {
    cwd: f.dir, encoding: 'utf8', timeout: 90000, windowsHide: true,
    env: { ...process.env, LEERNESS_INTERNAL: '1', LEERNESS_OFFLINE: '1', LEERNESS_NO_AUTOCHCP: '1', LEERNESS_NO_STALE_CHECK: '1', LEERNESS_NO_PATH_CHECK: '1',
      INSTALL_LIB: path.resolve(__dirname, '../lib'), INSTALL_MODE: opts.mode || '', INSTALL_TARGET: opts.target || f.file, INSTALL_WINNER: Buffer.from('competing ' + sample).toString('base64') } });
  assert.ifError(r.error);return r;
}
const text = file => fs.readFileSync(file, 'utf8'), success = r => assert.strictEqual(r.status, 0, r.stdout + r.stderr);
function failure(r) { assert.notStrictEqual(r.status, 0, r.stdout + r.stderr);return r; }
function rejectUnchanged(f, args, opts) { const before = state(f.file), r = call(f, args, opts);assert.deepStrictEqual(state(f.file), before, 'original bytes and mtime must survive refusal');failure(r);return r; }
const targets = ['.gitignore', '.gitattributes', '.env.example', '.env', 'README.md', '.leerness/migration-report.md'];
const envFiles = ['.env.example', '.env'], written = targets.filter(name => !envFiles.includes(name));
const nonsecretEnv = 'LEERNESS_OLLAMA_MODEL=' + sample + '\n' + authored;
for (const name of targets.filter(name => name !== '.env.example')) test('rejects malformed ' + name, () => { rejectUnchanged(fixture(name, Buffer.concat([Buffer.from(authored), Buffer.from([0xff])]))); });
test('installer and migration leave owner environment files byte-identical', () => {
  const f = fixture('.env', '﻿LEERNESS_NPM_TOKEN=fixture-only\r\nAPP_FLAG=1\r\n' + authored), example = path.join(f.dir, '.env.example');
  fs.writeFileSync(example, Buffer.concat([Buffer.from('OWNER_ONLY=\n' + authored), Buffer.from([0xff])]));
  const before = [state(f.file), state(example)];
  success(call(f));success(call(f, ['migrate', f.dir, '--yes', '--no-setup-agents', '--no-mcp', '--no-auto-update', '--no-auto-roadmap', '--no-official-skills', '--no-enforce', '--no-banner']));
  assert.deepStrictEqual([state(f.file), state(example)], before);
});
test('rejects malformed env during skipped environment generation', () => {
  const f = fixture('.env', Buffer.concat([Buffer.from('LEERNESS_ENABLE_CODEX=0\n' + authored), Buffer.from([0xff])]));rejectUnchanged(f, [...init(f), '--no-env']);
});
test('migrate --no-env leaves the existing example untouched and does not create .env', () => {
  const f = fixture('.env.example', authored), env = path.join(f.dir, '.env');
  fs.writeFileSync(path.join(f.ws, 'HARNESS_VERSION'), '1.36.188\n');
  const before = state(f.file);
  const preview = call(f, ['migrate', f.dir, '--dry-run', '--no-env', '--no-setup-agents']);
  success(preview);assert.match(preview.stdout, /leerness migrate .* --no-env --yes/);
  assert.deepStrictEqual(state(f.file), before);
  success(call(f, ['migrate', f.dir, '--yes', '--no-env', '--no-setup-agents', '--no-mcp', '--no-auto-update', '--no-auto-roadmap', '--no-official-skills', '--no-enforce', '--no-banner']));
  assert.deepStrictEqual(state(f.file), before);
  assert.ok(!fs.existsSync(env), '.env must not be generated');
  assert.ok(fs.existsSync(path.join(f.dir, 'AGENTS.md')), 'the harness must still update');
});
for (const name of targets) test('preserves UTF-8 signature in ' + name, () => {
  const f = fixture(name, '\uFEFF' + authored);success(call(f));assert.ok(text(f.file).startsWith('\uFEFF'));if (!name.endsWith('migration-report.md')) assert.ok(text(f.file).includes(sample));
});
for (const name of targets.filter(name => name !== '.env.example')) test('rejects stale snapshot for ' + name, () => {
  const f = fixture(name, name === '.env' ? nonsecretEnv : authored);failure(call(f, undefined, { mode: 'after-capture' }));assert.strictEqual(text(f.file), 'competing ' + sample);
});
for (const name of ['.gitignore', '.env', 'README.md']) test('unchanged repeat preserves mtime for ' + name, () => {
  const f = fixture(name);success(call(f));const before = state(f.file);success(call(f));assert.deepStrictEqual(state(f.file), before);
});
test('nonsecret migration keeps other environment values and multilingual comments', () => {
  const f = fixture('.env', '\uFEFFLEERNESS_NPM_TOKEN=fixture-only\r\n' + nonsecretEnv);success(call(f));const result = text(f.file);assert.ok(result.startsWith('\uFEFFLEERNESS_NPM_TOKEN=fixture-only\r\n'));assert.strictEqual(result.split('LEERNESS_NPM_TOKEN=').length, 2);assert.ok(result.includes(sample));assert.ok(!result.includes('LEERNESS_OLLAMA_MODEL='));
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f.file).mode & 0o777, 0o600);
});
test('README synchronization preserves text outside managed section', () => {
  const f = fixture('README.md', authored + '\n<!-- leerness:project-readme:start -->\nold\n<!-- leerness:project-readme:end -->\nAfter ' + sample);success(call(f));assert.ok(text(f.file).includes(authored.trimEnd()));assert.ok(text(f.file).includes('After ' + sample));assert.ok(!text(f.file).includes('\nold\n'));
});
test('migration report still replaces the previous report and names backup actions', () => {
  const f = fixture('.leerness/migration-report.md', 'old report');success(call(f));assert.match(text(f.file), /# Leerness Migration Report[\s\S]*Backup:[\s\S]*File Actions/);assert.ok(!text(f.file).includes('old report'));
});
test('later installer failure reports earlier completed stages without rollback', () => {
  const f = fixture('README.md', Buffer.from([0xff])), r = rejectUnchanged(f, init(f));assert.ok(fs.existsSync(path.join(f.dir, 'AGENTS.md')));assert.ok(text(path.join(f.dir, '.gitignore')).includes('.env'));assert.match(r.stdout + r.stderr, /README.md[\s\S]*not rolled back/);
});
test('README refuses truncated and UTF-16 source data', () => { for (const bytes of [[0xe3, 0x81], [0xff, 0xfe, 0x61, 0]]) rejectUnchanged(fixture('README.md', Buffer.from(bytes))); });
test('oversized line source is refused', () => { rejectUnchanged(fixture('.gitignore', 'a'.repeat(4 * 1024 * 1024 + 1))); });
test('invalid or oversized generated text is refused', () => { for (const mode of ['surrogate', 'oversize']) rejectUnchanged(fixture('README.md'), undefined, { mode }); });
test('hard-linked README is refused without changing its alias', () => { const f = fixture('README.md'), alias = path.join(f.dir, 'alias');fs.linkSync(f.file, alias);const before = state(alias);rejectUnchanged(f);assert.deepStrictEqual(state(alias), before); });
test('re-running init and migrate keeps the permission mode and allow list the owner set', () => {
  const f = fixture('README.md', null);success(call(f, init(f, true)));
  const perm = path.join(f.ws, 'agent-permissions.json');
  success(call(f, ['permissions', 'set', 'extended', '--path', f.dir]));
  const owned = JSON.parse(text(perm));owned.shell.allowList.push('owner-tool');fs.writeFileSync(perm, JSON.stringify(owned, null, 2) + '\n');
  const before = state(perm);
  for (const args of [init(f, true), ['migrate', f.dir, '--yes', '--no-banner']]) success(call(f, args));
  assert.deepStrictEqual(state(perm), before, 'agent-permissions.json was rewritten: ' + text(perm));
});
test('fresh installer produces each selected file and no environment file', () => {
  const f = fixture('README.md', null);success(call(f, init(f, true)));for (const name of written) assert.ok(fs.statSync(path.join(f.dir, name)).isFile(), name);
  for (const name of envFiles) assert.ok(!fs.existsSync(path.join(f.dir, name)), name + ' must not be generated');
});
test('dry-run preserves malformed targets and the entire project tree', () => {
  const tree = dir => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map(e => [e.name, e.isDirectory() ? tree(path.join(dir, e.name)) : state(path.join(dir, e.name))]);
  const f = fixture('.env', Buffer.from([0xff]));for (const name of targets.filter(x => x !== '.env')) fs.writeFileSync(path.join(f.dir, name), Buffer.from([0xff]));const before = tree(f.dir);success(call(f, [...init(f, true), '--dry-run']));assert.deepStrictEqual(tree(f.dir), before);
});
test('config rejects malformed UTF-8 without losing source environment values', () => {
  const f = fixture('.leerness/leerness-config.json', Buffer.from([0xff])), env = path.join(f.dir, '.env');fs.writeFileSync(env, 'LEERNESS_OLLAMA_MODEL=' + sample + '\n');const before = state(env);rejectUnchanged(f);assert.deepStrictEqual(state(env), before);
});
test('config rejects invalid JSON without disclosing its contents', () => {
  const privateFixture = 'fixture-confidential-content';const f = fixture('.leerness/leerness-config.json', '{"broken": ' + privateFixture);const r = rejectUnchanged(f);assert.ok(!(r.stdout + r.stderr).includes(privateFixture));
});
test('config refuses non-object JSON instead of discarding existing settings', () => {
  for (const value of ['null', '[]', '"authored"']) rejectUnchanged(fixture('.leerness/leerness-config.json', value));
});
test('config signature and unknown Unicode values survive environment migration', () => {
  const f = fixture('.leerness/leerness-config.json', '\uFEFF' + JSON.stringify({ custom: sample })), env = path.join(f.dir, '.env');fs.writeFileSync(env, '\uFEFF' + authored + 'LEERNESS_OLLAMA_MODEL=' + sample + '\r\nUSER_VALUE=retained\r\n');success(call(f));
  const saved = text(f.file);assert.ok(saved.startsWith('\uFEFF'));const config = JSON.parse(saved.slice(1));assert.strictEqual(config.custom, sample);assert.strictEqual(config.LEERNESS_OLLAMA_MODEL, sample);assert.ok(text(env).startsWith('\uFEFF'));assert.ok(text(env).includes('USER_VALUE=retained'));assert.ok(!text(env).includes('LEERNESS_OLLAMA_MODEL='));
});
test('config copy refusal retains the original nonsecret environment values', () => {
  const f = fixture('.leerness/leerness-config.json', '{}'), env = path.join(f.dir, '.env');fs.writeFileSync(env, 'LEERNESS_OLLAMA_MODEL=' + sample + '\n');const before = state(env);const r = failure(call(f, undefined, { mode: 'copy-failure' }));assert.deepStrictEqual(state(env), before);assert.match(r.stdout + r.stderr, /injected config copy refusal/);
});
function retained(dir, bytes) { return fs.readdirSync(dir, { withFileTypes: true }).some(e => { const p = path.join(dir, e.name);return e.isDirectory() ? retained(p, bytes) : e.isFile() && fs.readFileSync(p).equals(bytes); }); }
test('environment publication conflict reports the already copied configuration', () => {
  const f = fixture('.env', 'LEERNESS_OLLAMA_MODEL=' + sample + '\n'), r = failure(call(f, init(f), { mode: 'publication' }));assert.match(r.stdout + r.stderr, /Nonsecret configuration was saved.*not rolled back/);assert.strictEqual(JSON.parse(text(path.join(f.ws, 'leerness-config.json'))).LEERNESS_OLLAMA_MODEL, sample);assert.ok(retained(f.dir, Buffer.from('competing ' + sample)));
});
for (const name of ['.gitignore', 'README.md', '.leerness/migration-report.md']) test('final publication conflict retains competing content for ' + name, () => {
  const f = fixture(name);failure(call(f, undefined, { mode: 'publication' }));assert.ok(retained(f.dir, Buffer.from('competing ' + sample)));
});
test('new README publication refuses a competing creator', () => { const f = fixture('README.md', null);failure(call(f, undefined, { mode: 'publication' }));assert.ok(retained(f.dir, Buffer.from('competing ' + sample))); });
test('unchanged README still checks for an intervening edit', () => { const f = fixture('README.md');success(call(f));failure(call(f, undefined, { mode: 'after-capture' }));assert.strictEqual(text(f.file), 'competing ' + sample); });
test('fresh authored README discovered before capture is retained', () => { const f = fixture('README.md');success(call(f, undefined, { mode: 'before-capture' }));assert.ok(text(f.file).includes('competing ' + sample)); });
test('JSON install failure reports rejection instead of success', () => { const f = fixture('.env', Buffer.from([0xff])), r = rejectUnchanged(f, [...init(f, true), '--json']);assert.strictEqual(JSON.parse(r.stdout).ok, false); });
test('config detects an intervening edit before replacing settings', () => { const f = fixture('.leerness/leerness-config.json', '{}');failure(call(f, undefined, { mode: 'after-capture' }));assert.strictEqual(text(f.file), 'competing ' + sample); });
test('migration command refuses malformed README bytes and reports partial work', () => {
  const f = fixture('README.md', Buffer.from([0xff])), r = rejectUnchanged(f, ['migrate', f.dir, '--yes', '--no-setup-agents', '--no-auto-roadmap', '--no-mcp', '--no-official-skills']);assert.match(r.stdout + r.stderr, /README.md.*not rolled back/);
});
test('README directory target remains intact on refusal', () => { const f = fixture('README.md', null);fs.mkdirSync(f.file);const child = path.join(f.file, 'keep.txt');fs.writeFileSync(child, sample);const before = state(child);failure(call(f));assert.deepStrictEqual(state(child), before); });
test('installation snapshot restores selected originals, leaves bulk in place, and retains full backups', () => {
  const f = fixture('README.md');
  const archive = path.join(f.ws, 'archive');
  const note = Buffer.alloc(96 * 1024, 73);
  fs.writeFileSync(path.join(f.ws, 'session-note.bin'), note);
  const bulkPaths = ['reviews/closed/proof.bin', 'tmp/build.bin', '.archive-rollback-cutover-old/copy.bin'];
  for (const rel of bulkPaths) {
    const file = path.join(f.ws, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, sample);
  }
  const flags = [...init(f), '--force', '--keep', '1', '--skills', 'feature-implementation'];
  const preview = call(f, [...flags, '--dry-run']);
  success(preview);
  assert.match(preview.stdout, /--full-backup/);
  assert(!fs.existsSync(archive));
  success(call(f, [...flags, '--full-backup']));
  const full = fs.readdirSync(archive).find(name => name.startsWith('leerness-compact-'));
  assert(full);
  const priorReadme = fs.readFileSync(f.file);
  const skillReadme = '.leerness/skills/feature-implementation/README.md';
  fs.writeFileSync(path.join(f.dir, skillReadme), authored);
  const plan = Buffer.from('# Plan\n' + 'Prior agreement\n'.repeat(5000));
  fs.writeFileSync(path.join(f.ws, 'plan.md'), plan);
  success(call(f, flags, { mode: 'reject-bulk-walk', target: path.join(f.ws, 'reviews') }));
  const findInstall = () => fs.readdirSync(archive).filter(name => name.startsWith('leerness-install-'));
  const first = findInstall()[0];
  function restore(snapshotName, destName) {
    const snapshot = path.join(archive, snapshotName);
    const destination = path.join(arena, destName);
    success(cp.spawnSync(process.execPath, [path.join(snapshot, 'restore.cjs'), destination], { encoding: 'utf8' }));
    return path.join(destination, 'files');
  }
  const manifest = JSON.parse(text(path.join(archive, first, 'migration-manifest.json')));
  assert.strictEqual(manifest.scope, 'installation-files');
  assert(manifest.candidates.includes('.leerness/session-note.bin'));
  assert(!manifest.candidates.includes('.leerness'));
  const restored = restore(first, 'selected-originals');
  const packed = JSON.parse(text(path.join(archive, first, 'packed-files.json'))).files;
  assert(packed.some(entry => entry.path.join('/') === '.leerness/plan.md'));
  assert(fs.readFileSync(path.join(restored, '.leerness', 'plan.md')).equals(plan));
  assert(fs.readFileSync(path.join(restored, 'README.md')).equals(priorReadme));
  assert.strictEqual(text(path.join(restored, skillReadme)), authored);
  assert(fs.readFileSync(path.join(restored, '.leerness', 'session-note.bin')).equals(note));
  for (const rel of bulkPaths) {
    assert.strictEqual(text(path.join(f.ws, rel)), sample);
    assert(!fs.existsSync(path.join(restored, '.leerness', rel)));
  }
  const failed = call(f, flags, { mode: 'archive-publication' });
  failure(failed);
  assert.deepStrictEqual(findInstall(), [first]);
  success(call(f, flags));
  assert.strictEqual(findInstall().length, 1);
  assert.notStrictEqual(findInstall()[0], first);
  assert(fs.existsSync(path.join(archive, full)));
  success(call(f, [...flags, '--plain-backup'], { mode: 'reject-bulk-walk', target: path.join(f.ws, 'reviews') }));
  const plain = fs.readdirSync(archive).find(name => name.startsWith('leerness-unpacked-install-'));
  const plainDir = path.join(archive, plain);
  const plainManifest = JSON.parse(text(path.join(plainDir, 'migration-manifest.json')));
  assert.strictEqual(plainManifest.scope, 'installation-files');
  assert.strictEqual(plainManifest.format, 'plain');
  assert(fs.readFileSync(path.join(plainDir, 'files', '.leerness', 'session-note.bin')).equals(note));
  assert(!fs.existsSync(path.join(plainDir, 'files', '.leerness-before-migration')));
  assert(!fs.existsSync(path.join(plainDir, 'files', '.leerness', 'reviews')));
  assert(fs.existsSync(path.join(archive, full)));
  const fullRestore = restore(full, 'full-after-default-retention');
  for (const rel of bulkPaths) assert.strictEqual(text(path.join(fullRestore, '.leerness-before-migration', rel)), sample);
});

test('a delegated update refuses a legacy CLI before it can migrate, including in plain format', () => {
  const f = fixture('README.md');
  const calls = path.join(f.dir, 'npm-args.json');
  const preload = path.join(f.dir, 'legacy-npm.cjs');
  const npmModule = require.resolve('../lib/npm-process');
  fs.writeFileSync(preload, `require(${JSON.stringify(npmModule)}).spawnNpmSync = (args, options) => {
    require('fs').appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, cwd: options.cwd }) + '\\n');
    return { status: 0, stdout: '2.1.0\\n' };
  };`);
  for (const flags of [[], ['--plain-backup']]) {
    const r = cp.spawnSync(process.execPath, ['--require', preload, cli, 'update', f.dir, '--from', 'local.tgz', '--force', '--yes', ...flags], {
      cwd: f.dir, encoding: 'utf8', env: { ...process.env, LEERNESS_INTERNAL: '1', LEERNESS_OFFLINE: '1' },
    });
    assert.ifError(r.error);
    failure(r);
    assert.match(r.stdout + r.stderr, /does not confirm scoped migration/);
    const invoked = JSON.parse(text(calls).trim());
    assert.deepStrictEqual(invoked.args.slice(-3), ['leerness', '--version', '--backup-policy']);
    assert(!invoked.args.includes('migrate'));
    assert(!fs.existsSync(invoked.cwd));
    assert(!fs.existsSync(path.join(f.ws, 'archive')));
    fs.unlinkSync(calls);
  }
  const policy = JSON.parse(call(f, ['--version', '--backup-policy']).stdout);
  assert.strictEqual(policy.protocol, 'leerness.explicit-full-backup/v1');
  assert.strictEqual(path.resolve(policy.cli), cli);
});

test('compact migration snapshots restore independently, share repeated bytes, and retain legacy backups', () => {
  const f = fixture('README.md'), archive = path.join(f.ws, 'archive');
  const bin = path.join(f.ws, 'evidence', '샘플.bin');
  const copy = path.join(f.ws, 'evidence', 'duplicate.bin');
  fs.mkdirSync(path.dirname(bin));
  const bytes = Buffer.concat([require('crypto').randomBytes(1024 * 1024), Buffer.alloc(256 * 1024, 42)]);
  const changed = Buffer.from(bytes);
  changed[changed.length - 1] = 11;
  fs.writeFileSync(bin, bytes);
  fs.writeFileSync(copy, bytes);
  const legacy = path.join(archive, 'leerness-1.0-legacy', 'original');
  fs.mkdirSync(path.dirname(legacy), { recursive: true });
  fs.writeFileSync(legacy, 'legacy');
  const compact = () => fs.readdirSync(archive).filter(name => name.startsWith('leerness-compact-')).sort();
  const migrate = (...options) => {
    const r = call(f, ['migrate', f.dir, '--force', '--minimal', '--yes', '--no-mcp', '--no-setup-agents', '--no-auto-roadmap', '--no-official-skills', '--full-backup', ...options]);
    assert.strictEqual(r.status, 0, r.stderr + r.stdout.slice(-1000));
  };
  migrate('--dry-run');
  assert.deepStrictEqual(compact(), []);
  migrate();
  const first = path.join(archive, compact()[0]);
  fs.writeFileSync(bin, changed);
  migrate();
  const second = path.join(archive, compact()[1]);
  const index = snapshot => JSON.parse(fs.readFileSync(path.join(snapshot, 'packed-files.json'), 'utf8')).files;
  const blob = (snapshot, digest) => path.join(snapshot, 'objects', digest + '.gz');
  const original = index(first).find(row => row.path.includes('샘플.bin'));
  const modified = index(second).find(row => row.path.includes('샘플.bin'));
  assert.deepStrictEqual(original.blocks, index(first).find(row => row.path.includes('duplicate.bin')).blocks);
  assert.strictEqual(original.blocks[0], modified.blocks[0]);
  assert.notStrictEqual(original.blocks[1], modified.blocks[1]);
  const supportsLinks = path.join(arena, 'capability-link');
  try { fs.linkSync(f.file, supportsLinks); } catch {}
  if (fs.existsSync(supportsLinks)) {
    fs.unlinkSync(supportsLinks);
    const st = p => fs.statSync(p, { bigint: true });
    assert.strictEqual(st(blob(first, original.blocks[0])).ino, st(blob(second, original.blocks[0])).ino);
    assert(st(blob(second, original.blocks[0])).nlink >= 2n);
  }
  const extract = (snapshot, name, expected) => {
    const destination = path.join(arena, name);
    const run = cp.spawnSync(process.execPath, [path.join(snapshot, 'restore.cjs'), destination], { encoding: 'utf8', windowsHide: true });
    assert.strictEqual(run.status, 0, run.stderr);
    assert(fs.readFileSync(path.join(destination, 'files', ...modified.path)).equals(expected));
    assert(fs.existsSync(path.join(destination, 'files', 'README.md')));
    const repeat = cp.spawnSync(process.execPath, [path.join(snapshot, 'restore.cjs'), destination], { encoding: 'utf8', windowsHide: true });
    assert.notStrictEqual(repeat.status, 0);
  };
  extract(first, 'first-restored', bytes);
  const beforeFailure = fs.readdirSync(archive).sort();
  const interrupted = call(f, [...init(f), '--force', '--full-backup', '--keep', '1'], { mode: 'archive-publication' });
  assert.notStrictEqual(interrupted.status, 0);
  assert.match(interrupted.stderr + interrupted.stdout, /injected archive publication failure/);
  assert.deepStrictEqual(fs.readdirSync(archive).sort(), beforeFailure);
  const future = new Date(Date.now() + 86400000);
  fs.utimesSync(second, future, future);
  const abandonedName = '.building-leerness-v2-' + require('crypto').randomUUID();
  const abandoned = path.join(archive, abandonedName);
  fs.mkdirSync(abandoned);
  fs.writeFileSync(path.join(abandoned, '.leerness-migration-stage.json'), abandonedName + '\n');
  fs.writeFileSync(path.join(abandoned, 'partial'), bytes);
  const userDir = path.join(archive, '.building-leerness-v2-' + require('crypto').randomUUID());
  fs.mkdirSync(userDir);
  migrate('--keep', '1');
  assert(!fs.existsSync(abandoned));
  assert(fs.statSync(userDir).isDirectory());
  assert.strictEqual(compact().length, 1);
  const last = path.join(archive, compact()[0]);
  extract(last, 'after-retention', changed);
  assert.strictEqual(fs.readFileSync(legacy, 'utf8'), 'legacy');
  const concurrent = cp.spawnSync(process.execPath, ['-e', `
    const cp = require('child_process');
    for (let i = 0; i < 2; i++) {
      const child = cp.spawn(process.execPath, process.argv.slice(1), { stdio: 'inherit', windowsHide: true });
      child.on('exit', code => { if (code !== 0) process.exitCode = 1; });
    }
  `, cli, ...init(f), '--force', '--full-backup', '--keep', '1'], {
    cwd: f.dir, encoding: 'utf8', timeout: 120000, windowsHide: true,
    env: { ...process.env, LEERNESS_OFFLINE: '1', LEERNESS_NO_STALE_CHECK: '1' },
  });
  assert.ifError(concurrent.error);
  assert.strictEqual(concurrent.status, 0, concurrent.stderr);
  assert.strictEqual(compact().length, 1);
  const survivor = path.join(archive, compact()[0]);
  extract(survivor, 'after-concurrent-install', changed);
  migrate('--plain-backup', '--keep', '1');
  assert.strictEqual(fs.readFileSync(legacy, 'utf8'), 'legacy');
  const plain = fs.readdirSync(archive).find(n => n.startsWith('leerness-plain-'));
  assert(fs.readFileSync(path.join(archive, plain, 'files', ...modified.path)).equals(changed));
  const broken = blob(survivor, modified.blocks[0]);
  fs.writeFileSync(broken, 'incomplete');
  const target = path.join(arena, 'bad-restore');
  assert.throws(() => require('../lib/migration-archive').restore(survivor, target));
  assert(!fs.existsSync(target));
});

test('compact migration works without hard links and rebuilds damaged previous blocks', () => {
  const api = require('../lib/migration-archive');
  const data = Buffer.alloc(3 * 1024 * 1024, 65);
  const source = path.join(arena, 'large-note');
  fs.writeFileSync(source, data);
  function snapshot(id, previous) {
    const dir = path.join(arena, id);
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
    const packer = api.createPacker(dir, previous && path.join(previous, 'objects'));
    packer.pack(source, 'large-note', fs.lstatSync(source));
    assert(packer.finish());
    const objects = fs.readdirSync(path.join(dir, 'objects'));
    assert.strictEqual(objects.length, 1);
    assert(fs.statSync(path.join(dir, 'objects', objects[0])).size < data.length / 50);
    return dir;
  }
  const before = fs.lstatSync(source);
  fs.truncateSync(source, 0);
  assert.throws(() => api.createPacker(arena).pack(source, 'large-note', before), /source changed/);
  fs.writeFileSync(source, data);
  const initial = snapshot('initial-blocks');
  const link = fs.linkSync;
  let separate;
  try {
    fs.linkSync = () => { throw Object.assign(new Error('unavailable'), { code: 'ENOTSUP' }); };
    separate = snapshot('separate-blocks', initial);
  } finally { fs.linkSync = link; }
  const object = fs.readdirSync(path.join(initial, 'objects'))[0];
  fs.writeFileSync(path.join(initial, 'objects', object), 'damaged');
  const rebuilt = snapshot('rebuilt-blocks', initial);
  for (const dir of [separate, rebuilt]) {
    api.restore(dir, dir + '-restored');
    assert(fs.readFileSync(path.join(dir + '-restored', 'files/large-note')).equals(data));
  }
});

console.log(`Tests: ${passed}/${passed + failed} passed`);process.exitCode = failed ? 1 : 0;
