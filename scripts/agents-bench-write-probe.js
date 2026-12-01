'use strict';
require('./temp-cleanup').trackTemp(module);
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { removeTree } = require('./temp-cleanup');

if (module.parent && process.env.LEERNESS_TEST_BENCH_LIFECYCLE) {
  installLifecycleFixture(process.env.LEERNESS_TEST_BENCH_LIFECYCLE, process.env.LEERNESS_TEST_BENCH_TRACE);
  return;
}

// Preloaded only in a disposable CLI process. Keep real admission, locks, collector and ledger.
function installLifecycleFixture(scenario, trace) {
  assert.ok(['unconfirmed', 'release-error'].includes(scenario));
  const locks = require('../lib/state-lock');
  const portable = require('../lib/portable-process');
  const { EventEmitter } = require('node:events');
  const { PassThrough, Writable } = require('node:stream');
  const record = event => fs.appendFileSync(trace, JSON.stringify(event) + '\n');
  let child;
  const lock = locks.withStateLock;
  locks.withStateLock = function (file, body, options) {
    const result = lock(file, body, options);
    if (scenario === 'release-error' && child && result?.child === child && path.basename(file) === 'policy.json') {
      record({ event: 'release-error' });
      throw new Error('Injected error after releasing the policy lock');
    }
    return result;
  };
  portable.spawnPortable = function (file, argv) {
    assert.equal(child, undefined, 'one authorized child');
    assert.ok(argv.includes('workspace-write'));
    record({ event: 'spawn' });
    child = new EventEmitter();
    child.pid = 101; // Synthetic child handle. kill() never signals an OS process.
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new Writable({ write(chunk, encoding, done) {
      record({ event: 'input', text: chunk.toString('utf8') }); done();
    } });
    child.kill = () => {
      record({ event: 'stop' });
      if (scenario === 'release-error') setImmediate(() => {
        child.emit('exit', null, 'SIGTERM'); child.emit('close', null, 'SIGTERM');
      });
      return true;
    };
    child.unref = () => {};
    return child;
  };
}

if (process.argv[2] === '--approval-unit-worker') {
  approvalUnitWorker().catch(error => { console.error(error.stack); process.exitCode = 1; });
  return;
}

async function approvalUnitWorker() {
  const { requestApproval, consumeApproval } = require('../lib/bench-write-approval');
  const root = process.argv[3], scenario = process.argv[4];
  const scope = { taskId: 'T-UNIT', task: 'A signed fixture request.', model: 'fixed-unit-model', pinId: 'unit-pin' };
  const grant = await requestApproval(root, scope, { allowStdin: true });
  if (scenario === 'single-use') {
    assert.throws(() => consumeApproval(root, scope, Object.freeze({})), { code: 'E_BENCH_WRITE_APPROVAL_GRANT' });
    consumeApproval(root, scope, grant);
    assert.throws(() => consumeApproval(root, scope, grant), { code: 'E_BENCH_WRITE_APPROVAL_GRANT' });
  } else if (scenario === 'scope') {
    assert.throws(() => consumeApproval(root, { ...scope, taskId: 'T-UNRELATED' }, grant), { code: 'E_BENCH_WRITE_APPROVAL_SCOPE' });
    assert.throws(() => consumeApproval(root, scope, grant), { code: 'E_BENCH_WRITE_APPROVAL_GRANT' });
  } else if (scenario === 'expiry') {
    const realNow = Date.now;
    // Advance only after a genuine signed grant, inside this disposable worker.
    Date.now = () => realNow() + 120001;
    try { assert.throws(() => consumeApproval(root, scope, grant), { code: 'E_BENCH_WRITE_APPROVAL_EXPIRED' }); }
    finally { Date.now = realNow; }
  } else throw new Error('unknown approval unit scenario');
  console.log(JSON.stringify({ ok: true, scenario }));
}

