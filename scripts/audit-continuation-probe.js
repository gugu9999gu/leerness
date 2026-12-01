'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const source = path.resolve(process.env.LEERNESS_REGRESSION_SOURCE || path.join(__dirname, '..'));
const cli = path.join(source, 'bin/leerness.js');
const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
const home = path.join(arena, 'home');
const bin = path.join(arena, 'bin');
const globalPrefix = path.join(arena, 'global');
const preload = path.join(arena, 'census.cjs');
const npmCli = path.join(arena, 'npm-cli.js');
for (const dir of [home, bin, globalPrefix]) fs.mkdirSync(dir);
fs.writeFileSync(npmCli, 'throw new Error("unexpected npm fixture invocation");\n');
fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'leerness.cmd' : 'leerness'),
  process.platform === 'win32' ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n', { mode: 0o755 });
fs.writeFileSync(preload, String.raw`
'use strict';
const cp = require('node:child_process');
const fs = require('node:fs');
const original = cp.spawnSync;
cp.spawnSync = function (command, args) {
  fs.appendFileSync(process.env.LEERNESS_AUDIT_CENSUS, JSON.stringify([command, args]) + '\n');
  if (Array.isArray(args) && args.some((arg, i) => ['prefix', 'root'].includes(arg) && args[i + 1] === '-g')) {
    return { status: 0, signal: null, stdout: process.env.LEERNESS_AUDIT_PREFIX + '\n', stderr: '' };
  }
  return original.apply(this, arguments);
};
`);
let sequence = 0;
const baseEnv = { ...process.env };
for (const key of Object.keys(baseEnv)) {
  if (/^(PATH|NODE_OPTIONS|LEERNESS_.+)$/i.test(key)) delete baseEnv[key];
}
Object.assign(baseEnv, {
  HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home,
  XDG_STATE_HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
  TMPDIR: arena, TEMP: arena, TMP: arena, LEERNESS_CACHE_DIR: path.join(home, 'cache'),
  npm_execpath: npmCli,
  LEERNESS_OFFLINE: '1', LEERNESS_INTERNAL: '1', LEERNESS_NO_PROMPT: '1',
  LEERNESS_NO_BANNER: '1', LEERNESS_NO_STALE_CHECK: '1', LEERNESS_NO_AUTOCHCP: '1',
  LEERNESS_NO_AUTO_ROADMAP: '1', LEERNESS_AUDIT_PREFIX: globalPrefix,
});
const systemPath = process.platform === 'win32'
  ? path.join(process.env.SystemRoot || process.env.WINDIR, 'System32') : '/usr/bin:/bin';
