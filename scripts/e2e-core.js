#!/usr/bin/env node
'use strict';
require('./temp-cleanup').trackTemp(module);  

// Synthetic scanner inputs. Construct the credential formats only in the test fixtures.
const scanFixture = {
  awsMixed: 'AKIA' + 'JQXMP7RZ2KL9WXYZ',
  password: ['Xk9mP2', 'qL7vR4', 'nT8wZ0'].join(''),
  djangoKey: 'n7zU4lYq8mP2rC5tV0bX9aQ1',
};
const pemHeader = kind => '-----BEGIN ' + kind + '-----';

 
 
 
 
 
 

const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
process.env.LEERNESS_OFFLINE = process.env.LEERNESS_OFFLINE || '1';
const CLI = path.resolve(__dirname, '..', 'bin', 'leerness.js');
let failed = 0, total = 0; const t0 = Date.now();

function run(dir, args) { return cp.spawnSync(process.execPath, [CLI, ...args, '--path', dir], { encoding: 'utf8', timeout: 40000 }); }
function assert(label, cond) { total++; process.stdout.write(`${cond ? '✓' : '✗'} ${label}\n`); if (!cond) failed++; }
function fresh() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-core-')); cp.spawnSync(process.execPath, [CLI, 'init', d, '--yes', '--language', 'ko'], { encoding: 'utf8', timeout: 30000 }); return d; }