const CLI = path.resolve(__dirname, '../bin/leerness.js');
const PREFIX = 'LEERNESS_BENCH_WRITE_APPROVAL ';
const MODEL = 'bench-codex-fixed-model';
const TASK = 'Update only fixture.txt with the requested fixture content.';
const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-bench-write-'));
const tests = [];
let sequence = 0;
const test = (name, run) => tests.push({ name, run });
const jsonFile = (file, value) => fs.writeFileSync(file, JSON.stringify(value) + '\n');

function containerHome() {
  assert.equal(process.env.LEERNESS_BENCH_CONTAINER_HOME, '1', 'container mode needs explicit fixture opt-in');
  assert.equal(process.platform, 'linux');
  assert.ok(fs.existsSync('/.dockerenv'), 'container mode is Docker-only');
  const user = os.userInfo();
  assert.equal(user.username, 'node'); assert.equal(user.homedir, '/home/node');
  assert.ok(user.uid > 0, 'use the unprivileged node user');
  const home = fs.realpathSync.native(user.homedir), stat = fs.lstatSync(user.homedir);
  assert.equal(home, user.homedir); assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
  assert.equal(stat.uid, user.uid); assert.equal(stat.mode & 0o777, 0o700);
  assert.ok(fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(line => {
    const [mount, type] = line.split(' - ');
    return mount.split(' ')[4] === home && type?.split(' ')[0] === 'tmpfs';
  }), 'actual OS home must be a dedicated tmpfs mount');
  const marker = '.leerness-bench-container-fixture';
  assert.deepEqual(fs.readdirSync(home), [marker], 'synthetic OS home must contain only the runner marker');
  const markerStat = fs.lstatSync(path.join(home, marker));
  assert.ok(markerStat.isFile() && !markerStat.isSymbolicLink());
  assert.equal(markerStat.nlink, 1); assert.equal(markerStat.uid, user.uid);
  assert.equal(fs.readFileSync(path.join(home, marker), 'utf8'), 'LEERNESS_BENCH_WRITE_CONTAINER_HOME_V1\n');
  return home;
}

function fixture({ tier = 'shell-write', enforce = true, key = true, realOsHome = false } = {}) {
  const base = path.join(arena, String(++sequence));
  const root = path.join(base, 'project'), home = realOsHome ? containerHome() : path.join(base, 'home'), bin = path.join(base, 'bin');
  for (const dir of [path.join(root, '.leerness'), path.join(home, '.leerness'), bin]) fs.mkdirSync(dir, { recursive: true });
  const callsFile = path.join(base, 'provider-calls.jsonl');
  const preload = path.join(base, 'synthetic-home.cjs');
  // This fixture changes only os.userInfo's home. Authorization and transport are real.
  fs.writeFileSync(preload, `const os=require('node:os');const home=${JSON.stringify(home)};const original=os.userInfo;os.userInfo=function(options){const info=original.call(this,options);return {...info,homedir:Buffer.isBuffer(info.homedir)?Buffer.from(home):home};};\n`);
  for (const provider of ['codex', 'claude']) {
    const script = path.join(bin, provider + '.js');
    fs.writeFileSync(script, `#!/usr/bin/env node\n'use strict';const fs=require('node:fs');const args=process.argv.slice(2);const finish=input=>{fs.appendFileSync(${JSON.stringify(callsFile)},JSON.stringify({provider:${JSON.stringify(provider)},args,cwd:process.cwd(),input})+'\\n');process.stdout.write(args.includes('--version')?'fixture-provider 1.0\\n':'fixture response\\n');};if(args.includes('--version'))finish(null);else{const chunks=[];process.stdin.on('data',chunk=>chunks.push(chunk));process.stdin.on('end',()=>finish(Buffer.concat(chunks).toString('utf8')));process.stdin.resume();}\n`);
    if (process.platform === 'win32') {
      fs.writeFileSync(path.join(bin, provider + '.cmd'), `@ECHO off\r\n"${process.execPath}" "%dp0%\\${provider}.js" %*\r\n`);
    } else {
      fs.copyFileSync(script, path.join(bin, provider));
      fs.chmodSync(path.join(bin, provider), 0o700);
    }
  }
  const pair = crypto.generateKeyPairSync('ed25519');
  const keyFile = path.join(home, '.leerness', 'bench-write-approver.pem');
  if (key) fs.writeFileSync(keyFile, pair.publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  const policyFile = path.join(root, '.leerness', 'policy.json');
  jsonFile(policyFile, { schemaVersion: 1, allowedTier: tier, enforce });
  fs.writeFileSync(path.join(root, 'fixture.txt'), 'preserved fixture\n');
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/^(?:LEERNESS_|CODEX_|OPENAI_|ANTHROPIC_|GEMINI_|NPM_CONFIG_|NODE_OPTIONS$|NODE_PATH$)/i.test(name)) delete env[name];
  }
  Object.assign(env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: home, XDG_STATE_HOME: home,
    LEERNESS_INTERNAL: '1', LEERNESS_OFFLINE: '1', LEERNESS_NO_BANNER: '1', LEERNESS_NO_PROMPT: '1',
    LEERNESS_NO_DRIFT_CHECK: '1', LEERNESS_NO_STALE_CHECK: '1', LEERNESS_ENABLE_CODEX: '1', LEERNESS_ENABLE_CLAUDE: '1' });
  for (const id of ['AGY', 'GROK', 'OPENCODE', 'QWEN', 'AIDER', 'GOOSE', 'COPILOT', 'OLLAMA']) env['LEERNESS_ENABLE_' + id] = '0';
  const pathKey = Object.keys(env).find(name => name.toLowerCase() === 'path') || 'PATH';
  env[pathKey] = [bin, path.dirname(process.execPath), env[pathKey] || ''].join(path.delimiter);
  return { base, root, home, bin, keyFile, policyFile, pair, preload, realOsHome, env, callsFile,
    calls: () => fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [],
    sign: bytes => crypto.sign(null, bytes, pair.privateKey).toString('base64') };
}

