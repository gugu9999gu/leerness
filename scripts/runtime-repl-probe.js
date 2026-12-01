'use strict';
require('./temp-cleanup').trackTemp(module);  

 
 
const assert = require('assert');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const CLI = path.resolve(__dirname, '../bin/leerness.js');
const PREFIX = 'leerness-runtime-repl-';
 
 
const tempParent = fs.realpathSync.native(os.tmpdir());
const REPLY = 'LOCAL_REPL_FIXTURE_REPLY';
const MESSAGE = 'local fixture conversation';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const descriptorPath = root => path.join(root, '.leerness/cache/state-layout.json');
const signature = file => ({
  mtime: fs.statSync(file, { bigint: true }).mtimeNs.toString(),
  hash: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
});

function snapshot(root) {
  const rows = {};
  const visit = file => {
    const stat = fs.lstatSync(file, { bigint: true });
    const key = path.relative(root, file) || '.';
    rows[key] = [stat.mode.toString(), stat.size.toString(), stat.mtimeNs.toString()];
    if (stat.isDirectory()) for (const name of fs.readdirSync(file).sort()) visit(path.join(file, name));
    else if (stat.isFile()) rows[key].push(signature(file).hash);
    else assert.fail('unexpected fixture link or special file');
  };
  visit(root);
  return rows;
}
function assertArena(arena) {
  assert.strictEqual(fs.realpathSync.native(arena), arena);
  assert.strictEqual(path.dirname(arena), tempParent);
  assert(new RegExp(`^${PREFIX}[A-Za-z0-9]{6}$`).test(path.basename(arena)));
}
function makeFixture(arena, label) {
  const root = path.join(arena, label);
  fs.mkdirSync(path.join(root, '.leerness/cache'), { recursive: true });
  fs.writeFileSync(path.join(root, '.leerness/HARNESS_VERSION'), require('../package.json').version);
  return root;
}
function makeIncompatible(root) {
  fs.writeFileSync(descriptorPath(root), JSON.stringify({
    schema: 'leerness.runtime-layout/v1', schemaVersion: 1, scope: 'project-local',
    generation: 1, layout: 'legacy', requiredWriterProtocol: 2,
  }));
}

