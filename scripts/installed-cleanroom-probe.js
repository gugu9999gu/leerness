#!/usr/bin/env node
'use strict';
require('./temp-cleanup').trackTemp(module);  

 
 
 

const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { childDiagnostics } = require('./e2e-child-diagnostics');

const sourceRoot = path.resolve(__dirname, '..');
const tempRoot = require.main === module ? fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-installed-cleanroom-')) : os.tmpdir();
const packDir = path.join(tempRoot, 'packs');
const consumer = path.join(tempRoot, 'consumer');
const project = path.join(tempRoot, 'project');
const legacy = path.join(tempRoot, 'legacy-project');
const expectedVersion = require(path.join(sourceRoot, 'package.json')).version;
let failed = 0;
let total = 0;

function check(label, condition, detail = '') {
  total += 1;
  const ok = Boolean(condition);
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${label}${!ok && detail ? `: ${detail}` : ''}\n`);
  if (!ok) failed += 1;
  return ok;
}

function runNode(script, args = [], options = {}) {
  return cp.spawnSync(process.execPath, [script, ...args], {
    cwd: options.cwd || consumer,
    encoding: 'utf8',
    timeout: options.timeout || 180000,
    env: {
      ...process.env,
      LEERNESS_OFFLINE: '1',
      LEERNESS_NO_PROMPT: '1',
      LEERNESS_NO_AUTOCHCP: '1',
      LEERNESS_NO_DRIFT_CHECK: '1',
      ...options.env,
    },
  });
}

function npmCliPath() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean);
  try { candidates.push(require.resolve('npm/bin/npm-cli.js')); } catch {}
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error(`npm CLI not found; checked: ${candidates.join(', ')}`);
  return found;
}

function runNpm(args, cwd = tempRoot, timeout = 300000) {
  return runNode(npmCliPath(), args, { cwd, timeout, env: { npm_config_update_notifier: 'false' } });
}

function parseJson(text) {
  try { return JSON.parse(String(text || '').trim()); } catch { return null; }
}

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value, 'utf8');
}

const PRESENCE_CONTROL_ENV = new Set([
  'CI', 'GITHUB_ACTIONS', 'LEERNESS_NO_SESSION_PRESENCE', 'LEERNESS_HOOK', 'LEERNESS_INTERNAL',
  'CLAUDE_CODE_CHILD_SESSION', 'LEERNESS_MCP_ADDRESS_EXPLICIT', 'LEERNESS_SESSION_ID',
  'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_HOST_SESSION_ID', 'CODEX_THREAD_ID',
].map((key) => key.toLowerCase()));

function isolatedHandoffEnv(sessionId) {
   
   
   
   
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (PRESENCE_CONTROL_ENV.has(key.toLowerCase())) delete env[key];
  }
  return {
    ...env,
    LEERNESS_OFFLINE: '1',
    LEERNESS_NO_PROMPT: '1',
    LEERNESS_NO_AUTOCHCP: '1',
    LEERNESS_SESSION_ID: sessionId,
  };
}

function spawnHandoff(cli, sessionId, {
  root = project, env = isolatedHandoffEnv, execFile = cp.execFile, startTimer = setTimeout,
} = {}) {
  return new Promise((resolve) => {
    const timeoutMs = 180000;
    const started = Date.now();
    let timedOut = false;
    let settled = false;
     
    const timer = startTimer(() => { timedOut = true; }, timeoutMs);
    const finish = (error, stdout = '', stderr = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ sessionId, status: error ? (typeof error.code === 'number' ? error.code : null) : 0,
        signal: error?.signal || null, error: error || null, timedOut,
        elapsedMs: Date.now() - started, timeoutMs, stdout, stderr });
    };
    try {
       
       
      const child = execFile(process.execPath,
        [cli, 'handoff', root, '--record', '--quiet', '--no-drift-check'], {
          cwd: root, env: env(sessionId), shell: false,
          timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
          encoding: 'utf8', windowsHide: true,
        }, finish);
      child.stdin.end();
    } catch (error) { finish(error); }
  });
}

async function checkHandoffSessions(project, cli, spawn = spawnHandoff) {
  const sessionIds = ['cleanroom-codex-01', 'cleanroom-claude-01', 'cleanroom-cursor-01', 'cleanroom-agent-04'];

  const handoffs = await Promise.all(sessionIds.map((id) => spawn(cli, id, { root: project })));
  const sessionsDir = path.join(project, '.leerness', 'cache', 'sessions');
  const observedSessions = Object.fromEntries(sessionIds.map((id) => {
    const file = path.join(sessionsDir, `${id}.json`);
    if (!fs.existsSync(file)) return [id, null];
    try { return [id, JSON.parse(fs.readFileSync(file, 'utf8'))]; }
    catch (error) { return [id, { readError: String(error && error.message || error) }]; }
  }));
  const isolated = sessionIds.every((id) => {
    const record = observedSessions[id];
    return record && record.sessionKey === id && record.handoffCount === 1
      && Array.isArray(record.handoffHistory) && record.handoffHistory.length === 1;
  });
  return {
    handoffs, observedSessions,
    ok: handoffs.every(item => item.status === 0 && !item.error && !item.signal && !item.timedOut) && isolated,
  };
}

async function prepareInstalled() {
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(consumer, { recursive: true });
  write(path.join(consumer, 'package.json'), JSON.stringify({
    name: 'leerness-cleanroom-consumer',
    private: true,
    version: '0.0.0',
  }, null, 2) + '\n');

  const packed = runNpm(['pack', sourceRoot, '--ignore-scripts', '--json', '--pack-destination', packDir]);
  const packJson = parseJson(packed.stdout);
  const tarName = Array.isArray(packJson) && packJson[0] && packJson[0].filename;
  const tarball = tarName ? path.join(packDir, tarName) : '';
  check('npm pack creates a parseable tarball', packed.status === 0 && tarball && fs.existsSync(tarball),
    `exit=${packed.status} ${packed.stderr || packed.stdout}`);
  if (!tarball || !fs.existsSync(tarball)) return;

  const installed = runNpm([
    'install', tarball, '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false',
  ], consumer);
  check('packed artifact installs into a separate consumer', installed.status === 0,
    `exit=${installed.status} ${installed.stderr || installed.stdout}`);
  if (installed.status !== 0) return;
  check('npm installation creates no .env or publishing-token template',
    !fs.existsSync(path.join(consumer, '.env'))
      && !fs.existsSync(path.join(consumer, 'node_modules', 'leerness', '.env'))
      && !fs.existsSync(path.join(consumer, 'node_modules', 'leerness', '.env.example')),
    'npm installation must not create .env or distribute npm publishing credentials.');

  const installedRoot = path.join(consumer, 'node_modules', 'leerness');
  const cli = path.join(installedRoot, 'bin', 'leerness.js');
  const commandSurface = path.join(installedRoot, 'scripts', 'e2e-command-surface.js');
  const installedPackage = JSON.parse(fs.readFileSync(path.join(installedRoot, 'package.json'), 'utf8'));
  check('installed package and CLI match the release version',
    installedPackage.version === expectedVersion && fs.existsSync(cli),
    `expected=${expectedVersion} actual=${installedPackage.version}`);

  const host = runNode('-e', [`
    const assert = require('node:assert/strict');
    const writer = process.stdout.write, listeners = process.listeners('exit');
    const warnings = process.listeners('warning'), options = process.env.NODE_OPTIONS;
    for (const name of ['leerness', 'leerness/lib/review-control', 'leerness/lib/github-login']) {
      assert.ok(require(name));
      assert.equal(process.stdout.write, writer);
      assert.deepEqual(process.listeners('exit'), listeners);
      assert.deepEqual(process.listeners('warning'), warnings);
      assert.equal(process.env.NODE_OPTIONS, options);
    }
    process.exitCode = 23;
  `, '--', '--json']);
  check('installed imports preserve host stdout, exit listeners and exit status',
    host.status === 23 && host.stdout === '' && host.stderr === '', `exit=${host.status} ${host.stderr || host.stdout}`);
  const invalid = runNode(cli, ['agent-mode', '__unknown_mode__', '--json']);
  const failure = parseJson(invalid.stdout);
  check('installed CLI reports one JSON error with a failing exit code',
    invalid.status === 1 && failure?.ok === false && failure.code === 'error' && failure.error.includes('__unknown_mode__'),
    `exit=${invalid.status} ${invalid.stdout} ${invalid.stderr}`);

  const version = runNode(cli, ['--version']);
  check('installed CLI reports the release version',
    version.status === 0 && version.stdout.trim() === expectedVersion,
    `exit=${version.status} stdout=${version.stdout.trim()} stderr=${version.stderr.trim()}`);

   
   
  const selftest = runNode(cli, ['selftest', '--json'], { timeout: 900000 });
  const selftestJson = parseJson(selftest.stdout);
  const failedRows = Array.isArray(selftestJson?.results) ? selftestJson.results.filter(row => row?.ok === false) : [];
  const failedNames = failedRows.map(row => row.name).join(', ').slice(0, 600);
  const causes = failedRows.filter(row => typeof row.err === 'string' && row.err).slice(0, 3)
    .map(row => ({ name: String(row.name).slice(0, 160), error: row.err.slice(0, 1400) }));
  const detail = failedNames || (selftest.stderr || selftest.stdout).slice(-600);
  check('installed selftest passes', selftest.status === 0 && selftestJson && selftestJson.ok === true,
    `exit=${selftest.status} ${detail}${causes.length ? ' ' + JSON.stringify(causes) : ''}`);

  fs.mkdirSync(project, { recursive: true });
  const init = runNode(cli, [
    'init', project, '--yes', '--minimal', '--language', 'en', '--no-stale-check', '--json',
  ], { cwd: project });
  check('fresh installed init creates only .leerness',
    init.status === 0
      && fs.existsSync(path.join(project, '.leerness', 'HARNESS_VERSION'))
      && !fs.existsSync(path.join(project, '.harness')),
    `exit=${init.status} ${(init.stderr || init.stdout).slice(-600)}`);
  const examplePath = path.join(project, '.env.example');
  check('fresh init creates neither .env nor npm publishing-token variables',
    !fs.existsSync(path.join(project, '.env'))
      && (!fs.existsSync(examplePath) || !/^\s*(?:LEERNESS_NPM_TOKEN|NPM_TOKEN)\s*=/m.test(fs.readFileSync(examplePath, 'utf8'))),
    'Project init must not create .env or npm publishing credentials.');

  const homeEnv = Object.fromEntries(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']
    .map((key) => [key, path.join(tempRoot, 'home', key.toLowerCase())]));
  for (const dir of Object.values(homeEnv)) fs.mkdirSync(dir, { recursive: true });
  const fullInstall = ['--yes', '--language', 'en', '--no-stale-check', '--no-setup-agents', '--no-mcp',
    '--no-auto-update', '--no-official-skills', '--no-banner'];
  const tokenLine = /^\s*(?:LEERNESS_NPM_TOKEN|NPM_TOKEN|LEERNESS_GITHUB_TOKEN)\s*=/m;
  const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const freshDefault = path.join(tempRoot, 'fresh-default-project');
  fs.mkdirSync(freshDefault, { recursive: true });
  const freshDefaultInit = runNode(cli, ['init', freshDefault, ...fullInstall], { cwd: freshDefault, env: homeEnv });
  const tokenFiles = freshDefaultInit.status === 0
    ? filesUnder(freshDefault).filter((file) => tokenLine.test(fs.readFileSync(file, 'utf8'))) : [];
  check('default init creates no .env, .env.example or publishing-token variables',
    freshDefaultInit.status === 0 && !fs.existsSync(path.join(freshDefault, '.env'))
      && !fs.existsSync(path.join(freshDefault, '.env.example')) && tokenFiles.length === 0,
    `exit=${freshDefaultInit.status} tokenFiles=${tokenFiles.map((f) => path.relative(freshDefault, f)).join(',')} ${(freshDefaultInit.stderr || freshDefaultInit.stdout).slice(-600)}`);

  const existingEnvProject = path.join(tempRoot, 'existing-env-project');
  fs.mkdirSync(existingEnvProject, { recursive: true });
  const ownerSecret = 'owner-fixture-secret-7f3a';
  const ownerFiles = {
    '.env': Buffer.from(`LEERNESS_NPM_TOKEN=${ownerSecret}\r\nAPP_CONFIG=keep-me\r\n`, 'utf8'),
    '.env.example': Buffer.from('OWNER_EXAMPLE=\n# owner text\n', 'utf8'),
  };
  for (const [name, bytes] of Object.entries(ownerFiles)) fs.writeFileSync(path.join(existingEnvProject, name), bytes);
  const envRuns = [
    ['init', existingEnvProject, '--minimal', ...fullInstall],
    ['init', existingEnvProject, ...fullInstall],
    ['migrate', existingEnvProject, ...fullInstall],
    ['update', existingEnvProject, '--yes', '--force'],
  ].map((args) => ({ args, result: runNode(cli, args, { cwd: existingEnvProject, env: homeEnv, timeout: 300000 }) }));
  const envFailures = envRuns.filter(({ result }) => result.status !== 0);
  const envLeaks = envRuns.filter(({ result }) => `${result.stdout}${result.stderr}`.includes(ownerSecret));
  const envChanged = Object.entries(ownerFiles)
    .filter(([name, bytes]) => !fs.readFileSync(path.join(existingEnvProject, name)).equals(bytes)).map(([name]) => name);
  check('init, migrate and update keep owner .env/.env.example byte-identical without printing values',
    envFailures.length === 0 && envChanged.length === 0 && envLeaks.length === 0,
    `failed=${envFailures.map(({ args, result }) => `${args[0]}:${result.status} ${(result.stderr || result.stdout).slice(-300)}`).join(' | ')} changed=${envChanged.join(',')} leaked=${envLeaks.map(({ args }) => args[0]).join(',')}`);

  const workspace = runNode(cli, ['workspace-dir', 'get', '--path', project, '--json'], { cwd: project });
  const workspaceJson = parseJson(workspace.stdout);
  check('installed resolver reports the canonical directory',
    workspace.status === 0 && workspaceJson && workspaceJson.current === '.leerness',
    workspace.stdout || workspace.stderr);

  return { cli, installedRoot, commandSurface };
}

async function verifyInstalled({ cli, installedRoot, commandSurface }) {
  write(path.join(legacy, '.harness', 'HARNESS_VERSION'), '1.36.161\n');
  write(path.join(legacy, '.harness', 'progress-tracker.md'), '# legacy authoritative state\n');
  write(path.join(legacy, '.harness', 'runs', 'codex.jsonl'), '{"agent":"codex"}\n');
  write(path.join(legacy, '.leerness', 'state.json'), JSON.stringify({
    schemaVersion: 1,
    project: 'legacy-cleanroom',
    currentRunId: null,
    runCounter: 0,
    updatedAt: null,
  }, null, 2) + '\n');
  const migrate = runNode(cli, ['migrate-workspace-dir', legacy, '--full-backup', '--json'], { cwd: legacy });
  const migrated = parseJson(migrate.stdout);
  check('installed migration preserves canonical substrate and remaps legacy runs',
    migrate.status === 0 && migrated && migrated.migrated === true
      && !fs.existsSync(path.join(legacy, '.harness'))
      && fs.existsSync(path.join(legacy, '.leerness', 'state.json'))
      && fs.existsSync(path.join(legacy, '.leerness', 'cache', 'agent-runs', 'codex.jsonl'))
      && fs.readFileSync(path.join(legacy, '.leerness', 'progress-tracker.md'), 'utf8').includes('legacy authoritative'),
    `exit=${migrate.status} ${(migrate.stderr || migrate.stdout).slice(-600)}`);

  const surface = runNode(commandSurface, [], { cwd: consumer, timeout: 900000 });
  check('installed exhaustive command-surface suite passes', surface.status === 0,
    `exit=${surface.status}\n${(surface.stderr || surface.stdout).slice(-1600)}`);

   
   
  const installedSuites = [
    ['store-diagnostic-probe.js', /store-diagnostic probe: (\d+)\/(\d+) PASS/, 180000],
    ['state-inspect-cli-probe.js', /state-inspect CLI probe: (\d+)\/(\d+) PASS/, 900000],
     
     
    ['mcp-presence-probe.js', /MCP presence probe: (\d+)\/(\d+) passed/, 4800000],
     
    ['memory-guard-order-probe.js', /memory guard order: (\d+)\/(\d+) passed/, 6300000],
     
    ['memory-input-preflight-probe.js', /memory input preflight: (\d+)\/(\d+) passed/, 11820000],
  ];
  for (const [script, summaryPattern, timeout] of installedSuites) {
    const result = runNode(path.join(installedRoot, 'scripts', script), [], { cwd: consumer, timeout });
    const summary = String(result.stdout || '').match(summaryPattern);
    const measuredPass = summary && Number(summary[2]) > 0 && Number(summary[1]) === Number(summary[2]);
    check(`installed ${script} passes with a nonempty measured summary`,
      result.status === 0 && measuredPass,
      `exit=${result.status} signal=${result.signal || 'none'} error=${result.error?.code || 'none'} timeoutMs=${timeout}\n${(result.stderr || result.stdout).slice(-1600)}`);
  }
}

function disposeWorkspace(tempRoot, preserveTempRoot) {
  const resolved = path.resolve(tempRoot);
  const temp = path.resolve(os.tmpdir());
  if (path.dirname(resolved) !== temp || !resolved.startsWith(temp + path.sep)) {
    throw new Error(`unsafe cleanup target: ${resolved}`);
  }
  if (preserveTempRoot) process.stderr.write(`Retained installed handoff evidence: ${resolved}\n`);
  else fs.rmSync(resolved, { recursive: true, force: true });
}

async function runCleanroom({
  workspace, projectDir, prepare, finish, collectHandoffs = checkHandoffSessions, report = check,
}) {
  let preserveTempRoot = false;
  try {
    const installed = await prepare();
    if (!installed) return;
    preserveTempRoot = true;
    const { ok, handoffs, observedSessions } = await collectHandoffs(projectDir, installed.cli);
    const handoffsPassed = report('parallel installed handoffs keep four independent session records',
      ok,
      JSON.stringify({
        inheritedSuppressionEnv: Object.fromEntries(Object.entries(process.env)
          .filter(([key]) => PRESENCE_CONTROL_ENV.has(key.toLowerCase()))),
        handoffs: handoffs.map((item) => ({ sessionId: item.sessionId, timedOut: item.timedOut,
          ...childDiagnostics(item, item.elapsedMs, item.timeoutMs) })),
        observedSessions,
      }));
    if (!handoffsPassed) return;
    preserveTempRoot = false;
    await finish(installed);
  } finally { disposeWorkspace(workspace, preserveTempRoot); }
}

module.exports = { spawnHandoff, checkHandoffSessions, disposeWorkspace, runCleanroom };

if (require.main === module) (async () => {
  try {
    await runCleanroom({ workspace: tempRoot, projectDir: project, prepare: prepareInstalled, finish: verifyInstalled });
  } catch (error) {
    check('installed cleanroom probe does not throw', false, error && error.stack ? error.stack : String(error));
  }
  if (failed) {
    process.stderr.write(`INSTALLED_CLEANROOM_FAILED ${failed}/${total}\n`);
    process.exit(1);
  }
  process.stdout.write(`INSTALLED_CLEANROOM_OK ${total}/${total}\n`);
})();
