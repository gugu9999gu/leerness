'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { createInterface } = require('node:readline');
const cli = path.resolve(__dirname, '../bin/leerness.js');
function fixture() {
  const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-'));
  const root = path.join(arena, 'project'), home = path.join(arena, 'home');
  const state = path.join(root, '.leerness');
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(home);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:_?LEERNESS_|CODEX|CLAUDE|GIT_|NODE_OPTIONS$)/i.test(key)));
  Object.assign(env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home, XDG_STATE_HOME: home,
    LEERNESS_INTERNAL: '1', LEERNESS_OFFLINE: '1', LEERNESS_NO_AUTO_WORKSPACE_MIGRATION: '1', LEERNESS_NO_BANNER: '1',
    LEERNESS_NO_PROMPT: '1', LEERNESS_NO_STALE_CHECK: '1', LEERNESS_NO_AUTOCHCP: '1' });
  const write = (name, value) => fs.writeFileSync(path.join(state, name), JSON.stringify(value));
  fs.writeFileSync(path.join(state, 'HARNESS_VERSION'), require('../package.json').version + '\n');
  write('manifest.json', { language: 'en', mode: 'standard' });
  const run = (...args) => cp.spawnSync(process.execPath, [cli, ...args, '--path', root], {
    cwd: root, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
  return { root, state, env, write, run };
}
function json(p) {
  assert.equal(p.status, 0, String(p.error || '') + p.stdout + p.stderr);
  return JSON.parse(p.stdout);
}
async function withServer(f, fn) {
  const child = cp.spawn(process.execPath, [cli, 'mcp', 'serve', '--profile', 'full', '--path', f.root],
    { cwd: f.root, env: f.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const finished = new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
  const timer = setTimeout(() => child.kill(), 45000);
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0, stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  try {
    await fn(async (name, args) => {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call',
        params: { name, arguments: { path: f.root, ...args } } }) + '\n');
      const line = await lines.next();
      assert.equal(line.done, false, stderr);
      const response = JSON.parse(line.value);
      assert.equal(response.id, id);
      return response;
    });
  } finally {
    child.stdin.end();
    try { assert.equal(await finished, 0, stderr); } finally { clearTimeout(timer); }
  }
}
test('operation and options determine the tier independently of CLI and MCP text', async () => {
  const f = fixture();
  f.write('policy.json', { allowedTier: 'safe-write', enforce: true });
  for (const cmd of ['task add "publish"', 'task update T-0001 --memo "web"', 'state verify --note "git push"']) {
    assert.equal(json(f.run('policy', 'check', cmd, '--json')).required, 'safe-write');
  }
  await withServer(f, async call => {
    const response = await call('leerness_state_start', { goal: 'publish' });
    assert.equal(response.result?.isError, false, JSON.stringify(response));
  });
});
test('stored task completion checks both machine approval and current execution policy on CLI and MCP', async () => {
  const f = fixture(), id = 'T-0001', repro = 'p1-fixture-probe';
  const tracker = path.join(f.state, 'progress-tracker.md');
  const initial = '| ID | Status | Request | Evidence | Next Action | Updated |\n|---|---|---|---|---|---|\n| T-0001 | in-progress | original | original evidence | next | 2026-11-01 |\n';
  f.write('toggles.json', { 'bugfix-receipt': true });
  f.write('bugfix-receipts.json', [{ id, repro, expectBad: 'fixture failure', baseline: { failed: true, exit: 1 },
    rootCause: 'fixture cause', siblingScope: { notApplicable: 'one fixture' } }]);
  const counter = path.join(f.root, 'calls');
  const preload = path.join(f.root, 'probe-stub.cjs');
  fs.writeFileSync(preload, [
    "const cp = require('node:child_process'), fs = require('node:fs');",
    'const spawn = cp.spawnSync;',
    'cp.spawnSync = function (cmd, opts) {',
    '  if (cmd !== ' + JSON.stringify(repro) + ' || !opts?.shell) return spawn.apply(this, arguments);',
    '  fs.appendFileSync(' + JSON.stringify(counter) + ", '1');",
    "  return { status: 0, stdout: '', stderr: '' };",
    '};',
  ].join('\n'));
  f.env.NODE_OPTIONS = '--require "' + preload.replaceAll('\\', '/') + '"';
  const count = () => fs.existsSync(counter) ? fs.readFileSync(counter).length : 0;
  for (const approved of [false, true]) {
    if (approved) json(f.run('bugfix', 'trust', id, '--repro', repro, '--json'));
    for (const [tier, enforce] of [['safe-write', true], ['safe-write', false], ['shell-write', true]]) {
      f.write('policy.json', { allowedTier: tier, enforce });
      for (const transport of ['CLI', 'MCP']) {
        fs.writeFileSync(tracker, initial);
        const before = count(), allowed = approved && (!enforce || tier === 'shell-write');
        let ok, output;
        if (transport === 'CLI') {
          const p = f.run('task', 'update', id, '--status', 'done', '--evidence', 'fixture evidence', '--json');
          ok = p.status === 0; output = p.stdout + p.stderr;
        } else {
          await withServer(f, async call => {
            const p = await call('leerness_task_update', { id, status: 'done', evidence: 'fixture evidence' });
            ok = p.result?.isError === false; output = JSON.stringify(p);
          });
        }
        assert.equal(count() - before, allowed ? 1 : 0, [transport, tier, enforce, approved, output].join(' '));
        assert.equal(ok, allowed, output);
        if (!allowed) assert.equal(fs.readFileSync(tracker, 'utf8'), initial);
      }
    }
  }
});
test('write response page and replay preserve the first result and append one note', async () => {
  const f = fixture(), sessionKey = 'p1-test-session', note = 'one verification';
  await withServer(f, async call => {
    const started = await call('leerness_state_start', { sessionKey, goal: 'page test' });
    assert.equal(started.result?.isError, false, JSON.stringify(started));
    const name = 'leerness_state_verify', args = { sessionKey, result: 'pass', note };
    const first = (await call(name, { ...args, _chunkSize: 32 })).result;
    assert.equal(first?.isError, false);
    assert.ok(first.nextCursor);
    const file = path.join(f.state, 'runs', 'run-0001.json');
    const before = fs.readFileSync(file);
    const next = { ...args, _cursor: first.nextCursor };
    const page = (await call(name, next)).result;
    assert.equal(page?.isError, false);
    assert.deepEqual((await call(name, next)).result, page);
    const complete = JSON.parse(first.content[0].text + page.content[0].text);
    assert.deepEqual(complete.run.decisions, ['verify(pass): ' + note]);
    for (const invalid of [{ ...args, _cursor: '1' }, { ...next, _cursor: first.nextCursor.replace('.32.', '.1.') }, { ...next, sessionKey: 'different-session' }, { ...next, note: 'other' }]) {
      assert.equal((await call(name, invalid)).error?.code, -32602);
    }
    assert.deepEqual(fs.readFileSync(file), before);
    assert.deepEqual(JSON.parse(before).decisions, ['verify(pass): ' + note]);
  });
});
test('missing run index refuses a new start until restored and preserves original bytes', () => {
  const f = fixture();
  const start = goal => f.run('state', 'start', goal, '--json');
  assert.equal(json(start('original')).started, 'run-0001');
  const index = path.join(f.state, 'state.json'), oldIndex = fs.readFileSync(index);
  const file = path.join(f.state, 'runs', 'run-0001.json'), original = fs.readFileSync(file);
  fs.unlinkSync(index);
  const blocked = start('after interrupted publication');
  assert.notEqual(blocked.status, 0, blocked.stdout);
  assert.deepEqual(fs.readFileSync(file), original);
  assert.equal(fs.existsSync(index), false);
  fs.writeFileSync(index, oldIndex);
  assert.equal(json(start('next')).started, 'run-0002');
  assert.deepEqual(fs.readFileSync(file), original);
});

