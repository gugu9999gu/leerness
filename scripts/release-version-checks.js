'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

function inspectSelftestFixture(cli, packageFile, mode) {
  const cp = require('node:child_process');
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const version = require(packageFile).version;
  const originalSpawn = cp.spawnSync;
  let mutations = 0;
  cp.spawnSync = function (file, args) {
    const result = originalSpawn.apply(this, arguments);
    if (!args.includes('update') || !args.includes('--check')) return result;
    const before = result.stdout;
    let report;
    try { report = JSON.parse(result.stdout); } catch {}
    if (mode === 'wrong-current-human' && !report) {
      result.stdout = result.stdout.replace('Current: ' + version, 'Current: 9.9.9-rc.1');
    }
    if (mode === 'wrong-cached-human' && !report) {
      result.stdout = result.stdout.replace('npm leerness latest: ' + version, 'npm leerness latest: 9.9.9-rc.1');
    }
    if (mode === 'wrong-cached-json' && report && report.latest !== null) {
      report.latest = '9.9.9-rc.1';
      result.stdout = JSON.stringify(report);
    }
    if (mode === 'wrong-offline-json' && report?.latest === null) {
      report.current = '9.9.9-rc.1';
      result.stdout = JSON.stringify(report);
    }
    if (result.stdout !== before) mutations++;
    return result;
  };
  const cases = require(cli)._selfTestCases();
  const runCase = prefix => {
    const test = cases.find(test => test.name.startsWith(prefix));
    if (!test) throw new Error('Missing selftest case: ' + prefix);
    return test.run();
  };
  let result;
  if (mode === 'version-format') result = runCase('VERSION 형식');
  else if (mode === 'phase5') result = runCase('CLI 영어화 Phase 5');
  else {
    const source = fs.readFileSync(cli, 'utf8');
    const start = source.indexOf('function _p0102HonestyOk()');
    const end = source.indexOf('function _p0101SkillIdOk()', start);
    if (start < 0 || end < 0) throw new Error('Missing actual honesty selftest function');
    const check = vm.runInNewContext('(' + source.slice(start, end) + ')', {
      require, fs, path, __filename: cli, VERSION: version, process, exists: fs.existsSync,
      updateCachePath: root => path.join(root, '.leerness/cache/update-check.json'),
    });
    result = check();
  }
  process.stdout.write(JSON.stringify({ result, mutations,
    noSuggest: process.env.LEERNESS_NO_SUGGEST,
    noSkillSuggest: process.env.LEERNESS_NO_SKILL_SUGGEST,
  }));
}