console.log('# leerness core (test:core) — flagship behavioral guarantees');

 
{
  const d = fresh();
  run(d, ['task', 'add', 'ghost']);
  run(d, ['task', 'update', 'T-0002', '--status', 'done', '--evidence', 'ghost.js implemented; 5/5 passed']);
  assert('verify-claim rejects false-done (missing file → exit 1)', run(d, ['verify-claim', 'T-0002']).status === 1);
  fs.writeFileSync(path.join(d, 'real.js'), 'module.exports = { f: () => 1 };\n');
  run(d, ['task', 'add', 'real']);
  run(d, ['task', 'update', 'T-0003', '--status', 'done', '--evidence', 'real.js implemented']);
  assert('verify-claim passes truthful done (exit 0)', run(d, ['verify-claim', 'T-0003']).status === 0);
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const d = fresh();
  fs.writeFileSync(path.join(d, 'x.js'), 'module.exports = { f: () => 1 };\n');
  fs.writeFileSync(path.join(d, 'x.test.js'), 'test();\ntest();\n');
  run(d, ['task', 'add', 'x']);
  run(d, ['task', 'update', 'T-0002', '--status', 'done', '--evidence', 'x.js, x.test.js; 3/3 passed']);
  assert('verify-claim rejects inflated pass (claim 3/3 vs run 2/2 → exit 1)', run(d, ['verify-claim', 'T-0002', '--run-tests', '--test-cmd', 'echo Tests: 2 passed, 2 total']).status === 1);
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const d = fresh();
  run(d, ['handoff', '']);
  assert('gate clean project → exit 0', run(d, ['gate', '.']).status === 0);
  fs.writeFileSync(path.join(d, 'leak.js'), 'const k = "' + scanFixture.awsMixed + '";\nmodule.exports = k;\n');
  assert('gate blocks committed secret → exit 1', run(d, ['gate', '.']).status === 1);
  fs.rmSync(path.join(d, 'leak.js'), { force: true });
  run(d, ['task', 'add', 'ghost']);
  run(d, ['task', 'update', 'T-0002', '--status', 'done', '--evidence', 'ghost.js implemented; 5/5 passed']);
  assert('gate --claims blocks false-done → exit 1', run(d, ['gate', '.', '--claims']).status === 1);
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const d = fresh();
  fs.writeFileSync(path.join(d, 's.md'), '- charge()\n');
  fs.writeFileSync(path.join(d, 'miss.js'), 'module.exports = { other: 1 };\n');
  assert('contract catches missing function → exit 1', run(d, ['contract', 'verify', path.join(d, 's.md'), path.join(d, 'miss.js')]).status === 1);
  fs.writeFileSync(path.join(d, 'ok.js'), 'function charge(){}\nmodule.exports = { charge };\n');
  assert('contract passes when satisfied → exit 0', run(d, ['contract', 'verify', path.join(d, 's.md'), path.join(d, 'ok.js')]).status === 0);
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const d = fresh();
  assert('scan secrets clean → exit 0', run(d, ['scan', 'secrets', '.']).status === 0);
  fs.writeFileSync(path.join(d, 'k.js'), 'const k = "' + scanFixture.awsMixed + '";\n');
  assert('scan secrets committed key → exit 1', run(d, ['scan', 'secrets', '.']).status === 1);
  fs.rmSync(path.join(d, 'k.js'), { force: true });
   
  fs.writeFileSync(path.join(d, 'app.env'), 'DB_PASSWORD=Sup3rSecretValue99\n');
  assert('scan secrets catches compound env key (DB_PASSWORD=) → exit 1', run(d, ['scan', 'secrets', '.']).status === 1);
  fs.rmSync(path.join(d, 'app.env'), { force: true });
   
  fs.writeFileSync(path.join(d, 'cfg.json'), '{ "db_password": "' + scanFixture.password + '" }\n');
  assert('scan secrets catches JSON quoted key → exit 1', run(d, ['scan', 'secrets', '.']).status === 1);
  fs.rmSync(path.join(d, 'cfg.json'), { force: true });
   
  fs.writeFileSync(path.join(d, 'schema.json'), '{ "secret": "required", "password": "hashed" }\n');
  assert('scan secrets keeps dictionary-word schema clean → exit 0', run(d, ['scan', 'secrets', '.']).status === 0);
  fs.rmSync(path.join(d, 'schema.json'), { force: true });
   
  fs.writeFileSync(path.join(d, 'settings.py'), 'SECRET_KEY = "' + scanFixture.djangoKey + '"\n');
  assert('scan secrets catches Django SECRET_KEY → exit 1', run(d, ['scan', 'secrets', '.']).status === 1);
  fs.rmSync(path.join(d, 'settings.py'), { force: true });
   
  fs.writeFileSync(path.join(d, 'id.key'), pemHeader('ENCRYPTED PRIVATE KEY') + '\nMIIF\n-----END ENCRYPTED PRIVATE KEY-----\n');
  assert('scan secrets catches ENCRYPTED PRIVATE KEY → exit 1', run(d, ['scan', 'secrets', '.']).status === 1);
  fs.rmSync(path.join(d, 'id.key'), { force: true });
   
  fs.writeFileSync(path.join(d, 'compose.yml'), 'DATABASE_URL: postgres://postgres:postgres@localhost/app\n');
  assert('scan secrets keeps local DB defaults clean → exit 0', run(d, ['scan', 'secrets', '.']).status === 0);
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-enc-'));
   
  fs.writeFileSync(path.join(d, 'ascii.bat'), '@echo off\r\necho hello world\r\n', 'latin1');
  assert('encoding: pure-ASCII .bat clean (no false chcp warning) → exit 0', cp.spawnSync(process.execPath, [CLI, 'encoding', 'check', d], { encoding: 'utf8', timeout: 40000 }).status === 0);
   
  fs.writeFileSync(path.join(d, 'korean.cmd'), Buffer.from([0x40, 0x65, 0x63, 0x68, 0x6f, 0x20, 0xC7, 0xD1, 0x0d, 0x0a]));
  assert('encoding: Korean mojibake .cmd flagged (.cmd now scanned) → exit 1', cp.spawnSync(process.execPath, [CLI, 'encoding', 'check', d], { encoding: 'utf8', timeout: 40000 }).status === 1);
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-apply-'));
   
  const cp949 = Buffer.concat([Buffer.from('Write-Host "', 'latin1'), Buffer.from([0xBE, 0xC8, 0xB3, 0xE7]), Buffer.from('"\r\n', 'latin1')]);
  fs.writeFileSync(path.join(d, 'cp949.ps1'), cp949);
  cp.spawnSync(process.execPath, [CLI, 'env', 'encoding-check', '--apply', '--path', d], { encoding: 'utf8', timeout: 40000 });
  const after = fs.readFileSync(path.join(d, 'cp949.ps1'));
  assert('encoding --apply: CP949 .ps1 NOT mutated (no destructive BOM-on-CP949)', after.equals(cp949) && !(after[0] === 0xEF && after[1] === 0xBB && after[2] === 0xBF));
   
  const ambiguous = Buffer.from([0x41, 0xC2, 0xA1, 0x42]);  
  fs.writeFileSync(path.join(d, 'ambiguous.ps1'), ambiguous);
   
  const utf8Only = Buffer.from('Write-Host "😀"\r\n', 'utf8');
  fs.writeFileSync(path.join(d, 'utf8.ps1'), utf8Only);
  cp.spawnSync(process.execPath, [CLI, 'env', 'encoding-check', '--apply', '--path', d], { encoding: 'utf8', timeout: 40000 });
  const u = fs.readFileSync(path.join(d, 'utf8.ps1'));
  const a = fs.readFileSync(path.join(d, 'ambiguous.ps1'));
  const uValid = Buffer.from(u.toString('utf8'), 'utf8').equals(u);
  assert('encoding --apply: UTF-8/CP949 ambiguous .ps1 remains exact', a.equals(ambiguous));
  assert('encoding --apply: unambiguous UTF-8 .ps1 follows platform contract', process.platform === 'win32'
    ? (u[0] === 0xEF && u[1] === 0xBB && u[2] === 0xBF && uValid)
    : u.equals(utf8Only));
  for (const e of fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() && e.name.startsWith('.leerness-write-'))) {
    fs.rmSync(path.join(d, e.name), { recursive: true, force: true });
  }
  fs.rmSync(d, { recursive: true, force: true });
}

 
{
  const BT = String.fromCharCode(96);
  const jget = (d) => { const r = run(d, ['lazy', 'detect', '--json']); try { return JSON.parse(r.stdout); } catch { return null; } };
  const hasK = (j, k) => !!(j && j.findings.some(f => f.kind === k));
   
  {
    const d = fresh();
    run(d, ['task', 'add', 'rust']); run(d, ['task', 'update', 'T-0002', '--status', 'done', '--evidence', 'src/lib.rs done']);
    fs.appendFileSync(path.join(d, '.leerness/review-evidence.md'), '\n```\ncargo test --all\n42 passed; 0 failed\n```\n');
    assert('lazy: cargo test recognized (no false no_test_run)', !hasK(jget(d), 'no_test_run'));
    fs.rmSync(d, { recursive: true, force: true });
  }
   
  {
    const d = fresh();
    run(d, ['task', 'add', 'y']); run(d, ['task', 'update', 'T-0002', '--status', 'completed', '--evidence', 'n/a']);
    assert('lazy: completed + n/a evidence → evidence_missing (status-consistency + trivial)', hasK(jget(d), 'evidence_missing'));
    fs.rmSync(d, { recursive: true, force: true });
  }
   
  {
    const d = fresh();
    fs.writeFileSync(path.join(d, 'a.js'), 'const m = "don' + String.fromCharCode(39) + 't"; // TODO: real\n');
    const j1 = jget(d);
    assert('lazy: TODO after apostrophe-string counted (FN fix)', j1 && j1.todoCount === 1);
    fs.rmSync(path.join(d, 'a.js'), { force: true });
    fs.writeFileSync(path.join(d, 'b.js'), 'const s = ' + BT + '\n  TODO: inside template\n' + BT + ';\n');
    const j2 = jget(d);
    assert('lazy: TODO inside multi-line template NOT counted (FP fix)', j2 && j2.todoCount === 0);
    fs.rmSync(d, { recursive: true, force: true });
  }
   
  {
    const d = fresh();
    fs.writeFileSync(path.join(d, 'README.md'), '# Guide\nThe lazy detector reports untracked TODO work.\n');
    const j = jget(d);
    assert('lazy: README prose TODO ignored (not a code comment)', j && j.todoCount === 0);
    fs.rmSync(d, { recursive: true, force: true });
  }
}

 
{
  const VER = (cp.spawnSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' }).stdout || '').trim();
  const auditJson = (d) => { const r = cp.spawnSync(process.execPath, [CLI, 'audit', d, '--json'], { encoding: 'utf8', timeout: 40000, env: { ...process.env, LEERNESS_OFFLINE: '1' } }); try { return JSON.parse(r.stdout); } catch { return null; } };
  const hasK = (j, k) => !!(j && j.findings.some(f => f.kind === k));
   
  {
    const d = fresh();
    fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'user-app', version: '2.3.0' }));
    fs.writeFileSync(path.join(d, 'README.md'), '# A\n<!-- leerness:project-readme:start -->\nLast synced by Leerness v' + VER + ': x\n<!-- leerness:project-readme:end -->\n');
    assert('audit: managed-block synced by CURRENT leerness → no readme_synced FP (user pkg 2.3.0)', !hasK(auditJson(d), 'readme_synced_version_stale'));
    fs.rmSync(d, { recursive: true, force: true });
  }
   
  {
    const d = fresh();
    fs.writeFileSync(path.join(d, '.env'), 'K=xxxxxxxx\n');
    fs.writeFileSync(path.join(d, '.gitignore'), '.env*\n*.pem\ncredentials.json\n');
    assert('audit: .gitignore .env* glob covers .env family → no gitignore_missing_secrets FP', !hasK(auditJson(d), 'gitignore_missing_secrets'));
    fs.rmSync(d, { recursive: true, force: true });
  }
   
  {
    const d = fresh();
    cp.spawnSync(process.execPath, [CLI, 'task', 'add', 'clean up the rest of the module', '--path', d], { encoding: 'utf8' });
    cp.spawnSync(process.execPath, [CLI, 'task', 'update', 'T-0002', '--status', 'in-progress', '--path', d], { encoding: 'utf8' });
    assert('audit: task word "rest" → no api_skill_missing FP (REST acronym case-sensitive)', !hasK(auditJson(d), 'api_skill_missing'));
    fs.rmSync(d, { recursive: true, force: true });
  }
}

 
{
  const d = fresh();
  const jsonResult = (r) => { try { return JSON.parse((r.stdout || '').trim()); } catch { return null; } };
  const okJson = (r) => { const payload = jsonResult(r); return r.status === 0 && !(r.stderr || '').trim() && payload !== null && payload.ok !== false; };
  const addedTask = jsonResult(run(d, ['task', 'add', 'sample', '--json']));
  assert('json: task update --status done --json → valid JSON (was plain text)', okJson(run(d, ['task', 'update', 'T-0002', '--status', 'done', '--json'])));
  assert('json: plan add --json → valid JSON', okJson(run(d, ['plan', 'add', 'a milestone', '--json'])));
  assert('json: rule verify --json → valid JSON', okJson(run(d, ['rule', 'verify', '--json'])));
  assert('json: reuse find --json → valid JSON', okJson(run(d, ['reuse', 'find', 'button', '--json'])));

   
   
  run(d, ['decision', 'add', 'json delete decision']);
  run(d, ['lesson', 'save', 'json delete lesson']);
  const addedRule = jsonResult(run(d, ['rule', 'add', 'json delete rule', '--trigger', 'every-session', '--json']));
  run(d, ['plan', 'add', 'json delete milestone']);
  run(d, ['roadmap', 'auto', 'on', '--on-every-change']);
  const deleteCases = [
    ['task drop', ['task', 'drop', addedTask.id, '--json'], 'tasks'],
    ['decision drop', ['decision', 'drop', 'json delete decision', '--json'], 'decisions'],
    ['lesson drop', ['lesson', 'drop', 'json delete lesson', '--json'], 'lessons'],
    ['rule remove', ['rule', 'remove', addedRule.id, '--json'], 'rules'],
    ['plan remove', ['plan', 'remove', 'json delete milestone', '--json'], 'plan'],
  ];
  const graphPath = path.join(d, 'leerness.html');
  for (const [label, args, surface] of deleteCases) {
    fs.rmSync(graphPath, { force: true });
    const result = run(d, args);
    const payload = jsonResult(result);
    assert(`json: ${label} --json → one success document + clean stderr + silent roadmap refresh`,
      result.status === 0 && !(result.stderr || '').trim() && payload?.ok === true
      && payload.surface === surface
      && (surface === 'tasks' ? payload.status === 'dropped' : payload.removedCount === 1)
      && fs.existsSync(graphPath),
      `status=${result.status} stdout=${result.stdout} stderr=${result.stderr}`);
  }
  fs.rmSync(d, { recursive: true, force: true });
}

 
 
