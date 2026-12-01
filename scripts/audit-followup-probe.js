'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const root = path.resolve(process.env.LEERNESS_AUDIT_ROOT || path.join(__dirname, '..'));
const cli = path.join(root, 'bin/leerness.js');
const env = {...process.env, LEERNESS_OFFLINE: '1', LEERNESS_NO_PROMPT: '1', LEERNESS_NO_SESSION_PRESENCE: '1', LEERNESS_NO_AUTOCHCP: '1', LEERNESS_NO_AUTO_ROADMAP:'1', LEERNESS_LANG: 'en'};
const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-followup-'));
function run(args, input) {
  const result = cp.spawnSync(process.execPath, [cli, ...args], {cwd: arena, env, input, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024});
  assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
  return result.stdout;
}
function rpc(messages) {
  return run(['mcp', 'serve'], messages.map(value => JSON.stringify(value)).join('\n') + '\n').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}
test('MCP rejects invalid envelopes, IDs and missing tool parameters with protocol errors', () => {
  const messages = [null, 42, 'invalid', {}, {jsonrpc: '1.0', id: 1, method: 'ping'}, {jsonrpc: '2.0', id: {}, method: 'ping'}, {jsonrpc: '2.0', id: null, method: 'ping'}, {jsonrpc: '2.0', id: 1.5, method: 'ping'}, {jsonrpc: '2.0', id: 2, method: 'tools/call'}, {jsonrpc: '2.0', id: 3, method: 'tools/call', params: []}, {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'leerness_handoff', arguments: null}}];
  const out = rpc(messages);
  assert.equal(out.length, messages.length);
  assert.deepEqual(out.map(x => x.error?.code), [...Array(8).fill(-32600), -32602, -32602, -32602]);
  assert.deepEqual(out.slice(8).map(x => x.id), [2,3,4]);
});
test('MCP batch responds once, omits notifications and keeps processing later valid input', () => {
  const out = rpc([[], [1, {jsonrpc:'2.0',method:'notifications/initialized'}, {jsonrpc:'2.0',id:'p',method:'ping'}], [{jsonrpc:'2.0',method:'notifications/initialized'}], {jsonrpc:'2.0',id:'n',method:'notifications/unknown'}, {jsonrpc:'2.0',id:'last',method:'ping'}]);
  assert.equal(out.length, 4);
  assert.equal(out[0].error.code, -32600);
  assert.equal(out[1].length, 2);
  assert.equal(out[1][0].error.code, -32600);
  assert.deepEqual(out[1][1], {jsonrpc:'2.0',id:'p',result:{}});
  assert.equal(out[2].error.code, -32601);
  assert.equal(out[3].id, 'last');
});
test('done is recorded without a compulsory gate and handoff distinguishes evidence from verification', () => {
  const workspace = path.join(arena, '.leerness');
  fs.mkdirSync(workspace);
  fs.writeFileSync(path.join(workspace, 'HARNESS_VERSION'), '2.0.0\n');
  const tracker = path.join(workspace, 'progress-tracker.md');
  fs.writeFileSync(tracker, '| ID | Status | Request | Evidence | Next | Updated |\n|---|---|---|---|---|---|\n| T-0001 | in-progress | original requirement | user-request | - | 2026-11-22 |\n| T-0002 | done | another requirement | src/app.js tests 2/2 | - | 2026-11-22 |\n');
  fs.writeFileSync(path.join(workspace, 'plan.md'), '# Plan\n');
  const updated = JSON.parse(run(['task','update','T-0001','--status','done','--path',arena,'--json']));
  assert.equal(updated.ok, true);
  assert.equal(updated.completion.verification, 'not_run');
  assert.equal(updated.completion.withoutEvidence, 1);
  const before = fs.readFileSync(tracker);
  const handoff = JSON.parse(run(['handoff',arena,'--json']));
  assert.deepEqual(handoff.completion, {statusBasis:'recorded_status',declaredDone:2,withEvidence:1,withoutEvidence:1,evidenceMissingIds:['T-0001'],verification:'not_run'});
  const compact = run(['handoff',arena,'--compact']);
  assert.match(compact, /declared done/);
  assert.match(compact, /evidence not verified/);
  assert.match(compact, /missing evidence 1/);
  assert.deepEqual(fs.readFileSync(tracker), before);
  const plain = run(['task','update','T-0001','--status','done','--path',arena]);
  assert.match(plain, /evidence not verified/);
  const memo = JSON.parse(run(['task','update','T-0001','--memo','Preserve the original requirement','--path',arena,'--json']));
  assert.equal(memo.memoAppended,true);
  assert.equal(memo.completion.withoutEvidence,1);
  const added = JSON.parse(run(['task','add','A declared completion','--status','done','--path',arena,'--json']));
  assert.equal(added.completion.verification,'not_run');
  assert.equal(added.completion.withoutEvidence,1);
});

