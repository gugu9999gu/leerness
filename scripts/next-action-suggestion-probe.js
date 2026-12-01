#!/usr/bin/env node
'use strict';
require('./temp-cleanup').trackTemp(module);  

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const cliPath = path.join(__dirname, '..', 'bin', 'leerness.js');
const { _suggestNextActions, _buildAutoResumePlan } = require(cliPath);
const offenders = [];
const run = (args, cwd) => cp.spawnSync(process.execPath, [cliPath, ...args], {
  cwd,
  encoding: 'utf8',
  timeout: 15000,
  env: { ...process.env, LEERNESS_OFFLINE: '1', LEERNESS_NO_PROMPT: '1' }
});
const writeQueue = (root, queue) => {
  const dir = path.join(root, '.leerness');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'next-action-queue.json'), JSON.stringify({ queue, at: new Date().toISOString() }, null, 2), 'utf8');
};
const commandArgs = (command) => (String(command).match(/"[^"]*"|\S+/g) || []).map(x => x.startsWith('"') ? x.slice(1, -1) : x);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const hasLegacySuggestion = actions => (Array.isArray(actions) ? actions : []).some(a =>
  /\s--filter(?:\s|$)/.test(String(a.command || ''))
  || String(a.command || '').includes('./scripts/e2e.js')
  || /task update .* --status completed/.test(String(a.command || ''))
  || (/^progress-tracker \d+h 정체/.test(String(a.title || '')))
  || (/^node _apps\/leerness-stress/.test(String(a.command || '')))
);