const PINNED = { 'pinned-cli': { provider: 'codex', model: 'fixture-model' }, 'pinned-ollama': { provider: 'ollama', model: 'fixture-model' } };
const ENTRY = {
  'entry-id-other': ['agent', '--interactive', '--provider', 'ollama', '--model', 'model-b', '--id', 'T-existing'],
  'entry-id-same': ['agent', '--interactive', '--provider', 'ollama', '--id', 'T-existing'],
  'entry-id-padded': ['agent', '--interactive', '--provider', 'ollama', '--id', ' T-existing '],
  'entry-roles-http': ['agent', '--interactive', '--role', 'reviewer', '--id', 'T-existing'],
  'entry-approved-http': ['agent', '--interactive', '--provider', 'ollama', '--model', 'model-b', '--id', 'T-existing'],
  'entry-id-empty': ['agent', '--interactive', '--provider', 'ollama', '--id', ''],
  'entry-retry-reselect': ['agent', '--interactive', '--provider', 'ollama', '--model', 'fixture-model'],
};
ENTRY['entry-id-other-http'] = ENTRY['entry-id-other'];
ENTRY['entry-id-same-http'] = ENTRY['entry-id-same'];
const HTTP_LABELS = new Set(['entry-roles-http', 'entry-approved-http', 'entry-id-other-http', 'entry-id-same-http']);
const SCENARIOS = ['healthy', 'blocked-save', 'blocked-close', 'blocked-unsaved-save', ...Object.keys(PINNED), ...Object.keys(ENTRY)];
const readLedger = root => {
  const file = path.join(root, '.leerness', 'execution-ledger.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
};
async function httpStub(root) {
  const s = { requests: [] };
  s.server = require('http').createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let payload = {}; try { payload = JSON.parse(body); } catch {}
      const { model, prompt } = payload;
      s.requests.push({ method: req.method, url: req.url, model, prompt, ledgerAtCall: readLedger(root).map(row => [row.event, row.taskId]) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(req.url === '/api/generate' ? { model: `${model}:latest`, response: REPLY } : { models: [] }));
    });
  });
  await new Promise(resolve => s.server.listen(0, '127.0.0.1', resolve));
  s.url = `http://127.0.0.1:${s.server.address().port}`;
  return s;
}
function compileRepl(root, observations, label) {
  const runtime = require('../lib/runtime-writes');
  const compiled = new Module(CLI, module);
  compiled.filename = CLI;
  compiled.paths = Module._nodeModulePaths(path.dirname(CLI));
  const requireProduct = compiled.require.bind(compiled);
  compiled.require = name => {
    if (name === 'leerness-skillpack/catalog.json') return { name: 'fixture', version: '0', skills: [] };
    if (name !== '../lib/runtime-writes') return requireProduct(name);
    return { ...runtime, withRuntimeWrites: (target, fn, options) => {
      observations.admissions.push({ fresh: options?.fresh === true, ownRoot: target === root });
      return runtime.withRuntimeWrites(target, fn, options);
    } };
  };
   
   
  compiled._compile(fs.readFileSync(CLI, 'utf8') + `
    module.exports.__replProbe = {
      run: _agentRepl,
      entry: agentCmd,
      provider: fn => { _cliChat = fn; _cliChatStream = fn; _ollamaGenerate = fn; },
      ready: () => { _checkAgent = agent => ({ id: agent.id, status: 'ready', installed: true, enabled: true }); }
    };`, CLI);
  if (!HTTP_LABELS.has(label)) compiled.exports.__replProbe.provider(async (...args) => {
    observations.providerStubs++;
    if (label === 'pinned-ollama') return { ok: false, error: 'timeout' };
    if (label === 'entry-retry-reselect') return { ok: false, error: 'HTTP 500 stub failure', model: args[1] };
    return { ok: true, response: REPLY, model: args[1], reportedModel: typeof args[1] === 'string' ? `${args[1]}:latest` : null };
  });
  if (label === 'pinned-ollama' || label === 'entry-retry-reselect') compiled.exports.__replProbe.ready();
  return ENTRY[label] ? compiled.exports.__replProbe.entry : compiled.exports.__replProbe.run;
}
async function childMain(root) {
  assertArena(path.dirname(root));
  assert.strictEqual(fs.realpathSync.native(root), root);
  assert(SCENARIOS.includes(path.basename(root)));
  const environmentBefore = { ...process.env };
  const observations = { admissions: [], providerStubs: 0, startupContextStubs: 0, gitQueries: 0, forbiddenProcesses: 0 };
  const spawnSync = cp.spawnSync;
  const topologyArgs = ['--no-optional-locks', '-C', root, 'rev-parse', '--path-format=absolute',
    '--is-bare-repository', '--is-inside-git-dir', '--show-toplevel', '--git-dir', '--git-common-dir'];
  const rejectProcess = () => { observations.forbiddenProcesses++; throw new Error('external process disabled in REPL probe'); };
  for (const method of ['spawn', 'exec', 'execFile', 'execSync', 'execFileSync']) cp[method] = rejectProcess;
  cp.spawnSync = (command, args, options) => {
    if (command === process.execPath && args[0] === CLI && args[1] === 'handoff') {
      observations.startupContextStubs++;
      return { status: 0, stdout: '', stderr: '' };
    }
    const executable = path.basename(command).toLowerCase();
    if (['git', 'git.exe'].includes(executable) && JSON.stringify(args) === JSON.stringify(topologyArgs)) {
      observations.gitQueries++;
      return spawnSync(command, args, options);
    }
    const where = path.join(process.env.SystemRoot || process.env.WINDIR || '', 'System32/where.exe');
    if (process.platform === 'win32' && command.toLowerCase() === where.toLowerCase()
      && args.length === 1 && args[0] === 'git') return spawnSync(command, args, options);
    return rejectProcess();
  };
  const label = path.basename(root);
  const repl = compileRepl(root, observations, label);
  const runtime = require('../lib/runtime-writes');

  if (label.startsWith('entry-id-')) require('../lib/model-pin').ensurePin(root, { taskId: 'T-existing', provider: 'ollama', model: 'model-a', request: 'seeded request' });
  if (ENTRY[label]) {
    process.argv = [process.execPath, CLI, ...ENTRY[label]];
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  }
  const session = ENTRY[label]
    ? runtime.withRuntimeWrites(root, () => repl(root))
    : runtime.withRuntimeWrites(root, () => repl(root, PINNED[label]
      ? { ...PINNED[label], stream: false, autoFallback: true }
      : { provider: 'codex', stream: false, autoFallback: false }));
  process.send({ phase: 'ready' });
  await session;
  const environmentUnchanged = Object.keys(process.env).length === Object.keys(environmentBefore).length
    && Object.entries(environmentBefore).every(([key, value]) => process.env[key] === value);
  assert(environmentUnchanged, 'REPL changed the inherited environment');  
  process.send({ phase: 'done', exitCode: process.exitCode || 0, observations });
  process.stdin.destroy();  
  process.disconnect();
}

