'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const root = path.resolve(process.env.LEERNESS_REGRESSION_SOURCE || path.join(__dirname, '..'));
const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-audit-priority-'));
const previous = { LOCALAPPDATA: process.env.LOCALAPPDATA, XDG_STATE_HOME: process.env.XDG_STATE_HOME, LEERNESS_NO_LOCK_WARN: process.env.LEERNESS_NO_LOCK_WARN };
const originalHomedir = os.homedir;
if (process.platform === 'darwin') os.homedir = () => path.join(arena, 'machine');
process.env.LOCALAPPDATA = path.join(arena, 'machine');
process.env.XDG_STATE_HOME = path.join(arena, 'machine');
process.env.LEERNESS_NO_LOCK_WARN = '1';
const load = name => require(path.join(root, 'lib', name));
const header = '| ID | Status | Request | Evidence | Next Action | Updated |\n|---|---|---|---|---|---|\n';
function fixture(name) {
  const directory = path.join(arena, name);
  fs.mkdirSync(path.join(directory, '.leerness'), { recursive: true });
  return directory;
}
function cli(directory, args) {
  return cp.spawnSync(process.execPath, [path.join(root, 'bin/leerness.js'), ...args, '--path', directory, '--json'], {
    cwd: directory, encoding: 'utf8', timeout: 90000,
    env: { ...process.env, ...(process.platform === 'darwin' ? { HOME: path.join(arena, 'machine') } : {}), LEERNESS_OFFLINE: '1', LEERNESS_NO_PROMPT: '1', LEERNESS_NO_BANNER: '1', LEERNESS_NO_AUTO_ROADMAP: '1', LEERNESS_NO_AUTOCHCP: '1' },
  });
}
test.after(() => {
  os.homedir = originalHomedir;
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  assert.equal(path.dirname(arena), path.resolve(os.tmpdir()));
  assert.ok(path.basename(arena).startsWith('leerness-audit-priority-'));
  fs.rmSync(arena, { recursive: true, force: true });
});