async function reproduceTakeMigrationRace(root) {
  const queuePath = path.join(root, '.leerness', 'next-action-queue.json');
  const lockPath = queuePath + '.lock';
  const oldAction = {
    icon: '🔄',
    title: 'progress-tracker 24h 정체 — task T-0001 status 갱신',
    command: 'leerness task update T-0001 --status completed'
  };
  const concurrentAction = { ...oldAction, title: 'progress-tracker 25h 정체 — task T-0001 status 갱신' };
  writeQueue(root, [oldAction]);
  fs.writeFileSync(path.join(root, '.leerness', 'HARNESS_VERSION'), require('../package.json').version + '\n');
  fs.mkdirSync(lockPath);

  const child = cp.spawn(process.execPath, [cliPath, 'next-action', 'take', '0', '--path', root], {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, LEERNESS_OFFLINE: '1', LEERNESS_NO_PROMPT: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  let sawSelection;
  const selected = new Promise(resolve => { sawSelection = resolve; });
  child.stdout.on('data', chunk => { stdout += chunk; sawSelection(); });
  child.stderr.on('data', chunk => { stderr += chunk; });
  await Promise.race([selected, delay(1000)]);

   
   
  writeQueue(root, [concurrentAction]);
  fs.rmdirSync(lockPath);
  const result = await new Promise(resolve => {
    const timer = setTimeout(() => { try { child.kill(); } catch {} resolve({ code: null, stdout, stderr, timeout: true }); }, 15000);
    child.on('exit', code => { clearTimeout(timer); resolve({ code, stdout, stderr, timeout: false }); });
  });
  const persisted = JSON.parse(fs.readFileSync(queuePath, 'utf8')).queue;
  const trackerPath = path.join(root, '.leerness', 'progress-tracker.md');
  const tasks = fs.existsSync(trackerPath)
    ? require('../lib/progress-rows').parseProgressRows(fs.readFileSync(trackerPath, 'utf8')) : [];
  return { ...result, remaining: persisted.length, tasks };
}

async function main() {
  const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-next-action-probe-'));
  try {
    const listRoot = path.join(arena, 'list-project');
    const legacy = [
      { icon: '🎯', title: 'plan.md milestone M-0001 검증 — "install" 관련', command: 'leerness plan list --filter "install"' },
      { icon: '💭', title: 'decisions.md "install" 관련 결정 1건 영향 확인', command: 'leerness decision list --filter "install"' },
      { icon: '🧪', title: 'review-evidence.md 비어있음 — e2e 또는 verify-code 실행', command: 'node ./scripts/e2e.js' },
      { icon: '🧬', title: 'stress-v210 마지막 갱신 47h 전 — 새 stress test 작성 권장', command: 'node _apps/leerness-stress/bin/stress-v211.js' },
      { icon: '🧬', title: 'stress-v211 마지막 갱신 48h 전 — 새 stress test 작성 권장', command: 'node _apps/leerness-stress/bin/stress-v212.js' },
      { icon: '🔄', title: 'progress-tracker 24h 정체 — task T-0001 status 갱신', command: 'leerness task update T-0001 --status completed' },
      { icon: '🔄', title: 'progress-tracker 25h 정체 — task T-0001 status 갱신', command: 'leerness task update T-0001 --status completed' }
    ];
    writeQueue(listRoot, legacy);
    const store = path.join(listRoot, '.leerness');
    fs.writeFileSync(path.join(store, 'plan.md'), '### M-0001. install release\n');
    fs.writeFileSync(path.join(store, 'decisions.md'), '### 2026-08-27 — install policy\n- install\n');
    const generated = _suggestNextActions(listRoot, { request: 'install', id: 'T-0001' }, 'install');
    const expected = new Map([
      ['plan:M-0001', ['plan', 'list', '--path', '.']],
      ['decision:install', ['decision', 'list', '--query', 'install']],
      ['verification:evidence', ['verify-code', '.']]
    ]);
    for (const [key, args] of expected) {
      const action = generated.find(a => a.actionKey === key);
      if (!action || JSON.stringify(commandArgs(action.command)) !== JSON.stringify(['leerness', ...args])) {
        offenders.push('generated-command:' + key);
      }
    }
    const emptyRoot = path.join(arena, 'empty-project');
    fs.mkdirSync(path.join(emptyRoot, '.leerness'), { recursive: true });
    const sibling = path.join(arena, '_apps', 'leerness-stress', 'bin');
    fs.mkdirSync(sibling, { recursive: true });
    const unrelated = path.join(sibling, 'stress-v211.js');
    fs.writeFileSync(unrelated, '');
    const stale = new Date(Date.now() - 72 * 3600000);
    fs.utimesSync(unrelated, stale, stale);
    const emptySuggestions = _suggestNextActions(emptyRoot, { request: 'install' }, 'install');
    if (emptySuggestions.length !== 1 || emptySuggestions[0].actionKey !== 'verification:evidence') {
      offenders.push('empty-project-generated-unrelated-actions');
    }
    const built = _buildAutoResumePlan(listRoot).nextActions;
    if (built.length !== 3 || hasLegacySuggestion(built)
      || new Set(built.map(a => a.command)).size !== built.length) offenders.push('built-resume-plan');
    fs.writeFileSync(path.join(listRoot, 'package.json'), JSON.stringify({
      name: 'next-action-probe-project',
      private: true,
      scripts: { test: 'node -e "process.exit(0)"' }
    }, null, 2), 'utf8');

    const listed = run(['next-action', 'list', '--path', listRoot, '--json'], listRoot);
    let queue = [];
    try { queue = JSON.parse(listed.stdout).queue; } catch { offenders.push('list-json-contract'); }
    if (listed.status !== 0) offenders.push('list-exit');
    if (queue.some(a => /\s--filter(?:\s|$)/.test(String(a.command || '')))) offenders.push('lazy-filter-migration');
    if (queue.some(a => String(a.command || '').includes('./scripts/e2e.js'))) offenders.push('lazy-e2e-migration');
    if (queue.filter(a => a.icon === '🧬').length !== 1) offenders.push('cross-version-stress-dedup');
    if (queue.filter(a => a.icon === '🔄').length !== 1) offenders.push('hour-changing-progress-dedup');
    if (queue.some(a => a.icon === '🔄' && /\d+h/.test(String(a.title)))) offenders.push('dynamic-progress-title');
    if (queue.filter(a => ['🎯', '💭', '🧪', '🧬', '🔄'].includes(a.icon)).some(a => !a.actionKey)) offenders.push('stable-action-key');

     
     
     
    const planRoot = path.join(arena, 'resume-project');
    fs.mkdirSync(path.join(planRoot, '.leerness'), { recursive: true });
    fs.writeFileSync(path.join(planRoot, '.leerness', 'auto-resume-plan.json'), JSON.stringify({
      savedAt: new Date().toISOString(),
      expectedFireAt: new Date(Date.now() + 60000).toISOString(),
      nextRoundVersion: 'next after 1.36.169',
      nextActions: legacy
    }, null, 2), 'utf8');
    const resumed = run(['resume', '--path', planRoot, '--json'], planRoot);
    let resumedActions = [];
    try { resumedActions = JSON.parse(resumed.stdout).nextActions; } catch { offenders.push('resume-json-contract'); }
    if (resumed.status !== 0) offenders.push('resume-exit');
    if (hasLegacySuggestion(resumedActions)) offenders.push('legacy-auto-resume-plan');
    if ((resumedActions || []).filter(a => a.icon === '🧬').length !== 1
      || (resumedActions || []).filter(a => a.icon === '🔄').length !== 1) offenders.push('auto-resume-plan-dedup');

    const contextual = run(['context', '--path', listRoot, '--json'], listRoot);
    let contextActions = [];
    try { contextActions = JSON.parse(contextual.stdout).nextActions; } catch { offenders.push('context-json-contract'); }
    if (contextual.status !== 0) offenders.push('context-exit');
    if (hasLegacySuggestion(contextActions)) offenders.push('context-raw-queue');

    const preWake = run(['pre-wake-audit', '--path', listRoot, '--json'], listRoot);
    let pendingFinding = null;
    try {
      const report = JSON.parse(preWake.stdout);
      pendingFinding = (report.findings.info || []).find(f => f.kind === 'next-action-pending');
    } catch { offenders.push('pre-wake-json-contract'); }
    if (preWake.status !== 0) offenders.push('pre-wake-exit');
    if (!pendingFinding) offenders.push('pre-wake-missing-next-action');
    else if (pendingFinding.count !== queue.length) offenders.push('pre-wake-raw-next-action-count');

     
     
    for (const action of queue.filter(a => ['🎯', '💭', '🧪'].includes(a.icon))) {
      const args = commandArgs(action.command);
      if (args.shift() !== 'leerness') { offenders.push(`non-leerness-command:${action.icon}`); continue; }
      const result = run(args, listRoot);
      if (result.status !== 0) offenders.push(`generated-command-exit:${action.icon}`);
    }

    const raceRoot = path.join(arena, 'race-project');
    const race = await reproduceTakeMigrationRace(raceRoot);
    if (race.timeout || race.code !== 0) offenders.push('take-race-process');
    if (race.remaining !== 0) offenders.push('take-race-left-queued');
    if (race.tasks.length !== 1 || race.tasks[0].request !== 'progress-tracker 정체 — task T-0001 상태 검토') offenders.push('take-race-task-missing');
  } finally {
    try { fs.rmSync(arena, { recursive: true, force: true }); } catch {}
  }

  if (offenders.length) {
    console.error(`invalid-next-action-suggestion: ${[...new Set(offenders)].join(',')}`);
    process.exit(1);
  }
  console.log('next-action suggestion probe passed: executable commands, lazy migration, stable dedup, atomic take');
}

main().catch(err => {
  console.error(`next-action-suggestion-probe: ${err && err.stack ? err.stack : err}`);
  process.exit(1);
});