function launch(root, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  if (ENTRY[path.basename(root)]) { delete env.LEERNESS_NO_PROMPT; delete env.LEERNESS_REPL_AUTO_FALLBACK; }
  const child = cp.spawn(process.execPath, [__filename, '--child', root], {
    cwd: root, stdio: ['pipe', 'pipe', 'pipe', 'ipc'], windowsHide: true, env,
  });
  const state = { child, stdout: '', stderr: '', messages: [], exited: false, code: null, error: null };
  child.stdout.on('data', data => { state.stdout += data; });
  child.stderr.on('data', data => { state.stderr += data; });
  child.stdin.on('error', error => { state.error = error; });
  child.on('message', message => state.messages.push(message));
  child.on('error', error => { state.error = error; });
  child.on('exit', code => { state.exited = true; state.code = code; });
  return state;
}
async function until(state, predicate, label, timeout = 7000) {
  const end = Date.now() + timeout;
  while (!predicate()) {
    assert(!state.error, String(state.error));
    assert(!state.exited, `REPL exited before ${label}: ${state.stderr || state.stdout.slice(-1800)}`);
    assert(Date.now() < end, `timed out at ${label}: ${state.stderr || state.stdout.slice(-1800)}`);
    await delay(20);
  }
}
const prompts = state => (state.stdout.match(/agent> /g) || []).length;
async function sendLine(state, line) {
  const before = prompts(state);
  state.child.stdin.write(line + '\n');
  await until(state, () => prompts(state) > before, line);
}
function sessionFile(root) {
  const directory = path.join(root, '.leerness/cache/agent-sessions');
  const names = fs.readdirSync(directory);
  assert.strictEqual(names.length, 1, 'expected one actual session file');
  assert(/^sess-.+\.jsonl$/.test(names[0]));
  return path.join(directory, names[0]);
}
function assertConversation(file) {
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepStrictEqual(rows.map(({ role, content }) => ({ role, content })), [
    { role: 'user', content: MESSAGE }, { role: 'assistant', content: REPLY },
  ]);
  assert(rows.every(row => typeof row.at === 'string' && !Number.isNaN(Date.parse(row.at))));
}
async function stop(state) {
  if (state.exited) return;
  state.child.kill();
  await until(state, () => state.exited, 'owned child termination', 3000);
}