test('audited English installation, memory and audit output uses English; Korean controls remain', () => {
  const project=path.join(arena,'english');
  const commands=[['init',project,'--yes','--language','en'],['decision','add','Choose amber','--reason','Stable interface'],['decision','list'],['lesson','save','Retain the original request'],['lesson','list'],['memory','status'],['decision','drop','Choose amber'],['memory','restore','decisions','Choose amber'],['scan','secrets',project],['audit',project],['task','add','Create amber feature']];
  for(const args of commands) {
    const text=run([...args,'--path',project]);
    assert.doesNotMatch(text, /\p{Script=Hangul}/u, args.join(' ')+'\n'+text);
  }
  for(const args of [['decision','list'],['lesson','list'],['memory','status']]) assert.match(run([...args,'--path',project,'--language','ko']), /\p{Script=Hangul}/u);
});

test('Windows encoding inspection resolves the system utility without executing PATH locators', {skip:process.platform !== 'win32'}, () => {
  const code = `const cp=require('node:child_process');const calls=[];cp.spawnSync=(file,args)=>{calls.push([file,args]);return {status:0,stdout:'Active code page: 65001',stderr:''}};const api=require(${JSON.stringify(cli)});const value=api._collectRuntimeEnv({tools:false});process.stdout.write(JSON.stringify({calls,codepage:value.locale.codepage}));`;
  const systemDir = path.join(process.env.SystemRoot || process.env.WINDIR, 'System32');
  for (const knownPowerShell of [true, false]) {
    const childEnv = { ...env };
    for (const key of Object.keys(childEnv)) {
      if (/^(PSModulePath|POWERSHELL_DISTRIBUTION_CHANNEL)$/i.test(key)) delete childEnv[key];
    }
    if (knownPowerShell) childEnv.POWERSHELL_DISTRIBUTION_CHANNEL = 'fixture';
    const result = cp.spawnSync(process.execPath, ['-e', code], { cwd: arena, env: childEnv, encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stderr);
    const { calls, codepage } = JSON.parse(result.stdout);
    assert.equal(codepage, 65001);
    const pages = calls.filter(([file]) => /^chcp(?:\.com)?$/i.test(path.basename(file)));
    assert.deepEqual(pages.map(([file, args]) => [file.toLowerCase(), args]), [[path.join(systemDir, 'chcp.com').toLowerCase(), []]]);
    const locators = calls.filter(([file]) => /^where(?:\.exe)?$/i.test(path.basename(file)));
    if (knownPowerShell) assert.equal(locators.length, 0);
    for (const [file, args] of locators) {
      // With no host metadata the independent shell-version probe can look up PowerShell.
      assert.equal(file.toLowerCase(), path.join(systemDir, 'where.exe').toLowerCase());
      assert.deepEqual(args, ['powershell']);
    }
  }
});

test('lint catches CommonJS and ESM syntax without executing source and retains JSON checks', () => {
  const directory=path.join(arena,'lint'), scripts=path.join(directory,'scripts');
  fs.mkdirSync(scripts,{recursive:true});
  fs.writeFileSync(path.join(directory,'package.json'),JSON.stringify({scripts:{test:'node scripts/good.js'}}));
  fs.writeFileSync(path.join(scripts,'good.js'),`require('node:fs').writeFileSync(${JSON.stringify(path.join(directory,'EXECUTED'))},'bad');`);
  fs.writeFileSync(path.join(scripts,'bad.cjs'),'module.exports = ;');
  fs.writeFileSync(path.join(scripts,'bad.mjs'),'export const x = ;');
  const lint=path.join(root,'scripts/lint.js');
  let result=cp.spawnSync(process.execPath,[lint,directory],{encoding:'utf8',timeout:30000,env});
  assert.equal(result.status,1);
  assert.match(result.stdout,/bad\.cjs/);
  assert.match(result.stdout,/bad\.mjs/);
  assert.ok(!fs.existsSync(path.join(directory,'EXECUTED')));
  fs.writeFileSync(path.join(scripts,'bad.cjs'),'module.exports = 1;');
  fs.writeFileSync(path.join(scripts,'bad.mjs'),'export const x = 1;');
  fs.writeFileSync(path.join(scripts,'bad.json'),'{');
  result=cp.spawnSync(process.execPath,[lint,directory],{encoding:'utf8',timeout:30000,env});
  assert.equal(result.status,1);
  assert.match(result.stdout,/json:.*bad.json/);
  fs.writeFileSync(path.join(scripts,'bad.json'),'{}');
  result=cp.spawnSync(process.execPath,[lint,directory],{encoding:'utf8',timeout:30000,env});
  assert.equal(result.status,0,result.stdout+result.stderr);
});