function releaseVersionChecks({ root, sandbox, failures, fakeNpmCli }) {
  let total = 0;
  const check = (name, run) => {
    total++;
    try { run(); }
    catch (error) { failures.push(`release version ${name}: ${error.message}`); }
  };
  const utils = require(path.join(root, 'lib/pure-utils'));
  const pairs = [
    ['2.1.0-rc.1', '2.1.0', -1], ['2.1.0-rc.2', '2.1.0-rc.10', -1],
    ['2.1.0-rc', '2.1.0-rc.1', -1], ['2.1.0-1', '2.1.0-alpha', -1],
    ['2.1.0-rc.9007199254740992', '2.1.0-rc.9007199254740993', -1],
    ['2.1.0-rc.1+build.2', '2.1.0-rc.1+build.10', 0],
    ['2.1.0+build-with-hyphen', '2.1.0', 0], ['2.1.1-rc.1', '2.1.0', 1],
  ];
  for (const [left, right, expected] of pairs) check(`precedence ${left}/${right}`, () => {
    assert.equal(utils.compareVer(left, right), expected);
    assert.equal(utils.compareVer(right, left), -expected || 0);
  });
  const valid = ['0.0.0', '2.1.0', '2.1.0-rc.1', '2.1.0-rc.10', '2.1.0-alpha-beta.0',
    '2.1.0+build.001', '2.1.0-rc.1+build.001', '2.1.0-9007199254740993'];
  const invalid = ['01.2.3', '1.02.3', '1.2.03', '1.2.3-rc.01', '1.2.3-01', '1.2.3-rc..1',
    '1.2.3-', '1.2.3+', '1.2.3+build..1', '1.2', '1.2.3 --yes', 'v1.2.3',
    '9007199254740992.1.0', '1.2.3-rc.1\n', null, { version: '1.2.3' }];
  for (const version of valid) check(`valid ${version}`, () => assert.equal(utils.isSemVer(version), true));
  for (const version of invalid) check(`invalid ${JSON.stringify(version)}`, () => assert.equal(utils.isSemVer(version), false));
  for (const version of valid) check(`harness ${version}`, () => {
    assert.equal(utils.parseHarnessVersion(version + '\n').base, version);
    assert.equal(utils.parseHarnessVersion('leerness@' + version).base, version);
  });
  check('legacy plus harness', () => assert.deepEqual(utils.parseHarnessVersion('leerness@1.8.0+plus@1.0.1'),
    { base: '1.8.0', plus: '1.0.1', raw: 'leerness@1.8.0+plus@1.0.1' }));
  for (const version of invalid.filter(v => typeof v === 'string' && !v.endsWith('\n'))) {
    check(`invalid harness ${version}`, () => assert.equal(utils.parseHarnessVersion(version).base, null));
  }
  check('legacy tolerant compare callers', () => {
    assert.equal(utils.compareVer('1.9', '1.9.0'), 0);
    assert.equal(utils.compareVer(null, '0.0.0'), 0);
  });

  const fixture = path.join(sandbox, 'version-package');
  fs.mkdirSync(fixture, { recursive: true });
  for (const folder of ['bin', 'lib']) fs.cpSync(path.join(root, folder), path.join(fixture, folder), { recursive: true });
  const packageFile = path.join(fixture, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const cli = path.join(fixture, 'bin/leerness.js');
  const cliTemplate = fs.readFileSync(cli, 'utf8');
  assert.match(cliTemplate, /^const VERSION = '[^']+';$/m);
  const home = path.join(sandbox, 'version-home'), temp = path.join(sandbox, 'version-temp');
  fs.mkdirSync(home); fs.mkdirSync(temp);
  const env = {};
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'ComSpec', 'PATHEXT', 'ProgramFiles', 'ProgramFiles(x86)']) {
    const key = Object.keys(process.env).find(key => key.toLowerCase() === name.toLowerCase());
    if (key) env[name] = process.env[key];
  }
  Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TEMP: temp, TMP: temp, LEERNESS_OFFLINE: '1', LEERNESS_NO_PROMPT: '1', LEERNESS_NO_AUTOCHCP: '1',
    LEERNESS_NO_SUGGEST: '1', LEERNESS_NO_SKILL_SUGGEST: '1', LEERNESS_LANG: 'en' });
  const run = (args, overrides = {}) => cp.spawnSync(process.execPath, [cli, ...args], {
    cwd: fixture, env: { ...env, ...overrides }, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024,
  });
  const project = path.join(sandbox, 'version-project');
  fs.mkdirSync(project);
  const harness = path.join(project, '.leerness/HARNESS_VERSION');
  const cache = path.join(project, '.leerness/cache/update-check.json');
  const setVersion = version => {
    fs.writeFileSync(packageFile, JSON.stringify({ ...pkg, version }));
    const source = cliTemplate.replace(/^const VERSION = '[^']+';$/m, `const VERSION = '${version}';`);
    fs.writeFileSync(cli, source);
  };
  const setCache = version => { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache, JSON.stringify({ at: Date.now(), nextLeerness: version })); };
  const report = () => { const output = run(['update', project, '--check', '--json']); assert.equal(output.status, 0, output.stderr); return JSON.parse(output.stdout); };
  setVersion('2.1.0-rc.1');
  check('actual RC init', () => assert.equal(run(['init', project, '--yes', '--minimal', '--language', 'en']).status, 0));
  check('offline RC update preserves current and unknown verdict', () => {
    const value = report();
    assert.equal(value.current, '2.1.0-rc.1'); assert.equal(value.cli, '2.1.0-rc.1');
    assert.equal(value.verdict, 'unknown'); assert.equal(value.latest, null); assert.equal(value.registryReachable, false);
  });
  for (const [installed, next, verdict] of [
    ['2.1.0-rc.1', '2.1.0-rc.1', 'up_to_date'], ['2.1.0-rc.2', '2.1.0-rc.10', 'migration_available'],
    ['2.1.0-rc.10', '2.1.0-rc.2', 'up_to_date'], ['2.1.0-rc.1', '2.1.0', 'migration_available'],
    ['2.1.0', '2.1.0-rc.1', 'up_to_date'], ['2.1.0-rc.1+build.2', '2.1.0-rc.1+build.10', 'up_to_date'],
  ]) check(`actual update ${installed}/${next}`, () => {
    fs.writeFileSync(harness, installed + '\n'); setCache(next);
    const value = report(); assert.equal(value.current, installed); assert.equal(value.latest, next); assert.equal(value.verdict, verdict);
  });
  fs.writeFileSync(harness, '2.1.0-rc.1\n');
  for (const version of invalid) check(`untrusted update cache ${JSON.stringify(version)}`, () => {
    setCache(version); const value = report(); assert.equal(value.latest, null); assert.equal(value.registryReachable, false); assert.equal(value.verdict, 'unknown');
  });
  fs.rmSync(cache, { force: true });
  for (const version of ['2.1.0-rc.10', '2.1.0+build.1', '1.2.3-rc.01', '1.2.3-rc..1', '01.2.3']) {
    check(`actual npm version admission ${version}`, () => {
      fs.rmSync(cache, { force: true });
      const result = run(['update', project, '--check', '--json'], { LEERNESS_OFFLINE: '0', npm_execpath: fakeNpmCli, LEERNESS_NPM_PROBE_VERSION: version });
      assert.equal(result.status, 0, result.stderr);
      const value = JSON.parse(result.stdout);
      assert.equal(value.latest, valid.includes(version) || version === '2.1.0+build.1' ? version : null);
    });
  }
  const selftestChild = mode => {
    const code = `(${inspectSelftestFixture.toString()})(${JSON.stringify(cli)}, ${JSON.stringify(packageFile)}, ${JSON.stringify(mode)});`;
    const output = cp.spawnSync(process.execPath, ['-e', code], { cwd: fixture, env, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    assert.equal(output.status, 0, output.stderr || output.stdout); return JSON.parse(output.stdout);
  };
  for (const version of ['2.1.0', '2.1.0-rc.1', '2.1.0-rc.1+build.1', '2.1.0-rc.01']) {
    setVersion(version);
    check(`selftest version admission ${version}`, () => assert.equal(selftestChild('version-format').result, version !== '2.1.0-rc.01'));
  }
  for (const version of ['2.1.0', '2.1.0-rc.1']) {
    setVersion(version);
    check(`selftest honest version display ${version}`, () => assert.equal(selftestChild('honest').result, true));
    for (const mode of ['wrong-current-human', 'wrong-cached-human', 'wrong-cached-json', 'wrong-offline-json']) {
      check(`selftest detects ${mode} ${version}`, () => {
        const value = selftestChild(mode); assert.equal(value.result, false); assert(value.mutations > 0, 'report mutation was not reached');
      });
    }
  }
  setVersion('2.1.0-rc.1');
  check('Phase5 fixture isolates suppress flags while preserving parent choice', () => {
    const value = selftestChild('phase5'); assert.equal(value.result, true); assert.equal(value.noSuggest, '1'); assert.equal(value.noSkillSuggest, '1');
    const output = run(['session', 'close', project]); assert.equal(output.status, 0, output.stderr);
    assert.equal(output.stdout.split(/\r?\n/).some(line => /^## /.test(line) && line.includes('--suggest')), false);
  });
  process.stdout.write(`release version checks: ${total} cases\n`);
}

module.exports = { releaseVersionChecks };