async function entryScenario(state, root, fullLabel, http) {
  const label = fullLabel.replace(/-http$/, '');
  const report = () => state.messages.find(message => message.phase === 'done');
  const refusal = { 'entry-id-other': /model_pin_(needs_decision|change_requires_approval)/, 'entry-id-padded': /--id " T-existing " is not the id the ledger stores \("T-existing"\)/, 'entry-id-empty': /--id requires a non-empty value/ }[label];
  if (refusal) {
    await until(state, () => state.exited, 'refusal before the REPL starts', 15000);
    assert.strictEqual(state.code, 1, state.stdout.slice(-1500) + state.stderr);
    assert.match(state.stdout + state.stderr, refusal);
    assert.strictEqual(report().observations.providerStubs, 0);
    assert.strictEqual(report().observations.forbiddenProcesses, 0);
    if (http) assert.deepStrictEqual(http.requests, [], 'a refused REPL entry reached the provider over HTTP');
    const rows = readLedger(root);
    assert.deepStrictEqual(rows.map(row => row.event), ['model.pinned'], JSON.stringify(rows.map(row => [row.event, row.taskId])));
    assert.strictEqual(rows[0].pin.model, 'model-a');
    return;
  }
  await until(state, () => prompts(state) >= 1, 'first prompt', 15000);
  if (label === 'entry-roles' || label === 'entry-approved') {
    const calls = () => http.requests.filter(request => request.url === '/api/generate');
    if (label === 'entry-roles') {
      for (const line of [MESSAGE, ':role actor', 'worker turn', ':role reviewer', 'review again']) await sendLine(state, line);
      assert.deepStrictEqual(calls().map(call => call.model), ['review-model', 'model-a', 'review-model']);
      const rows = readLedger(root);
      assert.strictEqual(rows.filter(row => row.event === 'model.pinned').length, 2);
      const ends = rows.filter(row => row.event === 'execution.completed');
      assert.deepStrictEqual(ends.map(row => row.actualExecutor.model), ['review-model', 'model-a', 'review-model']);
      for (const end of ends.filter(row => row.actualExecutor.model === 'review-model')) {
        assert.strictEqual(end.requestedRole, 'reviewer');
        assert(rows.some(row => row.event === 'execution.started' && row.requestedRole === 'reviewer' && row.eventId === end.parentAttemptId && row.attemptId === end.attemptId));
      }
    } else {
      const changed = 'different fixture request';
      await sendLine(state, changed);
      assert.strictEqual(calls().length, 0);
      assert.strictEqual(readLedger(root).filter(row => row.event === 'execution.started').length, 0);
      await sendLine(state, MESSAGE);
      await sendLine(state, MESSAGE);
      assert.deepStrictEqual(calls().map(call => call.model), ['model-b']);
      assert(calls()[0].prompt.includes(MESSAGE) && !calls()[0].prompt.includes(changed));
      const starts = readLedger(root).filter(row => row.event === 'execution.started');
      assert.strictEqual(starts.length, 1);
      assert.strictEqual(starts[0].requestDigest, require('../lib/model-pin').requestDigest(MESSAGE));
    }
    state.child.stdin.end();
    await until(state, () => state.exited, 'scoped REPL close', 15000);
    assert.strictEqual(state.code, 0, state.stderr);
    assert.strictEqual(report().observations.forbiddenProcesses, 0);
    return;
  }
  if (label === 'entry-id-same') {
    await sendLine(state, MESSAGE);
    assert(state.stdout.includes(REPLY), state.stdout.slice(-1500));
  } else {
    for (const line of ['m1', 'm2', 'm3', 'm4', ':model fixture-model', 'm5', ':model other-model', ':model fixture-model', 'm6']) await sendLine(state, line);
    assert((state.stdout.match(/model_pin_retry_limit/g) || []).length >= 3, state.stdout.slice(-2500));
  }
  state.child.stdin.end();
  await until(state, () => state.exited, 'entry EOF close', 15000);
  assert.strictEqual(state.code, 0, state.stderr);
  const done = report();
  assert(done, state.stderr || 'missing completed lifecycle report');
  assert.strictEqual(done.observations.forbiddenProcesses, 0);
  const rows = readLedger(root);
  const runs = rows.filter(row => row.event.startsWith('execution.'));
  if (label === 'entry-id-same') {
    assert.strictEqual(done.observations.providerStubs, http ? 0 : 1);
    if (http) {
      const calls = http.requests.filter(request => request.method === 'POST' && request.url === '/api/generate');
      assert.strictEqual(calls.length, 1, JSON.stringify(http.requests));
      assert.strictEqual(calls[0].model, 'model-a');
      assert.deepStrictEqual(calls[0].ledgerAtCall, [['model.pinned', 'T-existing'], ['execution.started', 'T-existing']]);
    }
    assert.deepStrictEqual(rows.map(row => row.event), ['model.pinned', 'execution.started', 'execution.completed']);
    assert(rows.every(row => row.taskId === 'T-existing'), JSON.stringify(rows.map(row => row.taskId)));
    assert.strictEqual(rows[1].attemptId, rows[2].attemptId);
    assert.strictEqual(rows[2].actualExecutor.model, 'model-a');
  } else {
    assert.strictEqual(done.observations.providerStubs, 3);
    assert.strictEqual(rows.filter(row => row.event === 'model.pinned').length, 1);
    assert.strictEqual(runs.filter(row => row.event === 'execution.started').length, 3);
    assert.strictEqual(runs.filter(row => row.event === 'execution.failed').length, 3);
    assert.strictEqual(new Set(runs.map(row => row.taskId)).size, 1);
  }
}

