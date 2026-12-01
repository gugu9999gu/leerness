'use strict';
require('./temp-cleanup').trackTemp(module);  
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const { createHash } = require('crypto');
if (!process.argv.includes('--worker')) {
  require('./temp-cleanup').runIsolatedWorker(__filename, 'leerness-context-current-', 'CONTEXT_PROBE_ROOT', 240000);
  return;
}
const arena = process.env.CONTEXT_PROBE_ROOT, cli = path.resolve(__dirname, '../bin/leerness.js');
const current = require('../lib/context-current');
const sample = '한글 English 日本語 e\u0301 🐝';
const header = '# Progress\n| ID | Status | Request | Evidence | Next Action | Updated |\n|---|---|---|---|---|---|\n';
const row = (id, status, request = sample, updated = '2026-09-22') => `| ${id} | ${status} | ${request} | source-${id} | next-${id} | ${updated} |\n`;
const tracker = header + row('T-0001', 'in-progress') + row('T-0002', 'done');
const rules = '# Rules\nCustom read instruction: keep this intact.\n| R-0001 | every-round | ' + sample + ' | today | active | - |\n';
const legacy = '---\r\ncustom: preserved\r\n---\r\n# User handoff\r\nDo not deploy without approval.\r\n' + sample + '\r\n';
let sequence = 0, passed = 0, failed = 0;
const filterAt = process.argv.indexOf('--match'), filter = filterAt < 0 ? '' : process.argv[filterAt + 1];
function test(name, fn) { if (filter && !name.includes(filter)) return;try { fn();passed++;console.log('PASS ' + name); } catch (e) { failed++;console.error('FAIL ' + name + ': ' + e.stack); } }
function fixture(values = {}) {
  const dir = path.join(arena, (++sequence) + '-한글 project'), ws = path.join(dir, '.leerness');fs.mkdirSync(ws, { recursive: true });
  const files = { HARNESS_VERSION: require('../package.json').version, LANGUAGE: 'en', 'progress-tracker.md': tracker, 'rules.md': rules, 'session-handoff.md': legacy, 'current-state.md': '# State\n## Now\nUser now\n## Next\nUser next\n## Blockers\nUser hold\n## Notes\n' + sample, 'task-log.md': '# Log\n', 'review-evidence.md': '# Evidence\nkeep this source\n', ...values };
  for (const [name, value] of Object.entries(files)) if (value !== null) fs.writeFileSync(path.join(ws, name), value);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'context-fixture', version: '1.0.0' }));
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'Explicit user read instructions remain authoritative.');
  return { dir, ws, file: name => path.join(ws, name) };
}
function state(file) { const s = fs.statSync(file, { bigint: true });return { sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'), mtime: String(s.mtimeNs) }; }
function tree(dir, ignored = new Set()) { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => !ignored.has(path.join(dir, e.name))).sort((a, b) => a.name.localeCompare(b.name)).map(e => [e.name, e.isDirectory() ? tree(path.join(dir, e.name), ignored) : state(path.join(dir, e.name))]); }
const hook = path.join(arena, 'read-boundary.cjs');
fs.writeFileSync(hook, String.raw`
const fs=require('fs'),cp=require('child_process'),path=require('path'),mode=process.env.CONTEXT_READ_MODE;
const forbidden=p=>typeof p==='string'&&(/[/\\]archive[/\\]/.test(p)||(mode==='metadata'&&/[/\\]\.leerness[/\\].*\.md$/.test(p)));
for(const name of ['readFileSync','openSync']){const original=fs[name];fs[name]=function(p,...args){if(forbidden(p))throw Error('Forbidden history/body read: '+p);return original.call(fs,p,...args);};}
cp.spawnSync=()=>{throw Error('Unexpected child process');};
if(mode==='changed'){const mod=require(path.join(process.env.CONTEXT_LIB,'memory-input')),capture=mod.captureCheckedFileInput;let fired=false;mod.captureCheckedFileInput=function(p,o){const value=capture(p,o);if(!fired&&p.endsWith('progress-tracker.md')){fired=true;fs.appendFileSync(p,'\nConcurrent source winner\n');}return value;};}
`);
function call(f, args, { human = false, mode = '', positional = false, cwd = f.dir, language = 'en' } = {}) {
  const r = cp.spawnSync(process.execPath, [...(mode ? ['--require', hook] : []), cli, ...args, ...(positional ? [f.dir] : ['--path', f.dir]), ...(human ? [] : ['--json'])], { cwd, encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, LEERNESS_LANG: language, LEERNESS_OFFLINE: '1', LEERNESS_NO_AUTOCHCP: '1', LEERNESS_NO_STALE_CHECK: '1', LEERNESS_NO_PATH_CHECK: '1', CONTEXT_READ_MODE: mode, CONTEXT_LIB: path.resolve(__dirname, '../lib') } });
  assert.ifError(r.error);return r;
}
function good(r) { assert.strictEqual(r.status, 0, r.stdout + r.stderr);return JSON.parse(r.stdout); }
function bad(r, code) { assert.notStrictEqual(r.status, 0, r.stdout + r.stderr);const data = JSON.parse(r.stdout);if (code) assert.strictEqual(data.code, code);return data; }
test('metadata-only sizes never read document bodies or spawn handoff', () => {
  const f = fixture({ 'session-handoff.md': 'x'.repeat(5 * 1024 * 1024) }), before = tree(f.dir);
  const data = good(call(f, ['context', 'budget', '--files-only'], { mode: 'metadata' }));
  assert.strictEqual(data.files.length, 12);assert.strictEqual(data.over, true);assert.strictEqual(data.archiveBodiesRead, 0);
  assert.strictEqual(data.files.find(x => x.file.endsWith('session-handoff.md')).bytes, 5 * 1024 * 1024);assert.deepStrictEqual(tree(f.dir), before);
});
test('missing files are distinct from unavailable file sizes', () => {
  const f = fixture();fs.mkdirSync(f.file('plan.md'));
  const data = JSON.parse(call(f, ['context', 'budget', '--files-only']).stdout);
  assert.strictEqual(data.ok, false);assert.strictEqual(data.nonRuleBytes, null);assert.strictEqual(data.over, null);
  assert.strictEqual(data.files.find(x => x.file.endsWith('plan.md')).state, 'unavailable');assert.strictEqual(data.files.find(x => x.file.endsWith('guideline.md')).state, 'missing');
});
test('missing harness stays absent on observation', () => {
  const dir = path.join(arena, 'no-harness');fs.mkdirSync(dir);fs.mkdirSync(path.join(dir, '.harness')); // workspace-dir-legacy-fixture
  const f = { dir };const before = tree(dir);bad(call(f, ['context', 'budget', '--files-only']), 'harness_missing');assert.deepStrictEqual(tree(dir), before);
});
test('current view retains full task fields and rules without side effects', () => {
  const f = fixture(), before = tree(f.dir);const data = good(call(f, ['context', 'current']));
  assert.strictEqual(data.rules.text, rules);assert.strictEqual(data.tasks[0].request, sample);assert.strictEqual(data.tasks[0].evidence, 'source-T-0001');
  assert.strictEqual(data.tasks[0].nextAction, 'next-T-0001');assert.strictEqual(data.counts.done, 1);assert.strictEqual(data.navigationOnly, true);
  assert.strictEqual(data.sources[0].sha256, state(f.file('progress-tracker.md')).sha256);assert.deepStrictEqual(tree(f.dir), before);
});
test('large terminal history yields bounded references and full canonical totals', () => {
  const history = Array.from({ length: 1000 }, (_, i) => row(`T-${String(i + 2).padStart(4, '0')}`, 'done', 'Historical narrative '.repeat(8))).join('');
  const f = fixture({ 'progress-tracker.md': header + row('T-0001', 'blocked') + history });
  fs.mkdirSync(path.join(f.ws, 'archive'));fs.writeFileSync(path.join(f.ws, 'archive', 'old.md'), 'Do not read');
  const before = tree(f.dir), data = good(call(f, ['context', 'current'], { mode: 'archive' }));
  assert.strictEqual(data.counts.done, 1000);assert.strictEqual(data.history.shown, 10);assert.strictEqual(data.history.omitted, 990);assert.strictEqual(data.tasks[0].status, 'blocked');
  assert.strictEqual(data.history.references[0].id, 'T-1001');assert.ok(!JSON.stringify(data).includes('Historical narrative'));assert.deepStrictEqual(tree(f.dir), before);
});
test('explicit completed task selection returns its complete evidence and next action', () => {
  const f = fixture();const data = good(call(f, ['context', 'current', '--task', 'T-0002']));assert.strictEqual(data.tasks.length, 1);assert.strictEqual(data.tasks[0].evidence, 'source-T-0002');assert.strictEqual(data.history.shown, 0);
});
test('terminal aliases are counted and unknown statuses remain active', () => {
  const f = fixture({ 'progress-tracker.md': header + row('T-0001', 'completed') + row('T-0002', 'cancelled') + row('T-0003', 'needs-owner') });
  const data = good(call(f, ['context', 'current']));assert.strictEqual(data.counts.done, 1);assert.strictEqual(data.counts.dropped, 1);assert.strictEqual(data.counts.other, 1);assert.deepStrictEqual(data.tasks.map(t => t.id), ['T-0003']);
});
test('overflow keeps all required task and rule text', () => {
  const long = sample.repeat(1000), f = fixture({ 'progress-tracker.md': header + row('T-0001', 'waiting', long), 'rules.md': rules + long });
  const data = good(call(f, ['context', 'current']));assert.strictEqual(data.size.over, true);assert.strictEqual(data.size.truncated, false);assert.strictEqual(data.tasks[0].request, long);assert.strictEqual(data.rules.text, rules + long);
});
for (const value of ['0', '51', '-1', '1.5', 'banana']) test('invalid recent limit is rejected: ' + value, () => {
  const f = fixture(), before = tree(f.dir);bad(call(f, ['context', 'current', '--limit', value]), value === '-1' ? 'invalid_context_option' : 'invalid_limit');assert.deepStrictEqual(tree(f.dir), before);
});
test('reference limit and positional project selection are honored', () => {
  const f = fixture(), data = good(call(f, ['context', 'current', '--limit', '1'], { positional: true, cwd: arena }));assert.strictEqual(data.root, f.dir);assert.strictEqual(data.history.shown, 1);
});
test('unknown task and invalid task IDs never widen scope', () => {
  const f = fixture();bad(call(f, ['context', 'current', '--task', 'T-9999']), 'task_not_found');bad(call(f, ['context', 'current', '--task', '../elsewhere']), 'invalid_task');
});
test('missing or repeated task and limit values do not silently widen scope', () => {
  const f = fixture();for (const flags of [['--task'], ['--task='], ['--limit'], ['--limit', '1', '--limit', '2'], ['--task', 'T-0001', '--task', 'T-0002']]) {
    const result = bad(call(f, ['context', 'current', ...flags]));assert.ok(['missing_flag_value', 'invalid_context_option'].includes(result.code));
  }
});
for (const name of ['progress-tracker.md', 'rules.md']) test('invalid UTF-8 refuses current view: ' + name, () => {
  const f = fixture();fs.appendFileSync(f.file(name), Buffer.from([0xff]));const before = tree(f.dir);bad(call(f, ['context', 'current']), 'E_TEXT_ENCODING');assert.deepStrictEqual(tree(f.dir), before);
});
test('oversized source fails instead of truncating rules', () => {
  const f = fixture({ 'rules.md': 'x'.repeat(4 * 1024 * 1024 + 1) });bad(call(f, ['context', 'current']), 'E_STORE_LIMIT');
});
test('missing required rules fail rather than implying no rules', () => {
  const f = fixture({ 'rules.md': null });bad(call(f, ['context', 'current']), 'context_source_missing');
});
test('duplicate and malformed task rows refuse misleading totals', () => {
  for (const text of ['', '# Progress\n', tracker + row('T-0001', 'done'), tracker + '| T-0003 | broken |\n']) {
    const f = fixture({ 'progress-tracker.md': text }), before = tree(f.dir);
    bad(call(f, ['context', 'current']), 'context_source_invalid');assert.deepStrictEqual(tree(f.dir), before);
  }
});
test('source changes during capture fail without overwriting the winner', () => {
  const f = fixture();bad(call(f, ['context', 'current'], { mode: 'changed' }), 'E_STORE_CHANGED');assert.ok(fs.readFileSync(f.file('progress-tracker.md'), 'utf8').includes('Concurrent source winner'));
});
test('source digest changes after an actual rule edit', () => {
  const f = fixture(), first = good(call(f, ['context', 'current']));fs.appendFileSync(f.file('rules.md'), '\nChanged constraint\n');const second = good(call(f, ['context', 'current']));assert.notStrictEqual(first.sources[1].sha256, second.sources[1].sha256);
});
test('human output exposes required reads, full rules and overflow', () => {
  const f = fixture({ 'rules.md': rules.repeat(200) });const r = call(f, ['context', 'current'], { human: true });assert.strictEqual(r.status, 0);assert.ok(r.stdout.includes('OVER'));assert.ok(r.stdout.includes('Explicit') || r.stdout.includes('AGENTS.md'));assert.ok(r.stdout.includes(rules.repeat(200)));
});
for (const language of ['en', 'ko']) test('waiting navigation labels conditions and preserves historical fields: ' + language, () => {
  const statuses = ['waiting', 'on-hold', 'blocked', 'requested', 'planned', 'in-progress', 'incomplete', 'needs-owner', 'done', 'dropped'];
  const f = fixture({ LANGUAGE: language, 'progress-tracker.md': header + statuses.map((status, index) => row('T-' + String(index + 1).padStart(4, '0'), status)).join('') });
  const before = tree(f.dir), data = good(call(f, ['context', 'current'], { language }));
  assert.deepStrictEqual(data.tasks.map(r => r.status), statuses.slice(0, -2));
  for (const r of data.tasks) {
    assert.strictEqual(r.nextAction, 'next-' + r.id);
    assert.strictEqual(r.evidence, 'source-' + r.id);
  }
  const labels = language === 'en'
    ? ['Resume condition', 'Hold note', 'Blocker note', 'Next', 'Next', 'Next', 'Next', 'Recorded note', 'Historical note', 'Historical note']
    : ['재개 조건', '보류 사항', '차단 사항', '다음', '다음', '다음', '다음', '기록 사항', '당시 기록', '당시 기록'];
  const defaultText = call(f, ['context', 'current'], { language, human: true });
  assert.strictEqual(defaultText.status, 0, defaultText.stdout + defaultText.stderr);
  for (let index = 0; index < statuses.length - 2; index++) assert.ok(defaultText.stdout.includes(labels[index] + ': next-T-' + String(index + 1).padStart(4, '0')), defaultText.stdout);
  for (let index = statuses.length - 2; index < statuses.length; index++) {
    const id = 'T-' + String(index + 1).padStart(4, '0');
    const selected = current.currentContext(f.dir, { task: id }, (_root, text) => require('../lib/progress-rows').parseProgressRows(text));
    const rendered = require('../lib/error-language').withErrorLanguage(language, () => current.renderCurrent(selected));
    assert.ok(rendered.includes(labels[index] + ': next-' + id), rendered);
    const exact = selected.tasks[0];
    assert.strictEqual(exact.status, statuses[index]);assert.strictEqual(exact.nextAction, 'next-' + id);assert.strictEqual(exact.evidence, 'source-' + id);
  }
  assert.deepStrictEqual(tree(f.dir), before);
});
test('waiting compact handoff retains bounded condition references and full JSON fields', () => {
  const next = sample.repeat(30);
  const f = fixture({ 'rules.md': '# Rules\n', 'progress-tracker.md': header + Array.from({ length: 12 }, (_, index) => row('T-' + String(index + 1).padStart(4, '0'), 'waiting')).join('').replace(/next-T-\d+/g, next) });
  const before = tree(f.dir), result = call(f, ['handoff', '--compact'], { human: true });
  assert.strictEqual(result.status, 0, result.stdout + result.stderr);
  const lines = result.stdout.split('\n').filter(line => line.startsWith('Resume condition: '));
  assert.strictEqual(lines.length, 10);assert.ok(lines.every(line => line.length <= 200));
  assert.ok(result.stdout.includes('Resume conditions 10/12'));assert.ok(!/^Next:/m.test(result.stdout));
  const data = good(call(f, ['handoff']));assert.strictEqual(data.nextTask, null);assert.strictEqual(data.memorySurface.tasks.byStatus.waiting, 12);
  const selected = current.currentContext(f.dir, {}, (_root, text) => require('../lib/progress-rows').parseProgressRows(text));assert.strictEqual(selected.tasks.length, 12);assert.strictEqual(selected.tasks[0].nextAction, next);
  assert.deepStrictEqual(tree(f.dir), before);
});
for (const language of ['en', 'ko']) test('task drop preserves waiting history and makes retries read-only: ' + language, () => {
  const request = 'Investigate the original failure ' + sample;
  const evidence = 'Original investigation; same-source control passed; cause unknown ' + sample;
  const condition = 'Await the original stderr and failure receipt ' + sample;
  const reason = 'Owner dropped | reproduction unavailable\nContinue product development ' + sample;
  const storedReason = 'Owner dropped | reproduction unavailable Continue product development ' + sample;
  const supplement = 'Additional owner note: keep the earlier investigation';
  const sourceRow = (id, status, text, proof, next) => `| ${id} | ${status} | ${text} | ${proof} | ${next} | 2026-11-30 |\n`;
  const controls = sourceRow('T-0002', 'in-progress', 'Runnable control', 'control evidence', 'Run the focused product test')
    + sourceRow('T-0003', 'waiting', 'Waiting control', 'other evidence', 'Await another source');
  const f = fixture({ LANGUAGE: language, 'rules.md': '# Rules\n', 'progress-tracker.md': header + sourceRow('T-0001', 'waiting', request, evidence, condition) + controls });
  const exact = () => good(call(f, ['context', 'current', '--task', 'T-0001'], { language })).tasks[0];
  const drop = flags => good(call(f, ['task', 'drop', 'T-0001', ...flags], { language }));
  const matchesStored = (result, stored) => {
    for (const key of ['id', 'status', 'evidence', 'nextAction']) assert.strictEqual(result[key], stored[key], 'drop JSON differs from stored ' + key);
  };
  const first = drop(['--reason', reason]), saved = exact();
  assert.strictEqual(saved.request, request);assert.strictEqual(saved.status, 'dropped');
  assert.ok(saved.evidence.includes(evidence), 'drop erased original investigation evidence: ' + JSON.stringify(saved));
  assert.ok(saved.evidence.includes(condition), 'drop erased the previous resume condition: ' + JSON.stringify(saved));
  assert.ok(saved.evidence.includes(storedReason), 'drop omitted the explicit reason: ' + JSON.stringify(saved));
  assert.strictEqual(saved.nextAction, language === 'en' ? 'none' : '없음');matchesStored(first, saved);
  const others = () => fs.readFileSync(f.file('progress-tracker.md'), 'utf8').split('\n').filter(line => /^\| T-000[23] \|/.test(line)).join('\n') + '\n';
  assert.strictEqual(others(), controls);
  const active = good(call(f, ['context', 'current'], { language }));
  assert.deepStrictEqual(active.tasks.map(task => task.id), ['T-0002', 'T-0003']);
  assert.strictEqual(good(call(f, ['handoff'], { language })).nextTask.id, 'T-0002');
  const ignored = new Set([f.file('cache/usage-stats.json')]);
  for (const flags of [['--reason', reason], []]) {
    const before = tree(f.dir, ignored), retry = drop(flags);
    matchesStored(retry, saved);assert.deepStrictEqual(exact(), saved);
    assert.deepStrictEqual(tree(f.dir, ignored), before, 'repeated drop rewrote project files');
  }
  const extra = drop(['--reason', supplement]), supplemented = exact();matchesStored(extra, supplemented);
  assert.strictEqual(supplemented.request, request);assert.strictEqual(supplemented.status, 'dropped');
  assert.strictEqual(supplemented.nextAction, saved.nextAction);
  for (const retained of [evidence, condition, storedReason, supplement]) {
    assert.ok(supplemented.evidence.includes(retained), 'supplement erased history: ' + retained);
    assert.strictEqual(supplemented.evidence.split(retained).length - 1, 1, 'drop duplicated history: ' + retained);
  }
  const beforeMissing = tree(f.dir, ignored);
  bad(call(f, ['task', 'drop', 'T-9999', '--reason', reason], { language }), 'task_not_found');
  assert.deepStrictEqual(tree(f.dir, ignored), beforeMissing);assert.strictEqual(others(), controls);
  assert.strictEqual(good(call(f, ['handoff'], { language })).nextTask.id, 'T-0002');
});
for (const legacyFields of [false, true]) test('task drop preserves empty or legacy records: ' + (legacyFields ? 'legacy dropped' : 'empty waiting'), () => {
  const evidence = legacyFields ? 'Prior investigation in an older dropped record' : '';
  const condition = legacyFields ? 'Previous resume condition from the older record' : '';
  const request = 'Retained original request ' + sample, reason = 'Owner confirms the drop';
  const f = fixture({ 'rules.md': '# Rules\n', 'progress-tracker.md': header + `| T-0001 | ${legacyFields ? 'dropped' : 'waiting'} | ${request} | ${evidence} | ${condition} | 2026-11-18 |\n` });
  const result = good(call(f, ['task', 'drop', 'T-0001', '--reason', reason]));
  const saved = good(call(f, ['context', 'current', '--task', 'T-0001'])).tasks[0];
  assert.strictEqual(saved.request, request);assert.strictEqual(saved.status, 'dropped');assert.strictEqual(saved.nextAction, 'none');
  for (const retained of [evidence, condition, reason].filter(Boolean)) assert.ok(saved.evidence.includes(retained), 'drop erased legacy history: ' + retained);
  for (const key of ['id', 'status', 'evidence', 'nextAction']) assert.strictEqual(result[key], saved[key]);
  const ignored = new Set([f.file('cache/usage-stats.json')]), before = tree(f.dir, ignored);
  good(call(f, ['task', 'drop', 'T-0001']));assert.deepStrictEqual(tree(f.dir, ignored), before);
  assert.strictEqual(good(call(f, ['handoff'])).nextTask, null);
});
test('waiting drop and candidate-only evidence never revive operational recommendations in either language', () => {
  const language = 'en';
  const operation = 'Apply changes to the example service';
  const condition = 'Resume after the owner approves remote access';
  const reason = '2000-01-02 dropped fixture-drop; #9001 dropped; no operational next action';
  const candidate = 'Candidate-only validation approved; #9002 tests passed and merged fixture-merge; production writes excluded';
  const sourceRow = (id, status, request, evidence, next) => `| ${id} | ${status} | ${request} | ${evidence} | ${next} | 2000-01-03 |\n`;
  const plan = '<!-- leerness:owner-priorities:start -->\n1. Operational work T-9001\n2. Waiting control T-9002\n3. Executable control T-0001\n<!-- leerness:owner-priorities:end -->\n';
  const f = fixture({ LANGUAGE: language, 'rules.md': '# Rules\n', 'plan.md': plan, 'progress-tracker.md': header + sourceRow('T-9001', 'in-progress', operation, 'original request', operation) + sourceRow('T-9002', 'waiting', 'Waiting control', 'preserved waiting evidence', condition) });
  good(call(f, ['task', 'drop', 'T-9001', '--reason', reason], { language }));
  good(call(f, ['task', 'update', 'T-9001', '--memo', candidate], { language }));
  good(call(f, ['task', 'update', 'T-9001', '--evidence', reason + '; ' + candidate], { language }));
  const original = state(f.file('progress-tracker.md'));
  const beforeRead = tree(f.dir);
  const all = { tasks: require('../lib/progress-rows').parseProgressRows(fs.readFileSync(f.file('progress-tracker.md'), 'utf8')) };
  const dropped = all.tasks.find(r => r.id === 'T-9001');assert.strictEqual(dropped.status, 'dropped');assert.strictEqual(dropped.evidence, reason + '; ' + candidate);
  assert.strictEqual(dropped.nextAction, language === 'en' ? 'none' : '없음');
  assert.ok(fs.readFileSync(f.file('task-log.md'), 'utf8').includes(candidate));
  const view = good(call(f, ['context', 'current'], { language }));assert.deepStrictEqual(view.tasks.map(r => r.id), ['T-9002']);assert.strictEqual(view.tasks[0].nextAction, condition);
  const exact = good(call(f, ['context', 'current', '--task', 'T-9001'], { language }));assert.deepStrictEqual(exact.tasks[0], dropped);
  assert.strictEqual(good(call(f, ['handoff'], { language })).nextTask, null);
  for (const textLanguage of ['en', 'ko']) for (const flags of [[], ['--compact']]) {
    const result = call(f, ['handoff', ...flags], { language: textLanguage, human: true });assert.strictEqual(result.status, 0, result.stdout + result.stderr);
    assert.ok(result.stdout.includes((textLanguage === 'en' ? 'Resume condition: ' : '재개 조건: ') + 'T-9002 [waiting] ' + condition), result.stdout);
    assert.ok(!/^(?:Next|다음):/m.test(result.stdout), result.stdout);
  }
  assert.deepStrictEqual(state(f.file('progress-tracker.md')), original);
  assert.deepStrictEqual(tree(f.dir), beforeRead);
  const usageStats = new Set([f.file('cache/usage-stats.json')]);
  const beforeInvalid = tree(f.dir, usageStats);
  for (const id of ['T-9001', 'T-9002']) {
    assert.throws(() => require('../lib/session-next').selectNextTask(all.tasks, plan, id), { code: 'invalid_next_task' });
  }
  const rejected = bad(call(f, ['session', 'close', '--task', 'T-9001', '--no-suggest', '--no-record'], { language }), 'error');
  assert.ok(JSON.stringify(rejected).includes('Selected next task is missing or not actionable: T-9001'));
  assert.deepStrictEqual(tree(f.dir, usageStats), beforeInvalid);
  let closed = good(call(f, ['session', 'close', '--no-suggest', '--no-record'], { language }));
  assert.deepStrictEqual(closed.nextTask, { id: null, source: 'none' });assert.strictEqual(closed.nextExactStep, null);
  let handoff = fs.readFileSync(f.file('session-handoff.md'), 'utf8');
  assert.ok(handoff.includes('T-9002 Waiting control → ' + (language === 'en' ? 'resume condition' : '재개 조건') + ': ' + condition), handoff);
  assert.ok(!handoff.split('## Next Exact Step\n')[1].includes(operation));
  assert.deepStrictEqual(state(f.file('progress-tracker.md')), original);
  fs.appendFileSync(f.file('progress-tracker.md'), sourceRow('T-0001', 'requested', 'Actionable control', 'candidate merged does not change status', 'Run focused control test'));
  assert.strictEqual(good(call(f, ['handoff'], { language })).nextTask.id, 'T-0001');
  closed = good(call(f, ['session', 'close', '--task', 'T-0001', '--no-suggest', '--no-record'], { language }));
  assert.strictEqual(closed.nextTask.id, 'T-0001');assert.strictEqual(closed.nextExactStep, 'Run focused control test');
});
test('handoff preserves old frontmatter and custom prose across repeated updates', () => {
  const first = current.updateHandoff(legacy, '# Session Handoff\nfirst\n', 'fixture');
  const second = current.updateHandoff(first, '# Session Handoff\nsecond\n', 'fixture');
  assert.ok(second.startsWith(legacy.split('# User')[0]));assert.ok(second.endsWith(legacy.slice(legacy.indexOf('# User'))));
  assert.strictEqual((second.match(/current-handoff:start/g) || []).length, 1);assert.ok(!second.includes('first\n'));assert.ok(second.includes('second\n'));
});
test('malformed ownership markers fail without guessing their scope', () => {
  for (const value of ['<!-- leerness:current-handoff:start -->\n', '<!-- leerness:current-handoff:end -->\n<!-- leerness:current-handoff:start -->', 'inline <!-- leerness:current-handoff:start -->\n<!-- leerness:current-handoff:end -->']) assert.throws(() => current.updateHandoff(value, 'new', 'fixture'), { code: 'E_TEXT_FORMAT' });
});
test('reserved markers in generated user input are rejected', () => {
  assert.throws(() => current.updateHandoff('', '<!-- leerness:current-handoff:start -->', 'fixture'), { code: 'E_TEXT_FORMAT' });
});
test('markers in code examples or metadata are not treated as owned prose', () => {
  const marked = '<!-- leerness:current-handoff:start -->\nexample\n<!-- leerness:current-handoff:end -->\n';
  for (const input of ['```md\n' + marked + '```\n', '~~~\n' + marked + '~~~\n', '---\n' + marked + '---\n']) assert.throws(() => current.updateHandoff(input, 'new', 'fixture'), { code: 'E_TEXT_FORMAT' });
});
test('session close limits generated history while keeping canonical tasks and user prose', () => {
  const history = Array.from({ length: 45 }, (_, i) => row(`T-${String(i + 10).padStart(4, '0')}`, i % 2 ? 'done' : 'dropped', 'OLD_NARRATIVE_' + i)).join('');
  const f = fixture({ 'progress-tracker.md': tracker + row('T-0003', 'planned') + row('T-0004', 'requested') + row('T-0005', 'needs-owner') + history });
  const original = state(f.file('progress-tracker.md'));
  const first = good(call(f, ['session', 'close', '--no-suggest', '--no-record']));
  assert.strictEqual(first.historyReferences.done.shown, 10);assert.strictEqual(first.historyReferences.dropped.shown, 10);
  assert.strictEqual(first.contextReading.mode, 'metadata-only');assert.deepStrictEqual(state(f.file('progress-tracker.md')), original);
  let handoff = fs.readFileSync(f.file('session-handoff.md'), 'utf8');assert.ok(!handoff.includes('OLD_NARRATIVE_'));assert.ok(handoff.includes('T-0003'));assert.ok(handoff.includes('T-0004'));assert.ok(handoff.includes('T-0005'));assert.ok(handoff.endsWith(legacy.slice(legacy.indexOf('# User'))));
  good(call(f, ['session', 'close', '--no-suggest', '--no-record']));handoff = fs.readFileSync(f.file('session-handoff.md'), 'utf8');
  assert.strictEqual((handoff.match(/current-handoff:start/g) || []).length, 1);assert.deepStrictEqual(state(f.file('progress-tracker.md')), original);
  const cs = fs.readFileSync(f.file('current-state.md'), 'utf8');for (const value of ['User now', 'User next', 'User hold', sample]) assert.ok(cs.includes(value));
});
test('close human output references full terminal totals without full historical requests', () => {
  const f = fixture({ 'progress-tracker.md': header + row('T-0001', 'done', 'UNIQUE_OLD_REQUEST') });const r = call(f, ['session', 'close', '--no-suggest', '--no-record'], { human: true });assert.strictEqual(r.status, 0, r.stdout + r.stderr);assert.ok(r.stdout.includes('1 total'));assert.ok(!r.stdout.includes('UNIQUE_OLD_REQUEST'));
});
console.log(`context-current: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
