'use strict';
require('./temp-cleanup').trackTemp(module);
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { planLocal, runLocal, loadWeights, npmLeaves, e2eCases } = require('./ci-shard');
const root = path.resolve(__dirname, '..');
const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-local-suite-'));
const weights = loadWeights();
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`PASS ${name}`); }
async function main() {
  await check('whole-suite plan preserves every leaf and every E2E case exactly once', () => {
    const scripts = require('../package.json').scripts;
    const leaves = npmLeaves(scripts, 'test');
    const cases = e2eCases(fs.readFileSync(path.join(root, 'scripts/e2e.js'), 'utf8')).keys;
    for (const jobs of [1, 2, 4, 8]) {
      const plan = planLocal(scripts, 'test', jobs, weights, root);
      assert.equal(plan.leaves, leaves.length);
      const indices = [...new Set(plan.tasks.map(t => t.index))].sort((a, b) => a - b);
      assert.deepEqual(indices, leaves.map((_, i) => i));
      assert.deepEqual(plan.tasks.flatMap(t => t.cases || []).sort(), [...cases].sort());
      assert.equal(plan.tasks.filter(t => !t.shard).length, leaves.length - 1);
    }
    for (const jobs of [0, -1, 1.5, 9, NaN]) assert.throws(() => planLocal(scripts, 'test', jobs, weights), /jobs/);
    assert.throws(() => planLocal(scripts, 'test:parallel', 2, weights), /recursive/);
    assert.throws(() => planLocal({ test: 'npm run test' }, 'test', 2, weights), /cycle/);
    assert.throws(() => planLocal({ test: 'node --test a.js b.js' }, 'test', 2, weights), /unsupported/);
  });
  const fixture = path.join(arena, 'space [glob]');
  fs.mkdirSync(fixture);
  fs.writeFileSync(path.join(fixture, 'worker.js'), `
const fs=require('fs'),os=require('os'),assert=require('assert'),path=require('path');
const key=process.argv[2],start=Date.now();
assert(!process.env.LEERNESS_E2E_SHARD); assert(!process.env.LEERNESS_CI_SHARD_TIMES);
assert(!process.env.NODE_TEST_CONTEXT); assert(!process.env.LEERNESS_E2E_TIMES);
fs.writeFileSync(path.join(os.tmpdir(),'fixed-fixture'),key);
setTimeout(()=>{ assert.equal(fs.readFileSync(path.join(os.tmpdir(),'fixed-fixture'),'utf8'),key);
fs.writeFileSync(key+'.json',JSON.stringify({start,end:Date.now(),home:os.homedir(),temp:os.tmpdir()}));
console.log('executed '+key); process.exitCode=key==='bad'?7:0; },180);
`);
  fs.writeFileSync(path.join(fixture, 'runner.js'), "require('node:test')('real test execution',()=>require('fs').writeFileSync('test-ran','yes'));\n");
  await check('bounded real children retain failures, run later leaves, isolate paths and honor node --test', async () => {
    const report = await runLocal('test', 2, {
      root: fixture, weights, outputParent: arena, log: () => {},
      scripts: { test: 'node worker.js a && node worker.js bad && node worker.js c && node --test runner.js && node missing.js' },
      env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8', LEERNESS_E2E_SHARD: '1/2',
        LEERNESS_CI_SHARD_TIMES: 'ignored', LEERNESS_E2E_TIMES: 'ignored' },
    });
    assert.equal(report.results.length, 5);
    assert.equal(report.failed.length, 2);
    assert.equal(report.failed.find(r => r.text.endsWith('bad')).status, 7);
    assert.equal(fs.readFileSync(path.join(fixture, 'test-ran'), 'utf8'), 'yes');
    const rows = ['a', 'bad', 'c'].map(k => JSON.parse(fs.readFileSync(path.join(fixture, k + '.json'))));
    assert.equal(new Set(rows.map(r => r.temp)).size, 3);
    assert.equal(new Set(rows.map(r => r.home)).size, 3);
    const events = rows.flatMap(r => [[r.start, 1], [r.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let active = 0, max = 0;
    for (const [, delta] of events) { active += delta; max = Math.max(max, active); }
    assert.equal(max, 2);
    assert.equal(JSON.parse(fs.readFileSync(path.join(report.output, 'result.json'))).failed.length, 2);
    assert.match(fs.readFileSync(path.join(report.output, '001/output.log'), 'utf8'), /executed bad/);
  });
  const scriptDir = path.join(fixture, 'scripts');
  fs.mkdirSync(scriptDir);
  fs.writeFileSync(path.join(scriptDir, 'ci-shard.js'), `module.exports=require(${JSON.stringify(require.resolve('./ci-shard'))});\n`);
  const e2eFile = path.join(scriptDir, 'e2e.js');
  const source = "const e2eShard = require('./ci-shard').e2eShard(__filename, []);\n"
    + '// e2e-shard: cases start here\n'
    + ['fixture-a', 'fixture-b', 'fixture-c'].map(k => `if (e2eShard.take('${k}')) {\n console.log('${k}');\n}\n`).join('')
    + 'setImmediate(() => {\n const report=e2eShard.finish(); if(!report.ok)process.exitCode=1;\n});\n';
  fs.writeFileSync(e2eFile, source);
  await check('real E2E shards report the complete partition and reject absent execution evidence', async () => {
    const options = { root: fixture, scripts: { test: 'node scripts/e2e.js' }, weights, outputParent: arena, log: () => {} };
    const good = await runLocal('test', 2, options);
    assert.equal(good.failed.length, 0);
    assert.equal(good.tasks, 2);
    const observed = good.results.flatMap(r => Object.keys(JSON.parse(fs.readFileSync(path.join(good.output, String(r.id).padStart(3, '0'), 'e2e-times.json')))));
    assert.deepEqual(observed.sort(), ['fixture-a', 'fixture-b', 'fixture-c']);
    fs.writeFileSync(e2eFile, source.replace('const report=e2eShard.finish(); if(!report.ok)process.exitCode=1;', 'process.exitCode=0;'));
    const bad = await runLocal('test', 2, options);
    assert.equal(bad.failed.length, 2);
    assert.ok(bad.failed.every(r => r.status === 0 && /execution record/.test(r.coverageError)));
  });
  await check('interruption stops descendants and records unstarted work as failed', async () => {
    fs.writeFileSync(path.join(fixture, 'grand.js'), "const fs=require('fs'); setInterval(()=>fs.writeFileSync('heartbeat',String(Date.now())),25);\n");
    fs.writeFileSync(path.join(fixture, 'hang.js'), "require('child_process').spawn(process.execPath,['grand.js'],{stdio:'ignore'});setInterval(()=>{},1000);\n");
    const heartbeat = path.join(fixture, 'heartbeat');
    let fired = false;
    const timer = setInterval(() => {
      if (!fired && fs.existsSync(heartbeat)) { fired = true; process.emit('SIGINT'); }
    }, 25);
    const deadline = setTimeout(() => { process.emit('SIGINT'); }, 10000);
    let report;
    try {
      report = await runLocal('test', 1, { root: fixture, weights, outputParent: arena, log: () => {},
        scripts: { test: 'node hang.js && node worker.js never' } });
    } finally { clearInterval(timer); clearTimeout(deadline); }
    assert.ok(fired, 'descendant actually started');
    assert.equal(report.cancelled, 'SIGINT');
    assert.equal(report.failed.length, 2);
    assert.ok(report.failed.some(r => r.error === 'not started'));
    assert.equal(fs.existsSync(path.join(fixture, 'never.json')), false);
    await new Promise(resolve => setTimeout(resolve, 300));
    const before = fs.readFileSync(heartbeat, 'utf8');
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(fs.readFileSync(heartbeat, 'utf8'), before, 'descendant heartbeat stopped');
  });
  await check('a reporting failure cannot become a successful suite', async () => {
    const lines = [];
    let injected = false;
    const report = await runLocal('test', 1, { root: fixture, weights, outputParent: arena,
      scripts: { test: 'node worker.js reporting' }, log: line => {
        if (!injected && line.startsWith('ci-local: ok ')) { injected = true; throw Error('controlled reporting failure'); }
        lines.push(line);
      } });
    assert.ok(injected);
    assert.equal(report.ok, false);
    assert.equal(report.cancelled, 'runner-error');
    assert.match(report.infrastructureError, /controlled reporting failure/);
    assert.match(lines.at(-1), /^ci-local: FAIL/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(report.output, 'result.json'))).ok, false);
  });
  await check('deep evidence folders do not lengthen Git boundary fixtures', async () => {
    const deep = path.join(arena, 'long-evidence-directory-name-with-many-characters');
    fs.mkdirSync(deep);
    const helper = path.join(root, 'scripts/openai-ui-review-fixture.js');
    fs.writeFileSync(path.join(fixture, 'git-fixture.js'), `
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert');
const arena=fs.mkdtempSync(path.join(os.tmpdir(),'lr-observation-'));
if(process.platform==='win32')assert.ok(fs.realpathSync.native(arena).length<=69,'Windows boundary fixture has enough path budget');
require(${JSON.stringify(helper)}).setup(path.join(os.tmpdir(),'project'),{ledger:true});
console.log('real Git fixture initialized');
`);
    const report = await runLocal('test', 1, { root: fixture, weights, outputParent: deep, log: () => {},
      scripts: { test: 'node git-fixture.js' } });
    assert.equal(report.ok, true, JSON.stringify(report.failed));
    const context = JSON.parse(fs.readFileSync(path.join(report.output, '000/context.json')));
    assert.equal(context.temporaryDirectory, report.results[0].temporaryDirectory);
    assert.ok(!context.temporaryDirectory.startsWith(deep));
    assert.match(fs.readFileSync(path.join(report.output, '000/output.log'), 'utf8'), /real Git fixture initialized/);
  });
  console.log(`Tests: ${passed}/${passed} passed; evidence ${arena}`);
}
main().catch(e => { console.error(e.stack); console.error(`Evidence: ${arena}`); process.exitCode = 1; });