{
  const d = fresh();
  const auditJson = (dir) => { const r = cp.spawnSync(process.execPath, [CLI, 'audit', dir, '--json'], { encoding: 'utf8', timeout: 40000, env: { ...process.env, LEERNESS_OFFLINE: '1' } }); try { return JSON.parse(r.stdout); } catch { return null; } };
  const healthJson = (dir) => { const r = cp.spawnSync(process.execPath, [CLI, 'health', dir, '--json'], { encoding: 'utf8', timeout: 40000 }); try { return JSON.parse(r.stdout); } catch { return null; } };
  const hasK = (j, k) => !!(j && (j.findings || []).some(f => f.kind === k));
   
  assert('state-integrity: clean project → no corrupted_state_json (FP guard)', !hasK(auditJson(d), 'corrupted_state_json'));
  assert('state-integrity: clean project → check exit 0', run(d, ['check']).status === 0);
  {
    const hc = healthJson(d);
    assert('state-integrity: clean project → health.stateIntegrity.ok', !!(hc && hc.checks && hc.checks.stateIntegrity && hc.checks.stateIntegrity.ok === true));
  }
   
  fs.writeFileSync(path.join(d, '.leerness', 'manifest.json'), '{ this is : not valid json ]]]');
  assert('state-integrity: corrupted manifest.json → audit corrupted_state_json finding', hasK(auditJson(d), 'corrupted_state_json'));
  assert('state-integrity: corrupted manifest.json → check exit 1 (hard gate)', run(d, ['check']).status === 1);
  {
    const hc = healthJson(d);
    const flagged = !!(hc && hc.healthy === false && hc.checks && hc.checks.stateIntegrity && hc.checks.stateIntegrity.corruptedCount === 1 && (hc.checks.stateIntegrity.corrupted || []).some(c => c.file === '.leerness/manifest.json'));
    assert('state-integrity: corrupted manifest.json → health degraded (healthy=false + stateIntegrity)', flagged);
  }
   
  fs.rmSync(d, { recursive: true, force: true });
}

 
 