function run(project, args, overrides = {}) {
  const census = path.join(arena, `census-${sequence++}.jsonl`);
  const result = cp.spawnSync(process.execPath, [cli, ...args, '--path', project], {
    cwd: project, encoding: 'utf8', timeout: 180000, windowsHide: true,
    env: { ...baseEnv, PATH: [bin, systemPath].join(path.delimiter),
      NODE_OPTIONS: `--require "${preload.replace(/\\/g, '/')}"`, LEERNESS_AUDIT_CENSUS: census, ...overrides },
  });
  const output = String(result.stdout || '') + String(result.stderr || '');
  assert.equal(result.status, 0, `${args.join(' ')}: ${result.error || output}`);
  assert.ok(output.trim(), `${args.join(' ')} was silent`);
  const calls = fs.existsSync(census) ? fs.readFileSync(census, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  return { ...result, output, calls };
}
function project(name) {
  const root = path.join(arena, name);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  return root;
}
const prefixCalls = result => result.calls.filter(([, args]) => Array.isArray(args)
  && args.some((arg, i) => arg === 'prefix' && args[i + 1] === '-g')).length;
function english(result, echoes = []) {
  let output = result.output;
  for (const value of [arena, ...echoes]) output = output.split(value).join('<authored>');
  assert.doesNotMatch(output, /\p{Script=Hangul}/u);
}
const commands = [
  ['lesson', 'list'], ['rule', 'list'], ['reuse-map'], ['preview', 'list'], ['feature', 'list'],
  ['requests', 'list'], ['roles', 'list'], ['permissions', 'list'], ['next-action', 'list'],
  ['session-resume'], ['glossary'],
];

test('init skips npm prefix when the CLI is on PATH; explicit diagnosis still queries it', () => {
  const root = project('resolvable');
  const initialized = run(root, ['init', root, '--yes', '--language', 'en']);
  assert.equal(prefixCalls(initialized), 0);
  const diagnosis = run(root, ['path-setup', '--json']);
  assert.equal(prefixCalls(diagnosis), 1);
  const data = JSON.parse(diagnosis.stdout);
  assert.equal(data.resolvable, true);
  assert.equal(data.globalBin, process.platform === 'win32' ? globalPrefix : path.join(globalPrefix, 'bin'));
  assert.equal(data.inPath, false);
  assert.equal(data.applied, null);
});

test('init retains missing-PATH diagnosis and does not trust a CWD-only shim', () => {
  const root = project('missing');
  fs.writeFileSync(path.join(root, process.platform === 'win32' ? 'leerness.cmd' : 'leerness'),
    process.platform === 'win32' ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const initialized = run(root, ['init', root, '--yes', '--language', 'en'], { PATH: systemPath });
  assert.equal(prefixCalls(initialized), 1);
  assert.match(initialized.output, /leerness path-setup --apply/);
  const diagnosis = JSON.parse(run(root, ['path-setup', '--json'], { PATH: systemPath }).stdout);
  assert.equal(diagnosis.resolvable, false);
  assert.equal(diagnosis.inPath, false);
  assert.equal(diagnosis.applied, null);
});

test('eleven empty English commands, Korean controls and explicit language overrides', () => {
  const root = project('empty');
  run(root, ['init', root, '--yes', '--language', 'en']);
  const leaks = [];
  for (const args of commands) {
    const result = run(root, args);
    try { english(result); } catch { leaks.push(`${args.join(' ')}: ${result.output.trim()}`); }
    assert.match(run(root, [...args, '--language', 'ko']).output, /\p{Script=Hangul}/u);
    const explicit = run(root, [...args, '--language', 'en'], { LEERNESS_LANG: 'ko' });
    try { english(explicit); } catch { leaks.push(`${args.join(' ')} explicit English`); }
    const json = JSON.parse(run(root, [...args, '--json']).stdout);
    assert.ok(json && typeof json === 'object');
  }
  assert.deepEqual(leaks, []);
});

test('populated lists retain authored Korean while rendering English labels', () => {
  const root = project('populated');
  run(root, ['init', root, '--yes', '--language', 'en']);
  const authored = '사용자 원문 보존';
  for (const args of [
    ['lesson', 'save', authored], ['rule', 'add', authored, '--trigger', 'every-session'],
    ['feature', 'add', authored], ['preview', 'add', authored, '--design', 'fixture', '--features', 'one'],
    ['requests', 'add', authored],
    ['reuse', 'register', authored, '--where', 'lib/fixture.js', '--note', authored],
    ['next-action', 'add', authored],
    ['roles', 'set', 'coder', '--provider', 'codex', '--model', 'gpt-6.1-sol', '--persona', authored],
  ]) run(root, args);
  for (const args of [['lesson', 'list'], ['rule', 'list'], ['feature', 'list'], ['preview', 'list'], ['requests', 'list'], ['roles', 'list'], ['reuse-map'], ['next-action', 'list']]) {
    const result = run(root, args);
    assert.ok(result.output.includes(authored), `${args.join(' ')} lost authored text`);
    english(result, [authored]);
    const en = JSON.parse(run(root, [...args, '--json', '--language', 'en']).stdout);
    const ko = JSON.parse(run(root, [...args, '--json', '--language', 'ko']).stdout);
    assert.deepEqual(en, ko);
    assert.ok(JSON.stringify(en).includes(authored));
  }
  english(run(root, ['lesson', 'list', '--query', 'absent']));
  english(run(root, ['lesson', 'list', '--tag', 'absent']));
});

test('session recovery renders low and high severity guidance in English', () => {
  const root = project('recovery');
  run(root, ['init', root, '--yes', '--language', 'en']);
  const planFile = path.join(root, '.leerness/auto-resume-plan.json');
  fs.writeFileSync(planFile, JSON.stringify({ savedAt: new Date(Date.now() - 90 * 60000).toISOString(), focus: 'fixture', nextActions: [] }));
  const low = run(root, ['session-resume']);
  english(low);
  assert.match(low.output, /low-severity/);
  const wakeups = path.join(root, '.leerness/active-wakeups.json');
  fs.writeFileSync(wakeups, JSON.stringify({ wakeups: [{ expectedFireAt: new Date(Date.now() - 150 * 60000).toISOString(), status: 'pending', source: 'fixture' }] }));
  const before = fs.readFileSync(wakeups);
  const high = run(root, ['session-resume']);
  english(high);
  assert.match(high.output, /Abnormal shutdown detected/);
  assert.match(high.output, /Recovery guide/);
  assert.deepEqual(fs.readFileSync(wakeups), before);
  const fixed = run(root, ['session-resume', '--auto-fix']);
  english(fixed);
  assert.match(fixed.output, /auto-fix results/);
  assert.equal(JSON.parse(fs.readFileSync(wakeups, 'utf8')).wakeups[0].status, 'superseded');
  const json = JSON.parse(run(root, ['session-resume', '--json']).stdout);
  assert.equal(json.abnormalShutdown, false);
});

test('glossary display selects English catalog definitions without changing authored descriptions', () => {
  const root = project('glossary');
  run(root, ['init', root, '--yes', '--language', 'en']);
  const authored = '패키지 설명 원문';
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'glossary', version: '1.0.0',
    dependencies: { react: '1.0.0', 'authored-package': '1.0.0', 'missing-package': '1.0.0' } }));
  const pkg = path.join(root, 'node_modules/authored-package');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'authored-package', description: authored }));
  const shown = run(root, ['glossary', 'show']);
  english(shown, [authored]);
  assert.ok(shown.output.includes(authored));
  const en = JSON.parse(run(root, ['glossary', 'show', '--json', '--language', 'en']).stdout);
  const ko = JSON.parse(run(root, ['glossary', 'show', '--json', '--language', 'ko']).stdout);
  assert.deepEqual(en, ko);
  english(run(root, ['glossary', 'build']), [authored]);
  assert.match(fs.readFileSync(path.join(root, '.leerness/glossary.md'), 'utf8'), /\p{Script=Hangul}/u);
});
