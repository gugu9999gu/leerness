'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { _policyEnforce, _policyFile } = require('./execution-policy');
const { withStateLock } = require('./state-lock');
const { withExecutionLedgerLock, appendExecutionEvent, isValidModelIdentifier } = require('./role-fallback');
const pin = require('./model-pin');
const approval = require('./bench-write-approval');
const { resolvePortableLaunch } = require('./portable-process');

function deny(code, message) { throw Object.assign(new Error(message), { code }); }

function writeScope(root, taskId, task, explicitModel, readPin) {
  if (!taskId) deny('bench_write_task_required', 'Codex write requires a task ID with an execution model pin.');
  const policy = _policyEnforce(root, ['agents', 'bench', '--write'], 'shell-write');
  if (!policy.allowed || policy.advisory) deny('bench_write_policy_denied', 'Codex write requires the shell-write tier for this workspace.');
  const current = readPin(taskId);
  if (!current.ok) deny(current.code, current.error);
  const selected = current.state.pin;
  if (!selected) deny('bench_write_pin_required', 'Pin the Codex execution model for this task before requesting a write.');
  if (selected.provider !== 'codex' || !isValidModelIdentifier(selected.model) || selected.model.startsWith('-')
      || (explicitModel != null && explicitModel !== selected.model) || selected.requestDigest !== pin.requestDigest(task)) {
    deny('bench_write_pin_mismatch', 'The execution pin must match this provider, model and exact task.');
  }
  pin.checkExecutor(current.state, selected, { dispatching: true, requestDigest: selected.requestDigest });
  return { taskId, task, model: selected.model, pinId: selected.pinId };
}

function inside(root, target) {
  const rel = path.relative(root, target);
  return !rel || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// Resolve an explicit host PATH entry without executing a version check or a locator.
// Resolve recognized Windows npm shims once, then use that exact executable and prefix.
function hostPath(root, env) {
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path');
  const directories = [];
  for (const entry of String(env[pathKey] || '').split(path.delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, '');
    if (!path.isAbsolute(dir) || inside(root, dir)) continue;
    try {
      const real = fs.realpathSync(dir);
      if (!inside(root, real)) directories.push(real);
    } catch { /* Ignore unavailable PATH entries. */ }
  }
  if (pathKey) env[pathKey] = directories.join(path.delimiter);
  // npm shims and POSIX shebangs must also resolve their interpreter outside the workspace.
  for (const key of Object.keys(env)) if (['NODE_OPTIONS', 'NODE_PATH', 'BASH_ENV', 'ENV'].includes(key.toUpperCase())) delete env[key];
  return directories;
}

function hostCodex(root, env) {
  const extensions = process.platform === 'win32' ? ['.exe', '.com', '.cmd', '.bat'] : [''];
  for (const dir of hostPath(root, env)) {
    for (const ext of extensions) {
      let file;
      try {
        file = fs.realpathSync(path.join(dir, 'codex' + ext));
        if (inside(root, file) || !fs.statSync(file).isFile()) continue;
        fs.accessSync(file, fs.constants.X_OK);
      } catch { continue; }
      const launch = resolvePortableLaunch(file, { env, cwd: root });
      if (!['native', 'direct', 'npm-node-shim', 'npm-native-shim'].includes(launch.kind)) continue;
      const executable = fs.realpathSync(launch.file);
      if (inside(root, executable) || launch.argsPrefix.some(arg => !path.isAbsolute(arg) || inside(root, fs.realpathSync(arg)))) continue;
      return { file: executable, argsPrefix: launch.argsPrefix.map(arg => fs.realpathSync(arg)) };
    }
  }
  deny('bench_write_codex_unavailable', 'A host-installed Codex executable outside the workspace is required.');
}

function endAttempt(root, started, entry, executed) {
  const uncertain = entry.terminationConfirmed === false;
  const event = uncertain ? 'execution.partial' : entry.ok ? 'execution.completed' : 'execution.failed';
  const summary = uncertain ? 'Codex termination could not be confirmed; the attempt remains open'
    : entry.ok ? 'Pinned Codex process completed' : 'Pinned Codex process did not complete';
  return appendExecutionEvent(root, {
    event, taskId: started.scope.taskId,
    attemptId: started.attemptId, actualExecutor: started.executor, modelVerification: 'unverified',
    reportedModel: null, executed, evidenceRefs: [`benchmark-batch:${started.batch.event.eventId}`],
    result: { summary },
  });
}

async function start({ root, taskId, task, explicitModel, readPin, env, allowStdin, recordBatch, spawn }) {
  root = fs.realpathSync(root);
  const scope = writeScope(root, taskId, task, explicitModel, readPin);
  const grant = await approval.requestApproval(root, scope, { allowStdin });
  let launched;
  function startUnderLock() {
    const current = writeScope(root, taskId, task, explicitModel, readPin);
    if (current.pinId !== scope.pinId) deny('bench_write_pin_mismatch', 'The execution pin changed during approval.');
    const launch = hostCodex(root, env);
    const args = [...launch.argsPrefix, '--ask-for-approval', 'never', 'exec', '--model', current.model,
      '--sandbox', 'workspace-write', '--cd', root, '--ignore-user-config', '--ignore-rules', '--ephemeral',
      '-c', 'sandbox_workspace_write.writable_roots=[]', '-c', 'sandbox_workspace_write.network_access=false',
      '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true', '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
      '--skip-git-repo-check', '--', '-'];
    const batch = recordBatch();
    if (!batch.ok) deny(batch.code || 'ledger_write_failed', batch.error);
    const executor = { provider: 'codex', model: current.model, identitySource: 'cli-model-argument' };
    const { attemptId } = pin.reserveAttempt(root, { taskId, executor, request: task, attemptId: batch.event.attemptId + ':codex' });
    const started = { scope: current, batch, executor, attemptId };
    try {
      started.approvalDigest = approval.consumeApproval(root, current, grant);
      started.child = spawn(launch.file, args, { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] });
      launched = started;
    } catch (error) {
      endAttempt(root, started, { ok: false }, false);
      appendExecutionEvent(root, { event: 'benchmark.failed', taskId, parentAttemptId: batch.event.eventId,
        attemptId, actualExecutor: executor, mode: 'write', executed: false, result: { summary: 'Codex write stopped before launch' } });
      throw error;
    }
    return started;
  }
  try {
    return withStateLock(_policyFile(root), () => withExecutionLedgerLock(root, startUnderLock));
  } catch (error) {
    if (!launched) throw error;
    // A writer lock can fail on release after spawn. The collector still owns this
    // child and must stop it without sending the approved task.
    launched.lockReleaseFailed = true;
    return launched;
  }
}

module.exports = { start, endAttempt };