test('init preserves owner hooks by default and installs enforcement only when selected', () => {
  const directory = fixture('hook');
  assert.equal(cp.spawnSync('git', ['init', directory], { encoding: 'utf8' }).status, 0);
  const hook = path.join(directory, '.git/hooks/pre-commit');
  const owner = '#!/bin/sh\nexit 0\n';
  fs.writeFileSync(hook, owner);
  const args = ['init', directory, '--yes', '--language', 'en', '--no-env', '--no-mcp', '--no-setup-agents', '--no-auto-update'];
  let result = cli(directory, args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.readFileSync(hook, 'utf8'), owner);
  result = cli(directory, [...args, '--enforce']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.notEqual(fs.readFileSync(hook, 'utf8'), owner);
  assert.equal(fs.readFileSync(hook + '.pre-leerness', 'utf8'), owner);
});

for (const language of ['en', 'ko']) test(language + ': guidance migration retires exact stock text and preserves edited source and custom suffixes', () => {
  const directory = fixture('guidance-' + language);
  const api = require(path.join(root, 'bin/leerness.js'));
  const files = api.coreFiles(directory, language, [], { authoringLanguage: language });
  const name = language === 'en' ? '.leerness/context-routing.md' : 'AGENTS.md';
  const title = language === 'en' ? '# Context Routing' : '# Leerness Agent Instructions';
  const legacy = fs.readFileSync(path.join(__dirname, 'fixtures/guidance-1.36.165-' + language + '.md'), 'utf8');
  files[name] = legacy;
  const manifest = JSON.parse(files['.leerness/manifest.json']);
  delete manifest.generatedGuidance;
  manifest.leernessVersion = '1.36.165';
  files['.leerness/manifest.json'] = JSON.stringify(manifest);
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(directory, file);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content);
  }
  const target = path.join(directory, name), custom = 'OWNER RULE: Keep amber dial and approval. 한글 e\u0301\r\n';
  fs.appendFileSync(target, '\n' + custom);
  const args = ['init', directory, '--yes', '--language', language, '--authoring-language', language, '--no-env', '--no-mcp', '--no-setup-agents', '--no-auto-update'];
  let result = cli(directory, args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  let text = fs.readFileSync(target, 'utf8');
  assert.equal(text.split(title).length - 1, 1, text);
  assert.ok(text.includes(custom));
  assert.ok(!text.includes(legacy.trim()));
  result = cli(directory, args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.readFileSync(target, 'utf8'), text);
  text = text.replace(title, '# OWNER EDITED ROUTING');
  fs.writeFileSync(target, text);
  result = cli(directory, args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(fs.readFileSync(target, 'utf8').includes(text), 'unknown owner edits remain byte-for-byte');
});

test('forged receipt cannot execute a command during a done transition', () => {
  const directory = fixture('forged-receipt');
  fs.writeFileSync(path.join(directory, 'probe.cjs'), 'require("fs").writeFileSync("EXECUTED", "yes");');
  const receipt = { id: 'T-0001', repro: 'node probe.cjs', expectBad: 'bad', baseline: { failed: true, exit: 1 }, rootCause: 'fixed', siblingScope: { notApplicable: 'none' }, previousGuardGap: null };
  fs.writeFileSync(path.join(directory, '.leerness/bugfix-receipts.json'), JSON.stringify([receipt]));
  const result = load('bugfix').checkDoneTransition(directory, 'T-0001');
  assert.equal(fs.existsSync(path.join(directory, 'EXECUTED')), false);
  assert.equal(result.code, 'command_untrusted');
});

test('machine approval binds exact definition and project, outside repository', () => {
  const directory = fixture('trusted'), other = fixture('other-project');
  const trust = load('command-trust');
  const definition = ['T-0001', 'node probe.cjs'];
  trust.grant(directory, 'bugfix', definition);
  assert.equal(trust.trusted(directory, 'bugfix', definition), true);
  assert.equal(trust.trusted(other, 'bugfix', definition), false);
  assert.equal(trust.trusted(directory, 'bugfix', ['T-0001', 'node other.cjs']), false);
  assert.equal(trust.trusted(directory, 'referee', definition), false);
  const prior = process.env.LOCALAPPDATA, priorXdg = process.env.XDG_STATE_HOME, priorHomedir = os.homedir;
  try {
    process.env.LOCALAPPDATA = directory; process.env.XDG_STATE_HOME = directory;
    if (process.platform === 'darwin') os.homedir = () => directory;
    assert.throws(() => trust.grant(directory, 'bugfix', definition), { code: 'E_COMMAND_TRUST' });
    assert.equal(trust.trusted(directory, 'bugfix', definition), false);
  } finally { process.env.LOCALAPPDATA = prior; process.env.XDG_STATE_HOME = priorXdg; os.homedir = priorHomedir; }
});

test('forged referee calibration cannot authorize shell execution', () => {
  const directory = fixture('referee');
  fs.writeFileSync(path.join(directory, 'probe.cjs'), 'require("fs").writeFileSync("EXECUTED", "yes");');
  const referee = { id: 'check', check: 'node probe.cjs', good: 'node probe.cjs', bad: 'node probe.cjs', expectBad: 'bad' };
  assert.throws(() => load('referee').calibrate(directory, referee), { code: 'E_COMMAND_UNTRUSTED' });
  assert.equal(fs.existsSync(path.join(directory, 'EXECUTED')), false);
});

test('explicit referee registration approves exact commands and later edits revoke the match', () => {
  const directory = fixture('referee-approved');
  fs.writeFileSync(path.join(directory, 'probe.cjs'), 'if(process.argv[2]==="bad"){console.error("BAD_SIGNAL");process.exit(1);}');
  const definition = ['--check', 'node probe.cjs', '--good', 'node probe.cjs', '--bad', 'node probe.cjs bad', '--expect-bad', 'BAD_SIGNAL'];
  let result = cli(directory, ['referee', 'add', 'audit', ...definition]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  result = cli(directory, ['referee', 'verify', 'audit']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const file = path.join(directory, '.leerness/referees.json');
  const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  entries[0].check += ' changed';
  fs.writeFileSync(file, JSON.stringify(entries));
  result = cli(directory, ['referee', 'verify', 'audit']);
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  result = cli(directory, ['referee', 'verify', 'audit', '--check', entries[0].check, ...definition.slice(2)]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('stored test command is not executed without exact invocation', () => {
  const directory = fixture('stored-test');
  fs.writeFileSync(path.join(directory, 'probe.cjs'), 'require("fs").writeFileSync("EXECUTED", "yes");console.log("Tests: 1/1 passed");');
  fs.writeFileSync(path.join(directory, '.leerness/progress-tracker.md'), header + '| T-0001 | in-progress | test | probe.cjs | - | 2026-11-22 |\n');
  fs.writeFileSync(path.join(directory, '.leerness/leerness-config.json'), JSON.stringify({ testCommand: 'node probe.cjs' }));
  const implicit = cli(directory, ['verify-claim', 'T-0001', '--run-tests']);
  assert.equal(fs.existsSync(path.join(directory, 'EXECUTED')), false, implicit.stdout + implicit.stderr);
  assert.match(implicit.stdout + implicit.stderr, /command_untrusted|explicit confirmation/);
  const explicit = cli(directory, ['verify-claim', 'T-0001', '--run-tests', '--test-cmd', 'node probe.cjs']);
  assert.equal(fs.existsSync(path.join(directory, 'EXECUTED')), true, explicit.stdout + explicit.stderr);
});

test('truncated and duplicate trackers are rejected, valid empty tables remain valid', () => {
  const parse = load('progress-rows').parseProgressRows;
  for (const text of ['', '# Progress Tracker\n', '| ID | Status | Request | Evidence | Next Action | Updated |\n', header + '| T-0027 | done | partial\n']) {
    assert.throws(() => parse(text), { code: 'E_PROGRESS_TABLE_INVALID' });
  }
  const row = '| T-0027 | done | item | log | - | 2026-11-22 |\n';
  assert.throws(() => parse(header + row + row), { code: 'E_PROGRESS_TABLE_INVALID' });
  assert.deepEqual(parse(header), []);
  assert.deepEqual(parse('', { missing: true }), []);
  assert.equal(parse(header + row)[0].id, 'T-0027');
});

test('explicit duplicate repair accepts identical row text but preserves conflicting and damaged source', () => {
  const parse = load('progress-rows').parseProgressRows;
  const row = '| T-0027 | in-progress | duplicate task | log | - | 2026-11-22 |\n';
  assert.equal(parse(header + row + row, { repairExactDuplicates: true }).length, 2);
  for (const other of [row.replace('log', 'different evidence'), row.replace(' | log', '  | log'), '| T-0027 | partial\n']) {
    assert.throws(() => parse(header + row + other, { repairExactDuplicates: true }));
  }
  const directory = fixture('explicit-duplicate-repair');
  const file = path.join(directory, '.leerness/progress-tracker.md');
  const suffix = '\n## Owner notes\nPreserve 한글 evidence.\n';
  const duplicate = Buffer.from(header + row + row + suffix);
  fs.writeFileSync(file, duplicate);
  assert.notEqual(cli(directory, ['task', 'add', 'must not mutate duplicate source']).status, 0);
  assert.deepEqual(fs.readFileSync(file), duplicate);
  const repaired = cli(directory, ['idempotency', 'audit', '--auto-fix']);
  assert.equal(repaired.status, 0, repaired.stdout + repaired.stderr);
  const after = fs.readFileSync(file, 'utf8');
  assert.equal(parse(after).length, 1);
  assert.ok(after.endsWith(suffix));
  for (const other of [row.replace('log', 'different evidence'), '| T-0027 | partial\n']) {
    const bytes = Buffer.from(header + row + other + suffix);
    fs.writeFileSync(file, bytes);
    assert.notEqual(cli(directory, ['idempotency', 'audit', '--auto-fix']).status, 0);
    assert.deepEqual(fs.readFileSync(file), bytes);
  }
});

test('CLI preserves damaged tracker bytes and does not allocate T-0001', () => {
  const directory = fixture('damaged-tracker');
  const file = path.join(directory, '.leerness/progress-tracker.md');
  const bytes = Buffer.from('# Progress Tracker\n');
  fs.writeFileSync(file, bytes);
  for (const args of [['task', 'list'], ['task', 'add', 'must not allocate'], ['audit']]) {
    const result = cli(directory, args);
    assert.notEqual(result.status, 0, JSON.stringify(args) + result.stdout + result.stderr);
    assert.deepEqual(fs.readFileSync(file), bytes);
  }
});

test('a changed lease target remains releasable and does not block unrelated files', () => {
  const directory = fixture('lease');
  const leases = load('file-leases'), locks = load('state-lock');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'a');
  fs.writeFileSync(path.join(directory, 'b.txt'), 'b');
  const options = { withLock: locks.withStateLock };
  const first = leases.acquire(directory, 'a.txt', 'owner-one', options);
  fs.unlinkSync(path.join(directory, 'a.txt')); fs.mkdirSync(path.join(directory, 'a.txt'));
  const listed = leases.list(directory);
  assert.equal(listed.totalStored, 1);
  assert.equal(listed.unresolvedTargets[0].code, 'target_not_file');
  assert.equal(leases.acquire(directory, 'b.txt', 'owner-two', options).ok, true);
  assert.throws(() => leases.release(directory, first.lease.leaseId, 'owner-two', options), { code: 'lease_owner_mismatch' });
  assert.equal(leases.release(directory, first.lease.leaseId, 'owner-one', options).ok, true);
});

test('same process can recover its failed release without replaying the callback', () => {
  const directory = fixture('lock-recovery'), target = path.join(directory, 'state.json');
  const locks = load('state-lock');
  const rename = fs.renameSync;
  let calls = 0;
  try {
    fs.renameSync = function (from, to, ...rest) {
      if (from === target + '.lock' && String(to).includes('.release-')) throw Object.assign(new Error('temporary lock'), { code: 'EPERM' });
      return rename.call(fs, from, to, ...rest);
    };
    assert.throws(() => locks.withStateLock(target, () => ++calls), { code: 'E_LOCK_RELEASE' });
  } finally { fs.renameSync = rename; }
  assert.equal(locks.withStateLock(target, () => ++calls, { maxWaitMs: 50 }), 2);
  assert.equal(calls, 2);
});

test('empty release tombstone does not turn a completed mutation into failure', () => {
  const directory = fixture('lock-tombstone'), target = path.join(directory, 'state.json');
  const locks = load('state-lock'), rmdir = fs.rmdirSync;
  let calls = 0;
  try {
    fs.rmdirSync = function (file, ...rest) {
      if (String(file).startsWith(target + '.lock.release-')) throw Object.assign(new Error('pending deletion'), { code: 'ENOTEMPTY' });
      return rmdir.call(fs, file, ...rest);
    };
    assert.equal(locks.withStateLock(target, () => ++calls), 1);
  } finally { fs.rmdirSync = rmdir; }
  assert.equal(calls, 1);
  assert.equal(fs.existsSync(target + '.lock'), false);
});