function parseJson(text) {
  try { return JSON.parse(text.trim()); } catch {}
  // Legacy read-only bench writes a human preamble before its JSON result.
  for (let at = text.indexOf('{'); at >= 0; at = text.indexOf('{', at + 1)) {
    try { return JSON.parse(text.slice(at).trim()); } catch {}
  }
  return null;
}

function run(f, args, { approve = true, input = '', cwd = f.root, onChallenge, entry = CLI, lifecycle } = {}) {
  return new Promise((resolve, reject) => {
    const preload = f.realOsHome ? [] : ['--require', f.preload];
    const env = { ...f.env };
    if (lifecycle) {
      preload.push('--require', __filename);
      env.LEERNESS_TEST_BENCH_LIFECYCLE = lifecycle;
      env.LEERNESS_TEST_BENCH_TRACE = path.join(f.base, 'lifecycle.jsonl');
    }
    const child = cp.spawn(process.execPath, [...preload, entry, ...args], {
      cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    let stdout = '', stderr = '', pending = '', timedOut = false, callbackError = null;
    const challenges = [];
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 30000);
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') callbackError = error; });
    child.stdout.on('data', bytes => { stdout += bytes; });
    child.stderr.on('data', bytes => {
      stderr += bytes; pending += bytes;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).replace(/\r$/, ''); pending = pending.slice(end + 1);
        if (!line.startsWith(PREFIX)) continue;
        const encoded = line.slice(PREFIX.length), signingBytes = Buffer.from(encoded, 'base64');
        challenges.push({ encoded, signingBytes });
        if (!approve) continue;
        Promise.resolve().then(async () => {
          const reply = onChallenge ? await onChallenge(signingBytes, f, challenges.length) : f.sign(signingBytes);
          child.stdin.end((reply == null ? '' : reply) + '\n');
        }).catch(error => { callbackError = error; child.stdin.end(); });
      }
    });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', status => {
      clearTimeout(timer);
      if (callbackError) return reject(callbackError);
      resolve({ status, stdout, stderr, json: parseJson(stdout), challenges, timedOut, text: stdout + stderr });
    });
    if (!approve || !args.includes('--approval-stdin')) child.stdin.end(input);
  });
}