{
  const target = fresh();                                                           
  const outsider = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-nonproj-'));      
  const at = (dir, args) => cp.spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 40000, cwd: dir });
  const graphOf = (dir) => { try { return fs.readFileSync(path.join(dir, '.leerness', 'feature-graph.md'), 'utf8'); } catch { return ''; } };
   
  at(outsider, ['feature', 'add', 'PosPathFeat', target]);
  assert('feature add: positional path → 타깃 등록 + 이름 clean(경로 흡수 없음)', /^## F-\d{4} PosPathFeat\s*$/m.test(graphOf(target)));
   
  assert('feature add: positional path → 비-프로젝트 cwd 에 .leerness scaffold 안 함', !fs.existsSync(path.join(outsider, '.leerness')));
   
  const orphan = at(outsider, ['feature', 'add', 'OrphanFeat']);
  assert('feature add: 미초기화 dir(경로 미지정) → init 게이트 exit 1 + scaffold 없음', orphan.status === 1 && !fs.existsSync(path.join(outsider, '.leerness')));
   
  const showP = at(outsider, ['feature', 'show', 'F-0001', target]);
  assert('feature show: positional path → 타깃 노드 조회(cwd 아님)', showP.status === 0 && /PosPathFeat/.test(showP.stdout || ''));
   
  at(outsider, ['feature', 'add', 'ViaFlag', '--path', target]);
  assert('feature add: --path 우선 보존(회귀 없음)', /^## F-\d{4} ViaFlag\s*$/m.test(graphOf(target)) && !fs.existsSync(path.join(outsider, '.leerness')));
  fs.rmSync(target, { recursive: true, force: true });
  fs.rmSync(outsider, { recursive: true, force: true });
}

 
{
  const scrubCase = require('../bin/leerness')._selfTestCases().find(c => c.name.startsWith('_scrubTestEnv:'));
  assert('child env scrub keeps executable PATH while removing test secrets', !!scrubCase && scrubCase.run() === true);

  const d = fresh();
  const call = (args) => cp.spawnSync(process.execPath, [CLI, ...args], { cwd: d, encoding: 'utf8', timeout: 40000 });
  const invalid = call(['sessions', 'send', '--path', d, '--json']);
  let invalidJson = null; try { invalidJson = JSON.parse(invalid.stdout || ''); } catch {}
  assert('sessions rejects unsupported send/inbox/scope-style verbs (no false-success)', invalid.status === 1 && invalidJson && invalidJson.code === 'unknown_subcommand');
  const positional = call(['sessions', d, '--json']);
  let positionalJson = null; try { positionalJson = JSON.parse(positional.stdout || ''); } catch {}
  assert('sessions keeps the documented positional-path listing contract', positional.status === 0 && positionalJson && Array.isArray(positionalJson.sessions));
  fs.rmSync(d, { recursive: true, force: true });
}

{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-commonjs-'));
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(d, file)), { recursive: true }); fs.writeFileSync(path.join(d, file), text); };
  const json = args => { const r = run(d, args); try { return r.status === 0 ? JSON.parse(r.stdout) : null; } catch { return null; } };
  const snapshot = () => {
    const entries = [];
    const visit = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) visit(f);
      else entries.push([path.relative(d, f), require('crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex')]);
    } };
    visit(d); return JSON.stringify(entries.sort());
  };
  try {
    for (const file of ['bin/leerness.js', 'lib/telemetry-client.js', 'lib/state-lock.js', 'lib/completion-summary.js', 'lib/handoff-read.js', 'lib/session-close.js']) {
      put(file, fs.readFileSync(path.join(__dirname, '..', file)));
    }
    put('src/held-out.js', 'function heldBucket() { return 1; }\nfunction _lockBucket() {}\nfunction unexportedBucket() {}\nmodule.exports = { publicBucket: heldBucket, heldBucket };\nthrow Error("source must never execute");\n');
    put('src/consumer.cjs', 'const summary = require("../lib/completion-summary");\nconst held = require("./held-out.js");\n');
    put('src/directory/index.js', 'module.exports = {};\n');
    put('src/directory-user.cjs', 'require("./directory");\n');
    put('src/covered/index.js', 'module.exports = {};\n');
    put('src/covered.node', 'opaque native module\n');
    put('src/covered-user.cjs', 'require("./covered");\n');
    put('src/blocked', 'extensionless file shadows .js\n');
    put('src/blocked.js', 'module.exports = {};\n');
    put('src/blocked-user.cjs', 'require("./blocked");\n');
    put('src/packaged/index.js', 'module.exports = {};\n');
    put('src/packaged/package.json', '{"main":"other.js"}\n');
    put('src/packaged-user.cjs', 'require("./packaged");\n');
    put('other/completion-summary.js', 'module.exports = {};\n');
    put('src/wrong.js', 'require("../other/completion-summary.js");\n');
    put('src/case-user.cjs', 'require("../LIB/COMPLETION-SUMMARY");\n');
    put('src/case-wrong.cjs', 'require("../OTHER/COMPLETION-SUMMARY");\n');
    put('src/comment.js', '// require("../lib/completion-summary.js")\n/* require("../lib/completion-summary") */\n');
    put('src/string.js', 'const example = "require(\'../lib/completion-summary.js\')";\n');
    put('src/template.js', 'const example = `require("../lib/completion-summary.js") ${`nested ${"text"}`}`;\n');
    put('src/regex.js', 'if (true) /require\\("..\\/lib\\/completion-summary.js"\\)/.test("example");\n');
    put('src/shadow.js', 'function f(require) { return require("../lib/completion-summary.js"); }\n');
    put('src/shadow-arrow.js', 'const f = require => require("../lib/completion-summary.js");\n');
    put('src/member.js', 'client.require("../lib/completion-summary.js");\n');
    put('src/dynamic.js', 'require("../lib/" + "completion-summary.js");\nimport("../lib/completion-summary.js");\n');
    put('src/exports.cjs', 'function meterBucket() {}\nexports.meterBucket = meterBucket;\n');
    put('src/property.cjs', 'const propertyBucket = () => 1;\nmodule.exports.propertyBucket = propertyBucket;\n');
    put('src/default.cjs', 'function defaultBucket() {}\nmodule.exports = defaultBucket;\n');
    put('src/asi.cjs', 'const asiBucket = () => 1\nmodule.exports = { asiBucket }\n');
    put('src/logical-assignment.cjs', 'function reassignedBucket() {}\nreassignedBucket &&= external;\nmodule.exports = { reassignedBucket };\n');
    put('src/destructuring-assignment.cjs', 'function reassignedBucket() {}\n[reassignedBucket] = [external];\nmodule.exports = { reassignedBucket };\n');
    put('src/shadow-export.js', 'function ghostBucket() {}\nfunction f(module) { module.exports = { ghostBucket }; }\n');
    put('src/shadow-exports.js', 'const exports = {};\nfunction ghostBucket() {}\nexports.ghostBucket = ghostBucket;\n');
    put('src/reexport.js', 'const foreignBucket = require("./held-out");\nmodule.exports = { foreignBucket };\n');
    put('src/mutated.js', 'function ghostBucket() {}\nmodule.exports = { ghostBucket };\nfunction later() { module.exports = {}; }\n');
    put('src/conditional.js', 'function ghostBucket() {}\nif (enabled) module.exports = { ghostBucket };\n');
    put('src/fake-export.js', '// module.exports = { ghostBucket };\nconst example = "exports.ghostBucket = ghostBucket";\nfunction ghostBucket() {}\n');
    put('src/fake-esm.js', '// export function ghostBucket() {}\nconst example = "export function ghostBucket() {}";\n');
    put('src/legacy.ts', 'export function legacyBucket() {}\n');
    put('src/legacy-division.js', 'export function retainedBucket() {}\nconst n = {} / 2;\n');
    put('src/legacy-division-before.js', 'const n = {} / 2;\nexport function retainedBucket() {}\n');
    let deepTemplate = '1'; for (let i = 0; i < 65; i++) deepTemplate = '`' + '${' + deepTemplate + '}' + '`';
    const largePrefix = ' '.repeat(4 * 1024 * 1024 + 1);
    put('src/legacy-large.js', largePrefix + '\nexport function retainedBucket() {}\n');
    put('src/legacy-deep.js', 'const value = ' + deepTemplate + ';\nexport function retainedBucket() {}\n');
    for (const [name, prefix] of [['large', largePrefix], ['deep', 'const value = ' + deepTemplate + ';']]) {
      put('src/unknown-' + name + '.cjs', prefix + '\nfunction ghostBucket() {}\nmodule.exports = { ghostBucket };\n// require("../lib/completion-summary.js")\nrequire("../lib/completion-summary");\n');
    }
    put('src/jsx-division.jsx', 'const element = <RetainedBucket />;\nconst n = {} / 2;\n');
    put('src/Card.html', '<article>Card</article>\n');
    put('src/page.html', '<script src="Card.html"></script>\n');
    put('src/style.css', '@import "Card.html";\n');
    put('src/include.php', '<?php include("Card.html"); ?>\n');
    put('src/esm.js', 'import Card from "./Card.html";\n');
    put('src/esm-division.js', 'import Card from "./Card.html";\nconst n = {} / 2;\n');
    const manyNames = Array.from({ length: 2000 }, (_, i) => 'scaleNeedle' + i);
    put('src/many.cjs', manyNames.map(name => 'function ' + name + '() {}').join('\n') + '\nmodule.exports = {' + manyNames.join(',') + '};\n');
    put('node_modules/hidden.js', 'require("../lib/completion-summary.js");\nexports.hiddenBucket = () => 1;\n');
    const before = snapshot();
    const impact = json(['guide', 'lib/completion-summary.js', '--json-version', '2']);
    const high = impact?.sections?.impact?.high || [];
    assert('CommonJS: real extensionless callers and held-out require become strong', ['bin/leerness.js', 'lib/handoff-read.js', 'lib/session-close.js', 'src/consumer.cjs'].every(f => high.includes(f)));
    assert('CommonJS: same basename, comments/literals, shadow, member and dynamic references are not strong', ['wrong', 'comment', 'string', 'template', 'regex', 'shadow', 'shadow-arrow', 'member', 'dynamic'].every(f => !high.includes('src/' + f + '.js')));
    assert('CommonJS: existing skip directories stay excluded', !high.includes('node_modules/hidden.js'));
    assert('CommonJS: source bounds do not promote new CommonJS requires', ['large', 'deep'].every(name => !high.includes('src/unknown-' + name + '.cjs')));
    const caseAlias = process.platform === 'win32' && fs.existsSync(path.join(d, 'LIB/COMPLETION-SUMMARY.js'));
    assert('CommonJS: filesystem-confirmed Windows path casing resolves and different folders stay distinct', high.includes('src/case-user.cjs') === caseAlias && !high.includes('src/case-wrong.cjs'));
    const plain = run(d, ['impact', 'lib/completion-summary.js']);
    const all = run(d, ['impact', 'lib/completion-summary.js', '--all']);
    assert('CommonJS: impact default and --all both show confirmed callers', plain.status === 0 && all.status === 0 && /  - src\/consumer.cjs/.test(plain.stdout) && /  - src\/consumer.cjs/.test(all.stdout));
    assert('CommonJS: --all retains unresolved references as weak candidates', /src\/dynamic.js/.test(all.stdout) && !/  - src\/dynamic.js/.test(all.stdout));
    const held = json(['guide', 'src/held-out.js', '--json-version', '2']);
    assert('CommonJS: held-out relative literal with extension resolves', held?.sections?.impact?.high?.includes('src/consumer.cjs'));
    const directory = json(['guide', 'src/directory/index.js', '--json-version', '2']);
    assert('CommonJS: default directory index resolves without basename prefilter loss', directory?.sections?.impact?.high?.includes('src/directory-user.cjs'));
    for (const [target, caller] of [['src/covered/index.js', 'src/covered-user.cjs'], ['src/blocked.js', 'src/blocked-user.cjs'], ['src/packaged/index.js', 'src/packaged-user.cjs']]) {
      const result = json(['guide', target, '--json-version', '2']);
      assert('CommonJS: earlier native/extensionless files or package entrypoints do not imply target: ' + target, result && !result.sections.impact.high.includes(caller));
    }
    const real = json(['reuse', 'find', 'bucket', '--json', '--limit', '100']);
    assert('CommonJS: actual telemetry bucket declaration is discoverable', real?.matches?.some(m => m.source === 'lib/telemetry-client.js' && m.line === 25 && /function bucket\(/.test(m.text)));
    assert('CommonJS: private and unrelated local helpers are excluded', real && !real.matches.some(m => /_lockBucket|unexportedBucket|ghostBucket|foreignBucket/.test(m.text)));
    assert('CommonJS: reassigned local declarations are unknown rather than false public matches', real && !real.matches.some(m => /reassignedBucket/.test(m.text)));
    assert('CommonJS: normal ASI declarations and exports are discoverable', real?.matches?.some(m => m.source === 'src/asi.cjs' && m.line === 1));
    const alias = json(['reuse', 'find', 'publicBucket', '--json']);
    assert('CommonJS: simple public alias locates its local declaration', alias?.matches?.some(m => m.source === 'src/held-out.js' && m.line === 1));
    const direct = json(['reuse', 'find', 'meterBucket', '--json']);
    assert('CommonJS: exports.property locates its local declaration', direct?.matches?.some(m => m.source === 'src/exports.cjs' && m.line === 1));
    assert('CommonJS: module.exports property and direct local export declarations are discoverable', ['src/property.cjs', 'src/default.cjs'].every(f => real?.matches?.some(m => m.source === f && m.line === 1)));
    const telemetry = json(['guide', 'lib/telemetry-client.js', '--json-version', '2']);
    assert('CommonJS: actual telemetry caller becomes strong', telemetry?.sections?.impact?.high?.includes('bin/leerness.js'));
    const normal = run(d, ['reuse', 'find', 'bucket', '--limit', '100']);
    assert('CommonJS: reuse normal output includes the real declaration', normal.status === 0 && /lib\/telemetry-client.js:25/.test(normal.stdout));
    const legacy = json(['guide', 'src/Card.html', '--json-version', '2']);
    assert('CommonJS: legacy html/css/include/ESM strong references survive', ['src/page.html', 'src/style.css', 'src/include.php', 'src/esm.js', 'src/esm-division.js'].every(f => legacy?.sections?.impact?.high?.includes(f)));
    assert('CommonJS: legacy export matching survives', real?.matches?.some(m => m.source === 'src/legacy.ts'));
    assert('CommonJS: legacy ESM and JSX matches survive unrelated CommonJS parsing uncertainty', [['src/legacy-division.js', 1], ['src/legacy-division-before.js', 2], ['src/legacy-large.js', 2], ['src/legacy-deep.js', 2], ['src/jsx-division.jsx', 1]].every(([file, line]) => real?.matches?.some(m => m.source === file && m.line === line)));
    const many = json(['reuse', 'find', 'scaleNeedle', '--json', '--limit', '2000']);
    assert('CommonJS: many declaration offsets retain exact source lines and text', many?.count === 2000 && many.matches.length === 2000 && many.matches.every((m, i) => m.source === 'src/many.cjs' && m.line === i + 1 && m.text === 'function scaleNeedle' + i + '() {}'));
    assert('CommonJS: guide v2 and reuse JSON retain existing fields', JSON.stringify(Object.keys(impact.sections.impact).sort()) === JSON.stringify(['high', 'low', 'medium', 'target']) && JSON.stringify(Object.keys(real).sort()) === JSON.stringify(['count', 'matches', 'ok', 'query']) && real.matches.every(m => Object.keys(m).sort().join(',') === 'line,source,text'));
    const oldGuide = json(['guide', 'lib/completion-summary.js', '--json']);
    assert('CommonJS: legacy guide JSON still contains rendered sections', typeof oldGuide?.sections?.impact === 'string' && /src\/consumer.cjs/.test(oldGuide.sections.impact));
    for (const args of [['impact', 'lib/completion-summary.js', '--all'], ['guide', 'lib/completion-summary.js', '--json-version', '2'], ['reuse', 'find', 'bucket', '--json']]) {
      assert('CommonJS: --dry-run keeps query behavior: ' + args[0], run(d, [...args, '--dry-run']).status === 0);
    }
    assert('CommonJS: discovery/default/dry-run never execute source or change project bytes', snapshot() === before);
    const discovery = require('../lib/code-discovery');
    const linkEntries = new Map([[path.join(d, 'src/link.js'), 'unknown'], [path.join(d, 'src/link.json'), 'file']]);
    assert('CommonJS: unresolved link or excluded candidate blocks later extension resolution', !discovery.possibleRequireTarget('require("./link")', path.join(d, 'src/caller.js'), path.join(d, 'src/link.json'), linkEntries));
    let nested = '1'; for (let i = 0; i < 65; i++) nested = '`' + '${' + nested + '}' + '`';
    assert('CommonJS: source size/template depth/EOF are bounded unknowns', !discovery.inspectJavaScript(' '.repeat(4 * 1024 * 1024 + 1)).valid && !discovery.inspectJavaScript('const value = ' + nested).valid && !discovery.inspectJavaScript('const value = `unterminated').valid);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

{
  const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-lookup-read-'));
  const project = path.join(arena, 'project'), preload = path.join(arena, 'fault.cjs');
  const output = [], sourceMarker = 'PRIVATE_LOOKUP_SOURCE_SENTINEL', errorMarker = 'PRIVATE_LOOKUP_ERROR_SENTINEL';
  let sequence = 0;
  const put = (file, text) => {
    const dest = path.join(project, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, text);
  };
  const snapshot = () => {
    const entries = [];
    const visit = dir => { for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) visit(file);
      else entries.push([path.relative(project, file), require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex')]);
    } };
    visit(project); return JSON.stringify(entries.sort());
  };
  const baseEnv = { ...process.env };
  for (const key of Object.keys(baseEnv)) if (/^(NODE_OPTIONS|LEERNESS_.+)$/i.test(key)) delete baseEnv[key];
  const call = (args, faults = [], language = 'ko', virtual = []) => {
    const trace = path.join(arena, 'trace-' + sequence++ + '.jsonl');
    const result = cp.spawnSync(process.execPath,
      ['--require', preload, CLI, ...args, '--path', project, '--language', language, '--dry-run'], {
        cwd: project, encoding: 'utf8', timeout: 40000, windowsHide: true,
        env: { ...baseEnv, LEERNESS_OFFLINE: '1', LEERNESS_NO_AUTO_WORKSPACE_MIGRATION: '1',
          LEERNESS_LOOKUP_TEST_ROOT: project, LEERNESS_LOOKUP_TEST_TRACE: trace,
          LEERNESS_LOOKUP_TEST_FAULTS: JSON.stringify(faults), LEERNESS_LOOKUP_TEST_VIRTUAL: JSON.stringify(virtual) },
      });
    const text = String(result.stdout || '') + String(result.stderr || '');
    output.push(text);
    const observed = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    let data = null; try { data = JSON.parse(result.stdout); } catch {}
    return { ...result, text, data, observed };
  };
  const readFault = (file, code = 'EACCES') => ({ operation: 'read', path: file, code });
  const partial = value => value?.discovery?.status === 'partial' && value.discovery.uncheckedCount > 0 &&
    Array.isArray(value.discovery.unchecked) && typeof value.discovery.truncated === 'boolean';
  const warning = language => language === 'ko' ? /부분 조회/ : /Partial discovery/;
  const noCandidates = /영향 범위 없음|기존 자원 없음|No strong or medium references|No existing resources/i;
  const succeeded = result => result.status === 0 && !result.error && !result.signal;
  try {
    put('target.js', 'module.exports = {};\n');
    put('unused.js', 'module.exports = {};\n');
    put('good.js', 'const target = require("./target");\nfunction retainedBucket() { return target; }\nmodule.exports = { retainedBucket };\n');
    put('bad.js', 'const target = require("./target");\nfunction unavailableBucket() { return target; }\nmodule.exports = { unavailableBucket };\n// ' + sourceMarker + '\n');
    put('nested/member.js', 'const target = require("../target");\nfunction nestedBucket() { return target; }\nmodule.exports = { nestedBucket };\n');
    put('.leerness/reuse-map.md', '# Reuse map\nOwner note: ' + sourceMarker + '\n');
    put('.leerness/session-handoff.md', '# Session Handoff\n## Incomplete\n- Bucket reminder remains unresolved\n');
    put('.leerness/design-system.md', '# Tokens\n| Token | Value |\n|---|---|\n| brand | #112233 |\n');
    put('styles/normal.css', 'body { color: #112233; }\n');
    put('styles/locked.css', '.warning { color: #445566; }\n');
    fs.writeFileSync(preload, String.raw`
const fs = require('fs'), path = require('path');
const root = process.env.LEERNESS_LOOKUP_TEST_ROOT;
const roots = [...new Set([root, fs.realpathSync.native(root)])];
const faults = JSON.parse(process.env.LEERNESS_LOOKUP_TEST_FAULTS);
const virtual = JSON.parse(process.env.LEERNESS_LOOKUP_TEST_VIRTUAL);
const read = fs.readFileSync, list = fs.readdirSync, open = fs.openSync;
const trace = fs.openSync(process.env.LEERNESS_LOOKUP_TEST_TRACE, 'w'), writeTrace = fs.writeSync;
process.on('exit', () => fs.closeSync(trace));
function matches(file, relative) {
  if (typeof file !== 'string') return false;
  const absolute = path.resolve(file);
  return roots.some(base => (path.relative(base, absolute).replace(/\\/g, '/') || '.') === relative);
}
function check(operation, file) {
  const fault = faults.find(item => item.operation === operation && matches(file, item.path));
  if (!fault) return;
  writeTrace(trace, JSON.stringify({ operation, path: fault.path, code: fault.code }) + '\n');
  throw Object.assign(new Error('PRIVATE_LOOKUP_ERROR_SENTINEL ' + path.resolve(file)), { code: fault.code, path: path.resolve(file), syscall: 'open' });
}
fs.readFileSync = function(file, ...args) { check('read', file); return Reflect.apply(read, this, [file, ...args]); };
fs.openSync = function(file, ...args) { check('open', file); return Reflect.apply(open, this, [file, ...args]); };
fs.readdirSync = function(file, ...args) {
  check('list', file);
  const entries = Reflect.apply(list, this, [file, ...args]);
  if (args[0]?.withFileTypes && matches(file, '.')) {
    for (const name of virtual) entries.push({ name, isDirectory: () => false, isFile: () => true, isSymbolicLink: () => false });
  }
  return entries;
};
`);
    const before = snapshot();
    const normal = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2']);
    assert('lookup reads: normal guide retains all callers and reusable declarations', succeeded(normal) &&
      ['bad.js', 'good.js', 'nested/member.js'].every(file => normal.data?.sections?.impact?.high?.includes(file)) && normal.data?.sections?.reuse?.count === 3);
    assert('lookup reads: normal JSON keys and optional absent metadata remain compatible',
      Object.keys(normal.data?.sections?.impact || {}).sort().join(',') === 'high,low,medium,target' &&
      Object.keys(normal.data?.sections?.reuse || {}).sort().join(',') === 'count,matches,ok,query' &&
      Object.keys(normal.data?.sections?.lessons || {}).sort().join(',') === 'lessons,query,total');

    for (const language of ['ko', 'en']) {
      const empty = call(['guide', 'unused.js', '--query', 'absentLookupSymbol', '--json-version', '2'], [], language);
      assert('lookup reads: genuine no-match remains complete in ' + language, succeeded(empty) &&
        empty.data?.sections?.impact?.high?.length === 0 && empty.data?.sections?.reuse?.count === 0 &&
        !empty.data.sections.impact.discovery && !empty.data.sections.reuse.discovery);
      const faults = [readFault('bad.js')];
      for (const args of [['impact', 'target.js', '--all'], ['reuse', 'find', 'Bucket']]) {
        const result = call(args, faults, language);
        assert('lookup reads: ' + args[0] + ' preserves other candidates and marks partial in ' + language,
          succeeded(result) && result.observed.length > 0 && /good.js/.test(result.stdout) && /nested\/member.js/.test(result.stdout) &&
          warning(language).test(result.text) && !noCandidates.test(result.text));
      }
      const reuse = call(['reuse', 'find', 'Bucket', '--json'], faults, language);
      assert('lookup reads: reuse JSON keeps successful matches with additive partial metadata in ' + language,
        succeeded(reuse) && reuse.data?.ok === true && reuse.data.count === 2 && partial(reuse.data) &&
        reuse.data.matches.every(item => item.source !== 'bad.js') &&
        JSON.stringify(reuse.data.discovery.unchecked) === JSON.stringify([{ path: 'bad.js', code: 'EACCES' }]));
      const guide = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], faults, language);
      assert('lookup reads: guide v2 keeps both partial sections in ' + language, succeeded(guide) &&
        partial(guide.data?.sections?.impact) && partial(guide.data?.sections?.reuse) &&
        guide.data.sections.impact.high.length === 2 && guide.data.sections.reuse.count === 2);
      for (const json of [false, true]) {
        const args = ['guide', 'target.js', '--query', 'Bucket', ...(json ? ['--json'] : [])];
        const result = call(args, faults, language);
        const impactText = json ? result.data?.sections?.impact : result.stdout;
        const reuseText = json ? result.data?.sections?.reuse : result.stdout;
        let reuseData = null; if (json) { try { reuseData = JSON.parse(reuseText); } catch {} }
        assert('lookup reads: guide ' + (json ? 'legacy JSON strings' : 'text') + ' carries warnings in ' + language,
          succeeded(result) && typeof impactText === 'string' && typeof reuseText === 'string' &&
          warning(language).test(impactText) && (json ? partial(reuseData) : warning(language).test(reuseText)) && !noCandidates.test(result.text));
      }
      const allFaults = ['target.js', 'unused.js', 'good.js', 'bad.js', 'nested/member.js'].map(file => readFault(file));
      const all = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], allFaults, language);
      assert('lookup reads: all source reads failing is partial rather than a genuine empty result in ' + language,
        succeeded(all) && partial(all.data?.sections?.impact) && partial(all.data?.sections?.reuse) &&
        all.data.sections.impact.high.length === 0 && all.data.sections.reuse.count === 0 && all.observed.length >= 5);
      for (const args of [['impact', 'target.js'], ['reuse', 'find', 'Bucket']]) {
        const result = call(args, allFaults, language);
        assert('lookup reads: wholly unreadable ' + args[0] + ' does not recommend no-impact/new work in ' + language,
          succeeded(result) && warning(language).test(result.text) && !noCandidates.test(result.text));
      }
    }

    const vanished = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], [readFault('bad.js', 'ENOENT')]);
    assert('lookup reads: observed file vanishing before read remains partial with other candidates', succeeded(vanished) &&
      vanished.data?.sections?.impact?.high?.length === 2 && vanished.data?.sections?.reuse?.count === 2 &&
      vanished.data.sections.impact.discovery?.unchecked?.some(item => item.path === 'bad.js' && item.code === 'ENOENT'));
    const directory = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], [{ operation: 'list', path: 'nested', code: 'EACCES' }]);
    assert('lookup reads: unreadable subtree preserves known siblings and identifies the uninspected directory', succeeded(directory) &&
      directory.data?.sections?.impact?.high?.length === 2 && directory.data?.sections?.reuse?.count === 2 &&
      directory.data.sections.impact.discovery?.unchecked?.some(item => item.path === 'nested' && item.code === 'EACCES'));
    const rootDenied = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], [{ operation: 'list', path: '.', code: 'EACCES' }]);
    assert('lookup reads: root enumeration failure produces bounded partial sections instead of a false empty scan', succeeded(rootDenied) &&
      partial(rootDenied.data?.sections?.impact) && partial(rootDenied.data?.sections?.reuse) &&
      rootDenied.data.sections.impact.discovery.unchecked.some(item => item.path === '.'));
    const metadata = call(['reuse', 'find', 'Bucket', '--json'], [readFault('.leerness/reuse-map.md')]);
    assert('lookup reads: unreadable reuse metadata preserves source candidates and reports partial', succeeded(metadata) &&
      metadata.data?.count === 3 && partial(metadata.data) &&
      metadata.data.discovery.unchecked.some(item => item.path === '.leerness/reuse-map.md' && item.code === 'EACCES'));
    const unknownCode = call(['reuse', 'find', 'Bucket', '--json'], [readFault('bad.js', errorMarker)]);
    assert('lookup reads: arbitrary error codes are sanitized while successful candidates remain available', succeeded(unknownCode) &&
      unknownCode.data?.count === 2 && partial(unknownCode.data) &&
      unknownCode.data.discovery.unchecked.some(item => item.path === 'bad.js' && item.code === 'READ_FAILED'));
    const unsupported = call(['guide', 'target.js', '--json-version', '1']);
    assert('lookup reads: unsupported guide JSON versions retain the existing explicit rejection',
      unsupported.status === 1 && unsupported.data?.code === 'unknown_json_version');
    const cssFaults = [readFault('styles/locked.css')];
    const ui = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], cssFaults);
    const uiText = call(['guide', 'target.js'], cssFaults);
    assert('lookup reads: configured guide UI checks cannot declare all colors valid when a CSS source is unreadable',
      succeeded(ui) && succeeded(uiText) && normal.data?.sections?.uiConsistency?.findings?.length === 1 &&
      ui.data?.sections?.uiConsistency?.configured === true && ui.data.sections.uiConsistency.findings.length === 0 &&
      partial(ui.data.sections.uiConsistency) && ui.data.sections.uiConsistency.discovery.unchecked.some(item => item.path === 'styles/locked.css') &&
      warning('ko').test(uiText.text) && !/모든 색상|all colors/i.test(uiText.text));
    const handoffFaults = [{ operation: 'open', path: '.leerness/session-handoff.md', code: 'EACCES' }];
    const handoff = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], handoffFaults);
    const handoffLegacy = call(['guide', 'target.js', '--query', 'Bucket', '--json'], handoffFaults);
    const handoffText = call(['guide', 'target.js', '--query', 'Bucket'], handoffFaults);
    let legacyLessons = null, legacyReuse = null;
    try { legacyLessons = JSON.parse(handoffLegacy.data?.sections?.lessons); legacyReuse = JSON.parse(handoffLegacy.data?.sections?.reuse); } catch {}
    const lessonFailure = data => partial(data) && data.query === 'Bucket' && data.total === 0 && data.lessons.length === 0 &&
      data.discovery.unchecked.some(item => item.path === '.leerness/session-handoff.md' && ['EACCES', 'E_STORE_UNREADABLE'].includes(item.code));
    assert('lookup reads: unreadable handoff lessons preserve guide candidates and safe diagnostics across all supported output forms',
      normal.data?.sections?.lessons?.total === 1 && normal.data.sections.lessons.lessons[0].source === 'session-handoff.md' &&
      /Bucket reminder/.test(normal.data.sections.lessons.lessons[0].preview) &&
      [handoff, handoffLegacy, handoffText].every(result => succeeded(result) && result.observed.some(item => item.operation === 'open')) &&
      handoff.data?.sections?.impact?.high?.length === 3 && handoff.data?.sections?.reuse?.count === 3 &&
      lessonFailure(handoff.data.sections.lessons) && lessonFailure(legacyLessons) && legacyReuse?.ok === true &&
      /good.js/.test(handoffLegacy.data.sections.impact) && /nested\/member.js/.test(handoffLegacy.data.sections.impact) &&
      /good.js/.test(handoffText.text) && warning('ko').test(handoffText.text) && !/과거 lessons 없음/.test(handoffText.text));
    const names = Array.from({ length: 21 }, (_, i) => 'unread-' + String(i).padStart(2, '0') + '-' + 'x'.repeat(235) + '.js');
    const bounded = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2'], names.map(file => readFault(file)), 'en', names);
    assert('lookup reads: many long failed paths are bounded without discarding known candidates', succeeded(bounded) &&
      ['impact', 'reuse'].every(section => {
        const d = bounded.data?.sections?.[section]?.discovery;
        return d?.status === 'partial' && d.uncheckedCount === 21 && d.unchecked.length === 20 && d.truncated === true &&
          d.unchecked.every(item => item.path.length <= 240 && item.code === 'EACCES');
      }) && bounded.data.sections.impact.high.length === 3 && bounded.data.sections.reuse.count === 3);
    const restored = call(['guide', 'target.js', '--query', 'Bucket', '--json-version', '2']);
    assert('lookup reads: the same files become complete again when the read fault is removed', succeeded(restored) &&
      JSON.stringify(restored.data?.sections) === JSON.stringify(normal.data?.sections));
    assert('lookup reads: output never exposes absolute fixture paths, source secrets or raw error messages', output.every(text =>
      !text.includes(sourceMarker) && !text.includes(errorMarker) && !text.includes(arena) &&
      !text.includes(arena.replace(/\\/g, '/')) && !text.includes(JSON.stringify(arena).slice(1, -1))));
    assert('lookup reads: normal and failing discovery leave fixture bytes unchanged', snapshot() === before);
  } finally {
    if (path.dirname(path.resolve(arena)) !== path.resolve(os.tmpdir()) || !path.basename(arena).startsWith('leerness-lookup-read-')) throw new Error('unexpected lookup fixture root');
    fs.rmSync(arena, { recursive: true, force: true });
  }
}

const dur = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\nCore result: ${total - failed}/${total} passed · ${dur}s`);
if (failed > 0) process.exit(1);