test('a racing creator keeps its exact run bytes and no index is published', () => {
  const f = fixture(), file = path.join(f.state, 'runs', 'run-0001.json');
  const preload = path.join(f.root, 'concurrent-create.cjs');
  fs.writeFileSync(preload, [
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const install = fs.linkSync;',
    'fs.linkSync = function (source, target) {',
    '  if (path.resolve(target) === ' + JSON.stringify(file) + ')',
    "    fs.writeFileSync(target, 'existing owner bytes', { flag: 'wx' });",
    '  return install.apply(this, arguments);',
    '};',
  ].join('\n'));
  f.env.NODE_OPTIONS = '--require "' + preload.replaceAll('\\', '/') + '"';
  const result = f.run('state', 'start', 'racing publication', '--json');
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), 'existing owner bytes');
  assert.equal(fs.existsSync(path.join(f.state, 'state.json')), false);
});
test('two simultaneous starts get distinct IDs and keep both original goals', async () => {
  const f = fixture();
  const run = require('node:util').promisify(cp.execFile);
  const rows = await Promise.all(['first', 'second'].map(async goal => {
    const result = await run(process.execPath, [cli, 'state', 'start', goal, '--path', f.root, '--json'],
      { cwd: f.root, env: { ...f.env, LEERNESS_SESSION_ID: 'session-' + goal }, timeout: 30000, windowsHide: true });
    const row = JSON.parse(result.stdout);
    const record = JSON.parse(fs.readFileSync(path.join(f.state, 'runs', row.started + '.json')));
    assert.equal(record.goal, goal);
    return row.started;
  }));
  assert.deepEqual(rows.sort(), ['run-0001', 'run-0002']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.state, 'state.json'))).runCounter, 2);
});
test('unreadable run directory refuses initialization and write page eviction refuses stale continuations', () => {
  const f = fixture(), store = require('../lib/legacy-run-store');
  assert.throws(() => store.loadState(f.root, { exists: () => false, readdir() {
    throw Object.assign(new Error('fixture'), { code: 'EACCES' });
  } }), { code: 'E_STORE_CORRUPT' });
  const cache = require('../lib/mcp-result-pages').createWritePages({ limit: 1, maxChars: 10 });
  const args = ['state', 'verify'];
  const first = cache.first('verify', args, 's', 'original', true, 2);
  assert.equal(cache.read('verify', args, 's', first.nextCursor, 2).isError, true);
  cache.first('verify', args, 's', 'second', false, 2);
  assert.equal(cache.read('verify', args, 's', first.nextCursor, 2), null);
});