async function scenario(arena, label) {
  const root = makeFixture(arena, label);
  if (label === 'entry-roles-http' || label === 'entry-approved-http') {
    const { ensurePin } = require('../lib/model-pin');
    const pin = (scope, model) => ensurePin(root, { taskId: 'T-existing', scope, provider: 'ollama', model, request: MESSAGE });
    pin('execution', 'model-a');
    if (label === 'entry-roles-http') {
      pin('review', 'review-model');
    } else {
      const approve = args => cp.spawnSync(process.execPath, [CLI, 'agents', 'approve-model-change', '--id', 'T-existing', ...args, '--json'], { cwd: root, encoding: 'utf8', windowsHide: true });
      const requested = approve(['--provider', 'ollama', '--model', 'model-b']);
      assert.strictEqual(requested.status, 1, requested.stdout + requested.stderr);
      const challenge = JSON.parse(requested.stdout);
      const confirmed = approve(['--request', challenge.requestId, '--human-reply', challenge.confirmationPhrase]);
      assert.strictEqual(confirmed.status, 0, confirmed.stdout + confirmed.stderr);
    }
  }
  const http = HTTP_LABELS.has(label) ? await httpStub(root) : null;
  const state = launch(root, http ? { LEERNESS_OLLAMA_BASE_URL: http.url, OLLAMA_HOST: http.url } : {});
  try {
    await until(state, () => state.messages.some(message => message.phase === 'ready'), 'readline ready');
    if (ENTRY[label]) { await entryScenario(state, root, label, http); return; }
    await sendLine(state, MESSAGE);
    if (PINNED[label]) {
      assert(!state.stdout.includes(REPLY), 'a pinned model produced a reply through a path that cannot carry it');
      assert(label === 'pinned-cli' ? /고정 모델 fixture-model: codex CLI 경로는 모델을 전달하지 못해 호출하지 않았습니다/.test(state.stdout)
        : /auto-fallback 생략: 모델 fixture-model 고정/.test(state.stdout), state.stdout.slice(-1500));
      state.child.stdin.end();
      await until(state, () => state.exited, 'pinned EOF close');
      assert.strictEqual(state.code, 0, state.stderr);
      const pinnedReport = state.messages.find(message => message.phase === 'done');
      assert(pinnedReport, state.stderr || 'missing completed lifecycle report');
      assert.strictEqual(pinnedReport.observations.providerStubs, label === 'pinned-cli' ? 0 : 1);
      assert.strictEqual(pinnedReport.observations.forbiddenProcesses, 0);
      const ledgerFile = path.join(root, '.leerness', 'execution-ledger.jsonl');
      const rows = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
      assert.deepStrictEqual(rows.map(row => row.event), label === 'pinned-cli' ? [] : ['model.pinned', 'execution.started', 'execution.failed']);
      if (label === 'pinned-ollama') {
        assert.strictEqual(rows[1].attemptId, rows[2].attemptId);
        assert.strictEqual(rows[2].actualExecutor.model, 'fixture-model');
      }
      return;
    }
    assert(state.stdout.includes(REPLY), 'local provider stub did not reply');
    const saved = label !== 'blocked-unsaved-save' && label !== 'healthy';
    if (saved) { await sendLine(state, '/save'); assertConversation(sessionFile(root)); }
    const outputStart = state.stdout.length;
    if (label === 'healthy') {
      const directory = path.join(root, '.leerness/cache/agent-sessions');
      assert(!fs.existsSync(directory) || fs.readdirSync(directory).length === 0, 'session was written before close');
      state.child.stdin.end();
      await until(state, () => state.exited, 'healthy EOF close');
      assert.strictEqual(state.code, 0, state.stderr);
      assertConversation(sessionFile(root));
    } else {
      makeIncompatible(root);  
      const before = snapshot(root);
      if (label === 'blocked-close') state.child.stdin.end();
      else state.child.stdin.write('/save\n');
      await until(state, () => state.exited, 'incompatible event rejection');
      assert.strictEqual(state.code, 1, state.stderr || state.stdout.slice(outputStart));
      assert(/Runtime layout (blocks writes|is incompatible)/.test(state.stdout.slice(outputStart) + state.stderr));
      assert(!/→.*agent-sessions|세션 저장:/.test(state.stdout.slice(outputStart)), 'rejected event claimed a save');
      assert.deepStrictEqual(snapshot(root), before, 'incompatible event changed fixture bytes or mtimes');
      if (!saved) assert(!fs.existsSync(path.join(root, '.leerness/cache/agent-sessions')));
    }
    const report = state.messages.find(message => message.phase === 'done');
    assert(report, state.stderr || 'missing completed lifecycle report');
    assert.strictEqual(report.exitCode, state.code);
    assert.strictEqual(report.observations.providerStubs, 1);
    assert.strictEqual(report.observations.startupContextStubs, 1);
    assert.strictEqual(report.observations.forbiddenProcesses, 0);
    assert(report.observations.gitQueries > 0, 'real compatibility discovery did not run');
    const expectedAdmissions = label === 'blocked-save' ? 4 : label === 'healthy' ? 2 : 3;
    assert.strictEqual(report.observations.admissions.length, expectedAdmissions);
    assert(report.observations.admissions.every(entry => entry.fresh && entry.ownRoot), 'each actual line/close event needs fresh admission');
  } finally { await stop(state); if (http) http.server.close(); }
}
function windowsTempAliasControl() {
  const environmentBefore = { ...process.env };
  const alias = tempParent.toUpperCase() !== tempParent ? tempParent.toUpperCase() : tempParent.toLowerCase();
  assert.notStrictEqual(alias, tempParent);
  assert.strictEqual(fs.realpathSync.native(alias), tempParent, 'temp alias must name the same real directory');
  const env = { ...environmentBefore };
  for (const name of ['TMP', 'TEMP']) {
    const key = Object.keys(env).find(candidate => candidate.toUpperCase() === name) || name;
    env[key] = alias;
  }
   
   
  const result = cp.spawnSync(process.execPath, [__filename, '--temp-alias-control'], {
    cwd: path.dirname(CLI), env, encoding: 'utf8', timeout: 45000, windowsHide: true,
  });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout || String(result.error));
  assert(result.stdout.includes('RUNTIME_REPL_PROBE ' + SCENARIOS.length + '/' + SCENARIOS.length + ' passed; skipped 0'));
  assert(Object.keys(process.env).length === Object.keys(environmentBefore).length
    && Object.entries(environmentBefore).every(([key, value]) => process.env[key] === value),
  'temp alias control changed the parent environment');
}
async function main() {
  const arena = fs.mkdtempSync(path.join(tempParent, PREFIX));
  const sources = [CLI, path.resolve(__dirname, '../lib/runtime-writes.js'), __filename];
  const before = sources.map(signature);
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  try {
    for (const label of SCENARIOS) {
      try { await scenario(arena, label); passed++; console.log(`PASS REPL ${label}`); }
      catch (error) { failed++; console.error(`FAIL REPL ${label}: ${error.stack}`); }
    }
    if (process.argv[2] !== '--temp-alias-control') {
      if (process.platform !== 'win32') { skipped++; console.log('SKIP REPL Windows temp path alias: Windows only'); }
      else {
        try { windowsTempAliasControl(); passed++; console.log('PASS REPL Windows temp path alias (all lifecycle controls)'); }
        catch (error) { failed++; console.error(`FAIL REPL Windows temp path alias: ${error.stack}`); }
      }
    }
    assert.deepStrictEqual(sources.map(signature), before, 'source bytes or mtimes changed during probe');
  } finally {
    assertArena(arena);
    fs.rmSync(arena, { recursive: true, force: true });
  }
  console.log(`RUNTIME_REPL_PROBE ${passed}/${passed + failed} passed; skipped ${skipped}`);
  if (failed) process.exitCode = 1;
}

const task = process.argv[2] === '--child' ? childMain(process.argv[3]) : main();
task.catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});