async function pin(f, { task = TASK, id = 'T-BENCH', provider = 'codex', model = MODEL, role } = {}) {
  const r = await run(f, ['agents', 'pin', '--path', f.root, '--id', id, '--provider', provider, '--model', model,
    '--source', 'cli-arg', '--json', ...(role ? ['--role', role] : []), '--', task], { approve: false });
  assert.equal(r.status, 0, r.text);
  assert.equal(r.json?.pin?.model, model, r.text);
  assert.equal(f.calls().length, 0, 'pin must not probe or invoke a provider');
  return r.json;
}

function bench(f, { task = TASK, id = 'T-BENCH', only = 'codex', approval = true, write = true, timeout = '5', flags = [], literal = true, ...options } = {}) {
  const args = ['agents', 'bench', '--path', f.root, '--json', '--timeout', timeout];
  if (id !== null) args.push('--id', id);
  if (write) args.push('--write');
  if (only !== null) args.push('--only', only);
  if (approval) args.push('--approval-stdin');
  args.push(...flags, ...(literal ? ['--', task] : [task]));
  return run(f, args, options);
}

function denied(f, r, codes) {
  assert.equal(r.timedOut, false, 'denial must not hang');
  assert.equal(r.status, 1, r.text);
  assert.ok(r.json && typeof r.json.code === 'string', 'denial needs a structured failure code: ' + r.text);
  if (codes) assert.match(r.json.code.toLowerCase(), codes, r.text);
  assert.deepEqual(f.calls(), [], 'denied write must have zero provider calls, including version/auth checks');
  assert.equal(fs.readFileSync(path.join(f.root, 'fixture.txt'), 'utf8'), 'preserved fixture\n');
}

function allowed(f, r, task = TASK) {
  assert.equal(r.timedOut, false);
  assert.equal(r.status, 0, r.text);
  assert.equal(r.challenges.length, 1, 'one live approval challenge');
  const calls = f.calls(), execution = calls.filter(call => !call.args.includes('--version'));
  assert.equal(execution.length, 1, JSON.stringify(calls));
  assert.equal(execution[0].provider, 'codex');
  assert.ok(calls.every(call => call.provider === 'codex'), 'no alternate provider probes');
  const { args, cwd } = execution[0];
  const workspace = fs.realpathSync.native(f.root);
  assert.equal(fs.realpathSync.native(cwd), workspace);
  assert.ok(args.indexOf('exec') >= 0);
  assert.equal(args[args.indexOf('--ask-for-approval') + 1], 'never', JSON.stringify(args));
  assert.ok(args.indexOf('--ask-for-approval') < args.indexOf('exec'));
  assert.equal(args[args.indexOf('--model') + 1], MODEL, JSON.stringify(args));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'workspace-write', JSON.stringify(args));
  for (const setting of ['writable_roots=[]', 'network_access=false', 'exclude_tmpdir_env_var=true', 'exclude_slash_tmp=true']) {
    assert.ok(args.includes('sandbox_workspace_write.' + setting), JSON.stringify(args));
  }
  assert.equal(fs.realpathSync.native(args[args.indexOf('--cd') + 1]), workspace);
  assert.ok(!args.some(value => /dangerously|bypass|yolo|skip-permissions/.test(value)), JSON.stringify(args));
  const separator = args.indexOf('--');
  assert.ok(separator > 0, 'provider options end before the task');
  assert.deepEqual(args.slice(separator + 1), ['-']);
  assert.equal(execution[0].input, task, 'exact task bytes are supplied over stdin');
  assert.equal(r.json?.results?.length, 1, r.text);
  assert.equal(r.json.results[0].model, MODEL, r.text);
  assert.equal(r.json.results[0].identitySource, 'cli-model-argument', r.text);
  const challenge = JSON.parse(r.challenges[0].signingBytes.toString('utf8'));
  assert.equal(challenge.provider, 'codex'); assert.equal(challenge.sandbox, 'workspace-write');
  assert.equal(challenge.workspace.realpath, workspace);
  assert.equal(challenge.scope.task, task); assert.equal(challenge.scope.model, MODEL);
  const pins = fs.readFileSync(path.join(f.root, '.leerness', 'execution-ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
    .filter(event => event.event === 'model.pinned');
  assert.ok(pins.some(event => event.taskId === challenge.scope.taskId && event.pin.pinId === challenge.scope.pinId));
}

test('authorized exact-task write uses fixed model, workspace sandbox and canonical cwd', async () => {
  const f = fixture(); await pin(f); allowed(f, await bench(f));
});
test('advisory policy still permits an explicitly granted shell-write tier', async () => {
  const f = fixture({ enforce: false }); await pin(f); allowed(f, await bench(f));
});
test('project provider override cannot substitute another executable for host Codex', async () => {
  const f = fixture();
  jsonFile(path.join(f.root, '.leerness', 'providers.json'), { schemaVersion: 1, providers: [{
    id: 'codex', bin: path.join(f.bin, process.platform === 'win32' ? 'claude.cmd' : 'claude'),
    envFlag: 'LEERNESS_ENABLE_CODEX', versionArgs: ['--version'], desc: 'fixture override',
  }] });
  await pin(f); allowed(f, await bench(f));
});
for (const flag of ['--model', '-m']) test('explicit matching model ' + flag + ' agrees with the execution pin', async () => {
  const f = fixture(); await pin(f); allowed(f, await bench(f, { flags: [flag, MODEL] }));
});
test('task option-looking text remains one literal provider argument', async () => {
  const task = '--model other --sandbox danger --write 한글 🐝';
  const f = fixture(); await pin(f, { task }); allowed(f, await bench(f, { task }), task);
});
test('task consisting of a single dash is sent as exact stdin content', async () => {
  const f = fixture(); await pin(f, { task: '-' }); allowed(f, await bench(f, { task: '-' }), '-');
});
test('root selected through --path is used instead of the caller cwd', async () => {
  const f = fixture(); await pin(f);
  const caller = path.join(f.base, 'caller'); fs.mkdirSync(caller);
  allowed(f, await bench(f, { cwd: caller }));
});
test('write without approval transport is refused before any provider calls', async () => {
  const f = fixture(); await pin(f); denied(f, await bench(f, { approval: false }), /approval/);
});
test('approval stdin EOF is refused before any provider calls', async () => {
  const f = fixture(); await pin(f); denied(f, await bench(f, { approve: false }), /approval/);
});
test('missing pinned approver key is refused before any provider calls', async () => {
  const f = fixture({ key: false }); await pin(f); denied(f, await bench(f), /approval/);
});
test('malformed approval response is refused', async () => {
  const f = fixture(); await pin(f); denied(f, await bench(f, { onChallenge: () => 'invalid signature!' }), /approval/);
});
test('signature from an unrelated approver is refused', async () => {
  const f = fixture(), other = crypto.generateKeyPairSync('ed25519'); await pin(f);
  denied(f, await bench(f, { onChallenge: bytes => crypto.sign(null, bytes, other.privateKey).toString('base64') }), /approval/);
});
for (const enforce of [true, false]) test('insufficient project-write tier is refused with enforce=' + enforce, async () => {
  const f = fixture({ tier: 'project-write', enforce }); await pin(f); denied(f, await bench(f), /policy|tier/);
});
test('missing task id is refused without generating a write identity', async () => {
  const f = fixture(); await pin(f); denied(f, await bench(f, { id: null }), /task|id|pin/);
});
test('missing execution pin is refused before provider probes', async () => {
  const f = fixture(); denied(f, await bench(f), /pin/);
});
test('pin from another task id cannot authorize this write', async () => {
  const f = fixture(); await pin(f, { id: 'T-OTHER' }); denied(f, await bench(f), /pin/);
});
test('same id with a different request cannot reuse its execution pin', async () => {
  const f = fixture(); await pin(f, { task: 'An unrelated original request.' }); denied(f, await bench(f), /pin|request/);
});
test('review-scoped pin cannot authorize execution', async () => {
  const f = fixture(); await pin(f, { role: 'reviewer' }); denied(f, await bench(f), /pin/);
});
test('another provider pin cannot authorize Codex write', async () => {
  const f = fixture(); await pin(f, { provider: 'claude' }); denied(f, await bench(f), /pin|provider/);
});
for (const flag of ['--model', '-m']) test('mismatching explicit model ' + flag + ' cannot replace the pin', async () => {
  const f = fixture(); await pin(f); denied(f, await bench(f, { flags: [flag, 'unapproved-model'] }), /pin|model/);
});
for (const only of [null, 'codex,claude', 'claude', 'missing-provider']) test('write target ' + String(only) + ' cannot fan out or substitute', async () => {
  const f = fixture(); await pin(f); denied(f, await bench(f, { only }), /provider|target|only|selector/);
});
test('lowered policy while awaiting human approval is rechecked', async () => {
  const f = fixture(); await pin(f);
  denied(f, await bench(f, { onChallenge: bytes => {
    jsonFile(f.policyFile, { schemaVersion: 1, allowedTier: 'read-only', enforce: false }); return f.sign(bytes);
  } }), /policy|tier|changed/);
});
test('changed same-id request pin while awaiting approval is rechecked', async () => {
  const f = fixture(); await pin(f);
  denied(f, await bench(f, { onChallenge: async bytes => {
    await pin(f, { task: 'Changed request during approval.' }); return f.sign(bytes);
  } }), /pin|request|changed/);
});
test('replaced approver key while awaiting approval is refused', async () => {
  const f = fixture(); await pin(f);
  denied(f, await bench(f, { onChallenge: bytes => {
    const other = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(f.keyFile, other.publicKey.export({ type: 'spki', format: 'pem' })); return f.sign(bytes);
  } }), /approval|changed/);
});
test('signature for another task cannot satisfy this live challenge', async () => {
  const f = fixture(); await pin(f, { id: 'T-FIRST' }); await pin(f, { id: 'T-SECOND' });
  let signature;
  const first = await bench(f, { id: 'T-FIRST', onChallenge: bytes => (signature = f.sign(bytes)) }); allowed(f, first);
  fs.unlinkSync(f.callsFile);
  denied(f, await bench(f, { id: 'T-SECOND', onChallenge: () => signature }), /approval/);
});
test('approval signature cannot be replayed for the same task and request', async () => {
  const f = fixture(); await pin(f); let signature;
  allowed(f, await bench(f, { onChallenge: bytes => (signature = f.sign(bytes)) })); fs.unlinkSync(f.callsFile);
  denied(f, await bench(f, { onChallenge: () => signature }), /approval/);
});
test('signature is verified against exact challenge bytes, including trailing bytes', async () => {
  const f = fixture(); await pin(f);
  denied(f, await bench(f, { onChallenge: bytes => f.sign(Buffer.concat([bytes, Buffer.from('\n')])) }), /approval/);
});
for (const scenario of ['single-use', 'scope', 'expiry']) test('approval module ' + scenario + ' is enforced with a genuine signed grant', async () => {
  const f = fixture();
  const r = await run(f, ['--approval-unit-worker', f.root, scenario, '--approval-stdin'], { entry: __filename });
  assert.equal(r.status, 0, r.text); assert.equal(r.json?.ok, true, r.text);
  assert.equal(r.challenges.length, 1); assert.deepEqual(f.calls(), []);
});
test('read-only default provider bench retains its existing no-approval flow', async () => {
  const f = fixture({ tier: 'shell-read' });
  const literalTask = '--help';
  const r = await bench(f, { task: literalTask, write: false, approval: false, only: null, id: null });
  assert.equal(r.status, 0, r.text); assert.equal(r.challenges.length, 0);
  const executions = f.calls().filter(call => !call.args.includes('--version'));
  assert.deepEqual(executions.map(call => call.provider).sort(), ['claude', 'codex']);
  assert.deepEqual(executions.find(call => call.provider === 'codex').args, ['exec', '--skip-git-repo-check', '--', literalTask]);
  for (const call of executions) assert.ok(!call.args.some(value => /dangerously|workspace-write|yolo/.test(value)));
  assert.equal(fs.readFileSync(path.join(f.root, 'fixture.txt'), 'utf8'), 'preserved fixture\n');
});
for (const flag of ['--provider', '--to']) test('ambiguous Codex write selector ' + flag + ' is refused', async () => {
  const f = fixture(); await pin(f);
  denied(f, await bench(f, { flags: [flag, 'claude'] }), /selector/);
});
for (const scenario of ['unconfirmed', 'release-error']) test('child lifecycle ' + scenario, async () => {
  const f = fixture(); await pin(f);
  const r = await bench(f, { lifecycle: scenario, timeout: '1' });
  assert.equal(r.timedOut, false); assert.equal(r.status, 1, r.text);
  assert.equal(r.challenges.length, 1);
  const result = r.json?.results?.[0];
  assert.equal(result?.ok, false, r.text); assert.equal(result.terminationRequested, true, r.text);
  assert.equal(result.auditWritten, true, r.text);
  const trace = fs.readFileSync(path.join(f.base, 'lifecycle.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(trace.filter(e => e.event === 'spawn').length, 1);
  assert.equal(trace.filter(e => e.event === 'stop').length, 1);
  const input = trace.filter(e => e.event === 'input').map(e => e.text).join('');
  const ledger = fs.readFileSync(path.join(f.root, '.leerness', 'execution-ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const started = ledger.find(e => e.event === 'execution.started');
  assert.ok(started?.attemptId);
  if (scenario === 'release-error') {
    assert.ok(trace.some(e => e.event === 'release-error'));
    assert.equal(input, ''); assert.equal(result.errorCode, 'bench_write_lock_release_failed');
    assert.equal(result.terminationConfirmed, true);
    assert.ok(ledger.some(e => e.event === 'execution.failed' && e.attemptId === started.attemptId));
  } else {
    assert.equal(input, TASK); assert.equal(result.errorCode, 'timeout'); assert.equal(result.terminationConfirmed, false);
    assert.ok(ledger.some(e => e.event === 'execution.partial' && e.attemptId === started.attemptId));
    assert.ok(!ledger.some(e => ['execution.completed','execution.failed'].includes(e.event) && e.attemptId === started.attemptId));
    const retry = await bench(f);
    denied(f, retry, /model_pin_execution_uncertain/); assert.equal(retry.challenges.length, 0);
  }
});
if (process.argv.includes('--container-os-home')) test('container actual OS home resolves external approval authority without a preload', async () => {
  const f = fixture({ realOsHome: true });
  const directory = path.join(f.home, '.leerness'), original = fs.lstatSync(directory);
  try { await pin(f); allowed(f, await bench(f)); }
  finally {
    assert.equal(fs.realpathSync.native(f.home), '/home/node');
    const current = fs.lstatSync(directory);
    assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    assert.deepEqual(fs.readdirSync(directory), ['bench-write-approver.pem']);
    fs.unlinkSync(f.keyFile); fs.rmdirSync(directory);
  }
});

(async () => {
  const filter = process.argv.find(value => value.startsWith('--filter='))?.slice('--filter='.length);
  const selected = filter ? tests.filter(entry => entry.name.includes(filter)) : tests;
  assert.ok(selected.length, 'filter must select at least one test');
  let passed = 0;
  for (const entry of selected) {
    try { await entry.run(); passed++; console.log('PASS ' + entry.name); }
    catch (error) { console.error('FAIL ' + entry.name + '\n' + error.stack); }
  }
  console.log(`Tests: ${passed}/${selected.length} passed`);
  process.exitCode = passed === selected.length ? 0 : 1;
})().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(() => {
  const actual = fs.realpathSync(arena), temp = fs.realpathSync(os.tmpdir());
  assert.equal(path.dirname(actual).toLowerCase(), temp.toLowerCase());
  assert.ok(path.basename(actual).startsWith('leerness-bench-write-'));
  removeTree(actual, { recursive: true, force: true });
});
