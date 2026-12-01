 
 
 
 
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { log, ok, warn, fail, failJson, today, now, absRoot, exists, read, readBuf, mkdirp, writeUtf8, append, rel } = require('./io');
const { EXTERNAL_AGENTS, AGENT_SLASH_COMMANDS } = require('./agent-registry');
const { spawnPortable } = require('./portable-process');
const { collectBenchProcess } = require('./agent-bench-output');
const { classify, applyDeclaredRiskFloor } = require('./routing');
const roleStore = require('./role-store');
const { _terminatorIndex } = require('./pure-utils');
const {
  resolveRoleFallback, selectFallbackOption, sessionIdentityFromEnv,
  normalizeExecutorIdentity, canonicalProviderIdentity, canonicalLegacyProviderIdentity, assessReviewerIndependence, isValidModelIdentifier,
  FALLBACK_POLICIES,
  normalizeExecutionEvent, appendExecutionEvent, readExecutionEvents, executionLedgerPath,
  appendAvailabilityObservation, appendAvailabilityClear,
  readAvailabilityObservations, availabilityExtrasForCandidate, normalizeAvailability,
} = require('./role-fallback');

function _benchLaunchSpec(agent, task, writeMode) {
  if (!agent || !agent.id) return { unsupported: 'provider definition missing' };
  const prompt = String(task || '');
  switch (agent.id) {
    case 'claude':
      return { file: agent.bin, args: writeMode ? ['--print', '--dangerously-skip-permissions', prompt] : ['--print', prompt], stdin: 'ignore' };
    case 'codex':
      if (writeMode) return { unsupported: 'Codex write requires a task-bound approval and an execution pin.' };
      return { file: agent.bin, args: ['exec', '--skip-git-repo-check', '--', prompt], stdin: 'ignore' };
    case 'agy':
      return { file: agent.bin, args: [...require('./agy-input').flags, ...(writeMode ? ['--yolo'] : [])],
        stdin: 'pipe', input: require('./agy-input').input(prompt) };
    case 'grok':
      return { file: agent.bin, args: writeMode ? ['--yolo', prompt] : [prompt], stdin: 'ignore' };
    case 'opencode':
      return { file: agent.bin, args: ['run', prompt], stdin: 'ignore' };
    case 'qwen':
      return { file: agent.bin, args: ['-p', prompt], stdin: 'ignore' };
    case 'aider':
      return { file: agent.bin, args: ['--message', prompt, writeMode ? '--yes' : '--no-auto-commits'], stdin: 'ignore' };
    case 'goose':
      return { file: agent.bin, args: ['run', '-t', prompt], stdin: 'ignore' };
    case 'copilot':
      return { file: agent.bin, args: ['copilot', 'suggest', prompt], stdin: 'ignore' };
    case 'ollama':
      return { unsupported: 'ollama bench requires an explicit model; use leerness agent --provider ollama' };
    default:
      return { unsupported: `provider ${agent.id} has no non-interactive bench invocation` };
  }
}

const _AGENT_VALUE_FLAGS = new Set([
  '--to', '--provider', '--model', '-m', '--role', '--only', '--task', '--tier', '--preset',
  '--approved-by', '--id', '--result', '--summary', '--status', '--agent', '--target', '--evidence',
  '--limit', '--timeout', '--path', '--language', '--feedback-round',
  '--session-id', '--session-provider', '--session-model', '--session-model-family',
  '--model-family', '--agent-model', '--agent-model-family', '--agent-session',
  '--auth-state', '--entitlement', '--quota-state', '--policy-state', '--reachability',
  '--retry-after', '--expires-at', '--ttl-min', '--reason',
  '--source', '--user-words', '--human-reply', '--decision-id', '--approval', '--dispatch-id', '--request',
]);
const _RECORD_EVENTS = new Map([
  ['start', 'execution.started'], ['started', 'execution.started'],
  ['partial', 'execution.partial'],
  ['complete', 'execution.completed'], ['completed', 'execution.completed'],
  ['fail', 'execution.failed'], ['failed', 'execution.failed'],
  ['review', 'review.completed'], ['reviewed', 'review.completed'],
  ['validate', 'validation.completed'], ['validated', 'validation.completed'],
]);
const _DISPATCH_MODEL_UNSUPPORTED = new Set(['qwen', 'goose', 'copilot']);

 
 
 
 
 
 
 
 
function _parseAgentPositional(argv, start = 0) {
  const list = Array.isArray(argv) ? argv : [];
  const literalFrom = _terminatorIndex(list);
  const out = [];
  for (let i = Math.max(0, start | 0); i < list.length; i++) {
    const token = String(list[i] == null ? '' : list[i]);
    if (i >= literalFrom) { out.push(token); continue; }
    if (token === '--') {
      for (let j = i + 1; j < list.length; j++) out.push(String(list[j] == null ? '' : list[j]));
      break;
    }
    if (_AGENT_VALUE_FLAGS.has(token)) { if (i + 1 < list.length) i++; continue; }
    if (/^--[^=]+=/.test(token) || token.startsWith('-')) continue;
    out.push(token);
  }
  return out.join(' ').trim();
}

function _findAgentAction(argv, allowedActions) {
  const allowed = allowedActions instanceof Set ? allowedActions : new Set(allowedActions || []);
  const list = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < list.length; i++) {
    const token = String(list[i] == null ? '' : list[i]);
    if (token === '--') break;
    if (_AGENT_VALUE_FLAGS.has(token)) { if (i + 1 < list.length) i++; continue; }
    if (/^--[^=]+=/.test(token) || token.startsWith('-')) continue;
    const action = token.trim().toLowerCase();
    if (allowed.has(action)) return { action, index: i };
  }
  return { action: null, index: -1 };
}

function _singletonFlagIssue(argv, flag) {
  const values = [];
  const list = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < list.length; i++) {
    const token = String(list[i] == null ? '' : list[i]);
    if (token === '--') break;
    if (token === flag) {
      const next = list[i + 1];
      if (next == null || String(next).startsWith('--')) values.push(null);
      else { values.push(String(next)); i += 1; }
    } else if (token.startsWith(flag + '=')) {
      values.push(token.slice(flag.length + 1));
    }
  }
  if (values.length > 1) return { code: 'duplicate_flag', error: `${flag} may be specified only once` };
  if (values.length === 1 && values[0] == null) return { code: 'missing_flag_value', error: `${flag} requires a value` };
  if (values.length === 1 && !values[0].trim()) return { code: 'empty_flag_value', error: `${flag} requires a non-empty value` };
  return null;
}

function _singletonFlagGroupIssue(argv, flags, label) {
  const list = Array.isArray(argv) ? argv : [];
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    const token = String(list[i] == null ? '' : list[i]);
    if (token === '--') break;
    const matched = flags.find(flag => token === flag || token.startsWith(flag + '='));
    if (!matched) continue;
    count += 1;
    if (token === matched && i + 1 < list.length && !String(list[i + 1]).startsWith('--')) i += 1;
  }
  return count > 1 ? { code: 'duplicate_flag', error: `${label || flags.join('/')} may be specified only once` } : null;
}

function _identityAssertionMatches(assertedValue, actualValue) {
  const asserted = normalizeExecutorIdentity(assertedValue, { allowLegacyProviderIds: true });
  const actual = normalizeExecutorIdentity(actualValue, { allowLegacyProviderIds: true });
  const comparable = [
    ['provider', value => String(value).toLowerCase()],
    ['model', value => String(value)],
    ['modelFamily', value => String(value).toLowerCase()],
    ['sessionId', value => String(value)],
  ];
  for (const [key, normalize] of comparable) {
    if (asserted[key] && (!actual[key] || normalize(asserted[key]) !== normalize(actual[key]))) return false;
  }
  return true;
}

function _generatedTaskId(prefix = 'task') {
  return `${prefix}-${crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex')}`;
}

function agentsCmd(root, sub, args = [], deps = {}) {
  const { VERSION, has, arg, _agentSlashHint, _allProviders, _checkAgent, _cliChat, _dispatchCommand, _harnessBrief, _loadEnvFile, _normalizeRole, _policyEnforce, _readUserProviders, _recommendAgent, _recordRun, _resolveRole, _withLock, lessonsPath, taskLogPath } = deps;
  const _spawnPortable = deps._spawnPortable || spawnPortable;
  root = absRoot(root || process.cwd());
  const en = deps.uiLang === 'en';
  const t = (ko, enText) => (en ? enText : ko);
   
   
   
  const singletonFlags = new Set(_AGENT_VALUE_FLAGS);
  const rawArgv = Array.isArray(deps.rawArgv) ? deps.rawArgv : process.argv.slice(2);
  for (const flag of singletonFlags) {
    const issue = _singletonFlagIssue(rawArgv, flag);
    if (issue) { failJson(has('--json'), issue.code, issue.error); return; }
  }
  for (const [flags, label] of [
    [['--to', '--provider'], '--to/--provider'],
    [['--model', '-m'], '--model/-m'],
  ]) {
    const issue = _singletonFlagGroupIssue(rawArgv, flags, label);
    if (issue) { failJson(has('--json'), issue.code, issue.error); return; }
  }
  const recordAction = sub === 'record' ? _findAgentAction(args, _RECORD_EVENTS.keys()) : null;
  const eventName = recordAction && _RECORD_EVENTS.get(recordAction.action);
  const terminal = ['execution.completed', 'execution.failed', 'review.completed', 'validation.completed'].includes(eventName);
  // Terminal records validate all provenance identifiers together before touching the ledger.
  if (!terminal) {
    for (const flag of sub === 'record' ? ['--id', '--task'] : ['--id']) {
      const issue = require('./model-pin').idIssue(arg(flag, null), flag);
      if (issue) { failJson(has('--json'), issue.code, issue.error); return; }
    }
  }
   
   
   
  const _positionalText = (start = 0) => _parseAgentPositional(args, start);
  const _taskArg = () => _positionalText(0) || arg('--task', null);
  const _taskArgFrom = (start = 0) => _positionalText(start) || arg('--task', null);
   
  const benchHostEnv = sub === 'bench' && has('--write') ? { ...process.env } : null;
  if (benchHostEnv) {
    try { root = fs.realpathSync.native(root); }
    catch { failJson(has('--json'), 'bench_workspace_unavailable', 'The benchmark workspace is unavailable.'); return; }
  }
  _loadEnvFile(root);
  _loadEnvFile(path.join(root, '..'));


  const _ledgerEvent = (event) => {
    try { return appendExecutionEvent(root, event, { withLock: _withLock }); }
    catch (error) { return { ok: false, error: error && error.message ? error.message : String(error), code: error && error.code ? error.code : 'ledger_write_failed' }; }
  };
  const _modelPin = require('./model-pin');
  const _pinStateFor = (taskId, scope = 'execution') => {
    if (!taskId) return { ok: true, state: _modelPin.pinState([], null, scope), events: [] };
    const history = readExecutionEvents(root, 2000, { preserveAll: true, maxBytes: 64 * 1024 * 1024 });
    if (history.ok === false || history.truncated) return { ok: false, code: history.code || 'model_pin_history_unavailable', error: history.error || 'execution ledger history is incomplete' };
    return { ok: true, state: _modelPin.pinState(history.events, taskId, scope), events: history.events };
  };
  const _pinDecision = (payload) => {
    process.exitCode = 1;
    if (has('--json')) { log(JSON.stringify(payload, null, 2)); return payload; }
    fail(t(`고정 모델 결정 필요 (${payload.code}): ${payload.reason}`, `Pinned model needs a decision (${payload.code}): ${payload.reason}`));
    if (payload.requested) log(t(`  요청 모델: ${_modelPin.describe(payload.requested)} · 작업 ${payload.taskId}`, `  requested: ${_modelPin.describe(payload.requested)} · task ${payload.taskId}`));
    if (payload.lastFailure) log(t(`  기록된 실패 ${payload.retried}회 · 최근: ${payload.lastFailure.summary || '(요약 없음)'}`, `  recorded failures: ${payload.retried} · last: ${payload.lastFailure.summary || '(no summary)'}`));
    log(t('  다른 모델로 대체하지 않았고 아무 모델도 호출하지 않았습니다.', '  Nothing was substituted and no model was called.'));
    log(t(`  선택: 고정 모델 재시도 · 이 작업만 다른 모델 승인(사람의 답변 필요: leerness agents approve-model-change --id ${payload.taskId} --provider <p> --model <m>) · 보류 또는 취소`,
      `  choices: retry the pinned model · approve one other model for this task (needs the user's answer: leerness agents approve-model-change --id ${payload.taskId} --provider <p> --model <m>) · hold or cancel`));
    return payload;
  };
  const _pinGuard = (state, executor, options) => {
    try { return { ok: true, ..._modelPin.checkExecutor(state, executor, options) }; }
    catch (error) { if (error && error.payload) return { ok: false, payload: error.payload }; throw error; }
  };
  const _pinRecord = (state, executor, approvalEventId, task) => state.pin ? {
    approvalEventId: approvalEventId || null,
    requestDigest: _modelPin.requestDigest(task),
    modelPin: { pinId: state.pin.pinId, requested: _modelPin.canonical(state.pin), passed: _modelPin.canonical(executor), reported: null, reportedVerification: 'unverified' },
  } : {};
  const _commitRoleResolutionEvent = (result, event) => {
    if (!result || !result.snapshot) return _ledgerEvent(event);
    if (typeof _withLock !== 'function') {
      return { ok: false, code: 'resolution_commit_unavailable', error: 'role resolution commit requires the canonical lock' };
    }
    try {
      return _withLock(roleStore.rolesFile(root), () => {
        const currentRoleState = roleStore.readRoleStore(root);
        if (!currentRoleState.ok) throw new roleStore.RoleStoreError(currentRoleState);
        if (currentRoleState.revision !== result.snapshot.roleStoreRevision) {
          return { ok: false, code: 'resolution_stale', error: 'role configuration changed after resolution; resolve again' };
        }
        return _withLock(executionLedgerPath(root), () => {
          const currentAvailability = readAvailabilityObservations(root, 2000);
          if (currentAvailability.ok === false || currentAvailability.partial) {
            return {
              ok: false,
              code: currentAvailability.code || 'availability_history_partial',
              error: currentAvailability.error || 'availability observation history is incomplete',
            };
          }
          if (currentAvailability.revision !== result.snapshot.availabilityLedgerRevision) {
            return { ok: false, code: 'resolution_stale', error: 'availability policy changed after resolution; resolve again' };
          }
          return appendExecutionEvent(root, {
            ...event,
            resolutionId: result.resolutionId,
            roleStoreRevision: result.snapshot.roleStoreRevision,
            availabilityLedgerRevision: result.snapshot.availabilityLedgerRevision,
            riskDowngrade: result.cls && result.cls.riskDowngrade || null,
          });
        });
      });
    } catch (error) {
      if (error instanceof roleStore.RoleStoreError) {
        const publicFailure = roleStore.publicError(error.roleStoreState);
        return { ok: false, code: publicFailure.code, error: publicFailure.error, roleStore: publicFailure };
      }
      return { ok: false, code: (error && error.code) || 'resolution_commit_failed', error: (error && error.message) || String(error) };
    }
  };
  const _commitTerminalEvent = (event) => {
    if (typeof _withLock !== 'function') {
      return { ok: false, code: 'provenance_commit_unavailable', error: 'terminal provenance requires the canonical ledger lock' };
    }
    try {
      return _withLock(executionLedgerPath(root), () => {
        let canonicalEvent;
        try { canonicalEvent = normalizeExecutionEvent(event); }
        catch (error) {
          return { ok: false, code: (error && error.code) || 'provenance_event_invalid', error: (error && error.message) || String(error) };
        }
        const history = readExecutionEvents(root, 2000, { preserveAll: true, maxBytes: 64 * 1024 * 1024 });
        if (history.ok === false || history.truncated) {
          return { ok: false, code: history.code || 'ledger_history_partial', error: history.error || 'execution ledger history is incomplete' };
        }
        const normalizedHistory = history.events.map(item => normalizeExecutionEvent(item));
        const duplicateIndex = normalizedHistory.findIndex(item => item
          && item.attemptId === canonicalEvent.attemptId
          && ['execution.completed', 'execution.failed', 'review.completed', 'validation.completed'].includes(item.event));

        // Recovery can be issued from the CLI or MCP without repeating the reserved role.
        if (['execution.completed', 'execution.failed'].includes(canonicalEvent.event)) {
          const start = normalizedHistory.find(item => item?.event === 'execution.started'
            && item.taskId === canonicalEvent.taskId && item.attemptId === canonicalEvent.attemptId
            && item.actualExecutor?.identitySource === 'leerness-call');
          if (start) {
            const parent = canonicalEvent.parentAttemptId;
            if (parent && parent !== start.eventId && parent !== start.attemptId) {
              return { ok: false, code: 'execution_target_mismatch', error: 'terminal must reference its reserved attempt' };
            }
            if (canonicalEvent.requestedRole && canonicalEvent.requestedRole !== start.requestedRole) {
              return { ok: false, code: 'execution_target_role_mismatch', error: 'terminal role differs from the reserved attempt' };
            }
            if (start.requestedRole || parent) canonicalEvent = { ...canonicalEvent, parentAttemptId: start.eventId };
          }
        }
        const duplicateError = () => ({ ok: false, code: 'attempt_already_terminal', error: 'attempt already has a terminal event: ' + canonicalEvent.attemptId });
        if (duplicateIndex >= 0 && !history.events.some(item => item.event === 'model.pinned' && item.taskId === canonicalEvent.taskId)) {
          return duplicateError();
        }

        const resolveParent = (targetId, allowedEvents, prefix, noun, matchEventId = false) => {
          const candidates = normalizedHistory.filter(item => item && allowedEvents.includes(item.event)
            && (item.attemptId === targetId || (matchEventId && item.eventId === targetId)));
          const sameTask = candidates.filter(item => item.taskId === canonicalEvent.taskId);
          if (!sameTask.length) {
            return {
              error: candidates.length
                ? { ok: false, code: `${prefix}_target_task_mismatch`, error: `${noun} target ${targetId} belongs to a different task` }
                : { ok: false, code: `${prefix}_target_not_found`, error: `${noun} target not found: ${targetId}` },
            };
          }
          if (sameTask.length !== 1) {
            return { error: { ok: false, code: `${prefix}_target_ambiguous`, error: `${noun} target is ambiguous: ${targetId}` } };
          }
          return { target: sameTask[0] };
        };

        if (canonicalEvent.event === 'review.completed') {
          const targetId = canonicalEvent.reviewOfAttemptId;
          const resolved = resolveParent(targetId, ['execution.completed', 'execution.failed'], 'review', 'review implementation');
          if (resolved.error) return resolved.error;
          const target = resolved.target;
          if (!target.actualExecutor || !target.actualExecutor.provider) {
            return { ok: false, code: 'review_target_executor_missing', error: `review target has no executor identity: ${targetId}` };
          }
          const assertedImplementer = canonicalEvent.review && canonicalEvent.review.reviewOf;
          if (assertedImplementer && !_identityAssertionMatches(assertedImplementer, target.actualExecutor)) {
            return { ok: false, code: 'review_target_identity_mismatch', error: `declared implementer does not match review target: ${targetId}` };
          }
          const independence = assessReviewerIndependence(canonicalEvent.actualExecutor, target.actualExecutor);
          canonicalEvent = {
            ...canonicalEvent,
            parentAttemptId: target.attemptId,
            reviewOfAttemptId: target.attemptId,
            reviewerIndependent: independence.reviewerIndependent,
            review: {
              ...(canonicalEvent.review && canonicalEvent.review.feedbackRoundId ? { feedbackRoundId: canonicalEvent.review.feedbackRoundId } : {}),
              reviewOfAttemptId: target.attemptId,
              reviewOf: independence.implementer,
              reviewerIndependent: independence.reviewerIndependent,
              reviewerIndependence: independence.status,
              independenceBasis: independence.basis,
            },
          };
        } else if (canonicalEvent.event === 'validation.completed') {
          const targetId = canonicalEvent.parentAttemptId;
          const resolved = resolveParent(
            targetId,
            ['execution.completed', 'execution.failed', 'review.completed'],
            'validation',
            'validation',
          );
          if (resolved.error) return resolved.error;
          canonicalEvent = { ...canonicalEvent, parentAttemptId: resolved.target.attemptId };
        } else if (['execution.completed', 'execution.failed'].includes(canonicalEvent.event)
          && canonicalEvent.parentAttemptId) {
          const targetId = canonicalEvent.parentAttemptId;
          const resolved = resolveParent(
            targetId,
            ['routing.proposed', 'fallback.selected', 'dispatch.prepared', 'execution.started'],
            'execution',
            'role execution',
            true,
          );
          if (resolved.error) return resolved.error;
          const target = resolved.target;
          const targetRole = target.requestedRole || null;
          if (canonicalEvent.requestedRole && targetRole && canonicalEvent.requestedRole !== targetRole) {
            return { ok: false, code: 'execution_target_role_mismatch', error: `terminal role does not match parent role: ${targetId}` };
          }
          if (canonicalEvent.requestedRole && !targetRole) {
            return { ok: false, code: 'execution_target_role_mismatch', error: `role terminal event targets a non-role parent: ${targetId}` };
          }
          const expectedExecutor = target.actualExecutor && target.actualExecutor.provider
            ? target.actualExecutor : target.requestedExecutor;
          if (!expectedExecutor || !expectedExecutor.provider) {
            return { ok: false, code: 'execution_target_executor_missing', error: `execution parent has no executor identity: ${targetId}` };
          }
          if (!_identityAssertionMatches(expectedExecutor, canonicalEvent.actualExecutor)) {
            return { ok: false, code: 'execution_target_identity_mismatch', error: `terminal executor does not match execution parent: ${targetId}` };
          }
          canonicalEvent = {
            ...canonicalEvent,
            parentAttemptId: target.attemptId || target.eventId,
            requestedRole: targetRole || canonicalEvent.requestedRole || null,
            role: targetRole || canonicalEvent.requestedRole || null,
            requestedExecutor: target.requestedExecutor || canonicalEvent.requestedExecutor || null,
          };
        } else if (['execution.completed', 'execution.failed'].includes(canonicalEvent.event)
          && canonicalEvent.requestedRole) {
          return { ok: false, code: 'execution_target_required', error: 'role terminal event requires a parent routing or dispatch target' };
        }
        if (duplicateIndex >= 0) {
          if (!_modelPin.pinState(history.events, canonicalEvent.taskId, _modelPin.scopeOfRecord(canonicalEvent)).pin) return duplicateError();
          const previous = normalizedHistory[duplicateIndex];
          if (previous.event === canonicalEvent.event && previous.taskId === canonicalEvent.taskId
            && _modelPin.contentDigest(previous) === _modelPin.contentDigest(canonicalEvent)) {
            return { ok: true, file: executionLedgerPath(root), event: history.events[duplicateIndex], idempotent: true };
          }
          return { ok: false, code: 'model_pin_event_conflict', error: `attempt ${canonicalEvent.attemptId} already ended with different content` };
        }
        return appendExecutionEvent(root, canonicalEvent);
      });
    } catch (error) {
      return { ok: false, code: (error && error.code) || 'provenance_commit_failed', error: (error && error.message) || String(error) };
    }
  };
  const _sessionIdentity = () => {
    const base = sessionIdentityFromEnv(process.env);
    const explicit = [
      '--session-id', '--session-provider', '--session-model', '--session-model-family',
    ].some(flag => has(flag));
    return normalizeExecutorIdentity({
      sessionId: arg('--session-id', base.sessionId),
      provider: arg('--session-provider', base.provider),
      model: arg('--session-model', base.model),
      modelFamily: arg('--session-model-family', base.modelFamily),
      identitySource: explicit ? 'user-declared' : base.identitySource,
    }, { allowLegacyProviderIds: true });
  };
  const _failRoleResolution = (result) => {
    if (result && result.roleStoreFailure) {
      const payload = { ok: false, ...result.roleStoreFailure };
      if (has('--json')) log(JSON.stringify(payload, null, 2));
      else fail(payload.error || '역할 설정 파일이 유효하지 않습니다');
      process.exitCode = 1;
      return;
    }
    failJson(has('--json'), result && result.code || 'role_resolution_failed', result && result.error || 'role resolution failed');
  };
  const _roleResolution = (roleArg, task) => {
    const role = _normalizeRole(roleArg);
    let resolved;
    try { resolved = _resolveRole(root, role); }
    catch (error) {
      if (error instanceof roleStore.RoleStoreError) {
        const roleStoreFailure = roleStore.publicError(error.roleStoreState);
        return { ok: false, code: roleStoreFailure.code, error: roleStoreFailure.error, roleStoreFailure, role };
      }
      return { ok: false, code: (error && error.code) || 'role_store_error', error: (error && error.message) || 'agent-roles.json을 읽을 수 없습니다', role };
    }
    if (!resolved) return { ok: false, code: 'role_unconfigured', error: t(`역할 미설정: ${role} — leerness roles set ${role} --provider <id> 또는 roles suggest --apply 로 설정하세요. 실행 기록만 남기려면 --role 없이 agents record completed ... --provider <id> --model <model> 을 쓰세요.`, `role not configured: ${role}; set it with leerness roles set ${role} --provider <id> or roles suggest --apply. To record an attempt without a role, run agents record completed ... --provider <id> --model <model> without --role.`), role };
    let roleStoreRevision = resolved.storeRevision || null;
    if (!roleStoreRevision) {
      const roleState = roleStore.readRoleStore(root);
      if (!roleState.ok) {
        const roleStoreFailure = roleStore.publicError(roleState);
        return { ok: false, code: roleStoreFailure.code, error: roleStoreFailure.error, roleStoreFailure, role };
      }
      roleStoreRevision = roleState.revision;
    }
    const requestedPreset = arg('--preset', null);
    if (requestedPreset != null && !FALLBACK_POLICIES.includes(String(requestedPreset).trim().toLowerCase())) {
      return { ok: false, code: 'invalid_fallback_policy', error: `--preset must be one of ${FALLBACK_POLICIES.join('|')}`, role };
    }
    const classified = classify(task, { tier: arg('--tier', '') || '' });
    const cls = applyDeclaredRiskFloor(classified, {
      approvedBy: arg('--approved-by', null),
      reason: arg('--reason', null),
    });
    if (!cls.ok) return { ok: false, code: cls.code, error: cls.error, role };
    const providers = _allProviders(root);
    const availabilityState = readAvailabilityObservations(root, 2000);
    if (availabilityState.ok === false || availabilityState.partial) {
      return {
        ok: false,
        code: availabilityState.code || 'availability_history_partial',
        error: availabilityState.error || 'availability observation history is incomplete',
        role,
      };
    }
    const resolution = resolveRoleFallback({
      role,
      roleDefinition: resolved,
      allowLegacyProviderIds: true,
      providers,
      tier: cls.tier,
      policy: requestedPreset == null ? (resolved.fallbackPolicy || 'balanced') : String(requestedPreset).trim().toLowerCase(),
      sessionIdentity: _sessionIdentity(),
      implementerIdentity: normalizeExecutorIdentity({
        provider: arg('--agent', null),
        model: arg('--agent-model', null),
        modelFamily: arg('--agent-model-family', null),
        sessionId: arg('--agent-session', null),
        identitySource: 'user-declared',
      }, { allowLegacyProviderIds: true }),
      checkProvider: (definition) => _checkAgent(definition, {
        auth: !!(definition && definition.envFlag && process.env[definition.envFlag] === '1'),
      }),
      availabilityExtras: candidate => availabilityExtrasForCandidate(availabilityState, candidate),
    });
    resolution.availabilityObservationState = {
      activeCount: availabilityState.activeCount,
      partial: availabilityState.partial,
      truncated: availabilityState.truncated,
    };
    const resolutionId = `res-${crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex')}`;
    resolution.resolutionId = resolutionId;
    resolution.roleStoreRevision = roleStoreRevision;
    resolution.availabilityLedgerRevision = availabilityState.revision || null;
    resolution.riskDowngrade = cls.riskDowngrade || null;
    return {
      ok: true,
      role,
      resolved,
      cls,
      resolution,
      resolutionId,
      snapshot: {
        roleStoreRevision,
        availabilityLedgerRevision: availabilityState.revision || null,
      },
    };
  };
  const _renderResolution = (result, task, taskId = null) => {
    const r = result.resolution;
    log(t(`# 역할 실행자 해석: ${r.role} · 위험도 ${r.tier} · 정책 ${r.policy}`, `# Role executor resolution: ${r.role} · risk ${r.tier} · policy ${r.policy}`));
    if (r.primary) {
      log(t(
        `기본: ${r.primary.provider}${r.primary.model ? ' / ' + r.primary.model : ''} [${r.primary.availability.status}]`,
        `Primary: ${r.primary.provider}${r.primary.model ? ' / ' + r.primary.model : ''} [${r.primary.availability.status}]`,
      ));
    } else log(t('기본 실행자: 미설정', 'Primary executor: unconfigured'));
    log(t(`추천: ${r.decision.recommendedOptionId} (${r.decision.recommendationReason})`, `Recommended: ${r.decision.recommendedOptionId} (${r.decision.recommendationReason})`));
    log('');
    log(t('## 선택지', '## Choices'));
    for (const option of r.options) {
      const mark = option.selectable ? '✓' : '×';
      const executor = option.executor && option.executor.provider
        ? `${option.executor.provider}${option.executor.model ? ' / ' + option.executor.model : ''}`
        : option.executor && option.executor.identitySource
          ? `${option.executor.provider || 'unknown'} / ${option.executor.model || 'unknown'} (${option.executor.identitySource})`
          : '-';
      const blockers = option.availability && option.availability.blockingReasons && option.availability.blockingReasons.length
        ? ` · blocked=${option.availability.blockingReasons.join(',')}` : '';
      log(`  ${mark} ${option.id} → ${executor}${blockers}`);
    }
    log('');
    log(t('선택 명령:', 'Selection commands:'));
    const idPart = taskId ? ` --id ${taskId}` : '';
    log(`  leerness agents fallback provider ${JSON.stringify(task)} --role ${r.role}${idPart} --to <provider> [--model <model>]`);
    log(`  leerness agents fallback session ${JSON.stringify(task)} --role ${r.role}${idPart}`);
    log(`  leerness agents fallback direct ${JSON.stringify(task)} --role ${r.role}${idPart}`);
    log(`  leerness agents fallback hold ${JSON.stringify(task)} --role ${r.role}${idPart}`);
    if (r.tier === 'high-risk') log(t('  고위험 대체는 --approved-by "<승인자>"가 필요합니다.', '  High-risk substitution requires --approved-by "<approver>".'));
  };

  if (!sub || sub === 'list') {
     
    const providers = _allProviders(root);
    const userIds = new Set(_readUserProviders(root).map(u => canonicalLegacyProviderIdentity(u && u.id)).filter(Boolean));
    const checks = providers.map(a => ({ ...(_checkAgent(a)), source: userIds.has(a.id) ? 'user' : 'builtin' }));
    if (has('--json')) { log(JSON.stringify({ agents: checks }, null, 2)); return; }
    log(t(`# 외부 AI CLI 오케스트레이션`, `# External AI CLI orchestration`));
    log('');
    log(t(`| Agent | source | env (${'env=1 활성'}) | 설치 | 버전 | 상태 |`, `| Agent | source | env (env=1 enabled) | installed | version | status |`));
    log(`|---|---|---|---|---|---|`);
    for (const c of checks) {
      const envMark = c.enabled ? '✓' : '✗';
      const instMark = c.installed ? '✓' : '✗';
      const statusEmoji = c.status === 'ready' ? '🟢 ready'
        : c.status === 'not-installed' ? t('⚪ 미설치', '⚪ not installed')
          : c.status === 'disabled' ? t('🟡 비활성', '🟡 disabled') : '❓';
      log(`| ${c.id} | ${c.source} | ${envMark} ${c.envFlag} | ${instMark} | ${c.version || '-'} | ${statusEmoji} |`);
    }
     
    const _rejected = checks.filter(c => c.binRejected || c.versionArgsRejected);
    if (_rejected.length) {
      log('');
      _rejected.forEach(c => {
         
         
         
        const reason = en
          ? (c.binRejected
            ? 'providers.json bin is not a safe executable name/path, so it was not run'
            : 'providers.json versionArgs contain unsafe shell syntax, so they were ignored and --version was used')
          : (c.binRejected || c.versionArgsRejected);
        log(`⚠ ${c.id}: ${reason}`);
      });
    }
    const ready = checks.filter(c => c.status === 'ready');
    log('');
    log(t(
      `## 활성 (${ready.length}/${checks.length}): ${ready.map(c => c.id).join(', ') || '(없음)'}`,
      `## Active (${ready.length}/${checks.length}): ${ready.map(c => c.id).join(', ') || '(none)'}`,
    ));
    if (!ready.length) {
      log('');
      log(t(`💡 활성화 방법:`, `💡 How to enable:`));
      log(t(
        `  1) CLI 설치 (예: \`npm i -g @openai/codex\`, \`npm i -g @google/antigravity-cli\`)`,
        `  1) Install a CLI (for example, \`npm i -g @openai/codex\` or \`npm i -g @google/antigravity-cli\`)`,
      ));
      log(t(
        `  2) .env 또는 환경변수: LEERNESS_ENABLE_CODEX=1, LEERNESS_ENABLE_AGY=1`,
        `  2) Set .env or environment variables: LEERNESS_ENABLE_CODEX=1, LEERNESS_ENABLE_AGY=1`,
      ));
      log(t(`  3) \`leerness agents check\`로 재확인`, `  3) Run \`leerness agents check\` to check again`));
      log(t(
        `  💡 빌트인 외 CLI 추가: \`leerness provider add <id> --bin <cmd>\``,
        `  💡 Add a CLI beyond the built-ins: \`leerness provider add <id> --bin <cmd>\``,
      ));
    } else {
      log('');
      log(t(
        `💡 메인 에이전트가 sub-agent 분배 시 위 ${ready.length}개 CLI 활용 가능:`,
        `💡 The primary agent can use the ${ready.length} enabled CLI(s) for sub-agent delegation:`,
      ));
      log(t(
        `   \`leerness agents dispatch "<task>" --to <id>\` 로 프롬프트 전달`,
        `   Pass a prompt with \`leerness agents dispatch "<task>" --to <id>\``,
      ));
    }
    return;
  }

  if (sub === 'availability') {
    const found = _findAgentAction(args, new Set(['list', 'mark', 'set', 'clear', 'remove']));
    const action = found.action || 'list';
    if (action === 'list') {
      const state = readAvailabilityObservations(root, parseInt(arg('--limit', '200'), 10));
      if (has('--json')) {
        log(JSON.stringify(state, null, 2));
        if (state.ok === false || state.partial) process.exitCode = 1;
        return state;
      }
      log(t(`# agents availability — active ${state.activeCount}`, `# agents availability — active ${state.activeCount}`));
      for (const item of state.observations) {
        const axes = [
          item.authenticated && `auth=${item.authenticated}`,
          item.modelEntitled && `entitlement=${item.modelEntitled}`,
          item.quota && `quota=${item.quota}`,
          item.policyAllowed && `policy=${item.policyAllowed}`,
          item.reachable && `reachable=${item.reachable}`,
          item.rateLimited && 'rate-limited=true',
        ].filter(Boolean).join(' · ');
        log(`  ${item.provider}${item.model ? '/' + item.model : ''} — ${item.reason || 'manual-observation'}${axes ? ' · ' + axes : ''}${item.expiresAt ? ' · expires=' + item.expiresAt : ''}`);
      }
      if (state.ok === false || state.partial) { warn(state.error || state.code || 'availability history partial'); process.exitCode = 1; }
      return state;
    }
    const positional = found.index >= 0 ? _parseAgentPositional(args, found.index + 1) : '';
    const provider = (positional.split(/\s+/).filter(Boolean)[0] || arg('--to', null) || arg('--provider', null));
    if (!provider) { failJson(has('--json'), 'availability_provider_required', 'agents availability mark|clear <provider> [--model <id>]'); return; }
    try {
      const written = (action === 'clear' || action === 'remove')
        ? appendAvailabilityClear(root, { provider, model: arg('--model', null), reason: arg('--reason', 'manual-clear'), source: 'user-declared' }, { withLock: _withLock })
        : appendAvailabilityObservation(root, {
          provider,
          model: arg('--model', null),
          modelFamily: arg('--model-family', null),
          reason: arg('--reason', null),
          authenticated: arg('--auth-state', null),
          modelEntitled: arg('--entitlement', null),
          quota: arg('--quota-state', null),
          policyAllowed: arg('--policy-state', null),
          reachable: arg('--reachability', null),
          rateLimited: has('--rate-limited') ? true : has('--not-rate-limited') ? false : null,
          retryAfter: arg('--retry-after', null),
          expiresAt: arg('--expires-at', null),
          ttlMin: arg('--ttl-min', null),
          source: 'user-declared',
        }, { withLock: _withLock });
      const state = readAvailabilityObservations(root, 2000);
      if (state.ok === false || state.partial) {
        const error = new Error(state.error || 'availability observation history is incomplete after append');
        error.code = state.code || 'availability_history_partial';
        throw error;
      }
      const out = { ok: true, action: action === 'clear' || action === 'remove' ? 'cleared' : 'marked', event: written.event, active: state.observations, file: written.file };
      if (has('--json')) { log(JSON.stringify(out, null, 2)); return out; }
      ok(t(`availability ${out.action}: ${provider}${arg('--model', null) ? '/' + arg('--model', null) : ''}`, `availability ${out.action}: ${provider}${arg('--model', null) ? '/' + arg('--model', null) : ''}`));
      return out;
    } catch (error) {
      failJson(has('--json'), (error && error.code) || 'availability_write_failed', (error && error.message) || String(error));
      return;
    }
  }

  if (sub === 'pin') {
    const json = has('--json');
    const taskId = arg('--id', null);
    if (!taskId) { failJson(json, 'model_pin_task_required', 'agents pin "<request>" --id <task-id> --provider <provider> --model <model> [--role reviewer] --source user-stated|cli-arg|role-confirmed [--user-words "<the user\'s words>"]'); return; }
    const scope = _modelPin.scopeOfRole(arg('--role', null));
    const current = _pinStateFor(taskId, scope);
    if (!current.ok) { failJson(json, current.code, current.error); return; }
    const state = current.state;
    if (!_taskArg() && !arg('--provider', null) && !arg('--to', null) && !arg('--model', null)) {
      const view = s => ({ pin: s.pin, approvals: _modelPin.activeApprovals(s), openRequests: _modelPin.openRequests(s).map(r => ({ requestId: r.requestId, kind: r.kind, to: r.to, challenge: r.challenge })),
        openAttempts: [...s.open], failures: s.failures, limit: _modelPin.MAX_PINNED_FAILURES, lastFailure: s.lastFailure });
      const out = { ok: true, taskId, execution: view(_modelPin.pinState(current.events, taskId, 'execution')), review: view(_modelPin.pinState(current.events, taskId, 'review')) };
      if (json) log(JSON.stringify(out, null, 2));
      else for (const [name, s] of [['execution', out.execution], ['review', out.review]]) log(s.pin ? `${taskId} [${name}]: ${_modelPin.describe(s.pin)} (${s.pin.source}) · failures ${s.failures}/${s.limit}` : t(`${taskId} [${name}]: 고정 모델 없음`, `${taskId} [${name}]: no pinned model`));
      return out;
    }
    const task = _taskArg();
    const provider = arg('--provider', null) || arg('--to', null);
    const model = arg('--model', null);
    const source = arg('--source', 'cli-arg');
    const quote = arg('--user-words', null);
    if (!task || !provider || !model) { failJson(json, 'model_pin_arguments_required', 'agents pin "<request>" --id <task-id> --provider <provider> --model <model> --source user-stated|cli-arg|role-confirmed'); return; }
    const catalog = require('./role-catalog')._PROVIDER_MODEL_CATALOG[_modelPin.canonical({ provider, model }).provider] || [];
    const problem = _modelPin.pinRequestProblem({ provider, model, source, quote, catalog });
    if (problem) {
      process.exitCode = 1;
      const out = { ok: false, ...problem, taskId, executed: false };
      if (json) log(JSON.stringify(out, null, 2)); else fail(problem.error);
      return out;
    }
    if (state.pin && !_modelPin.sameModel(state.pin, { provider, model })) {
      return _pinDecision(_modelPin.decisionPayload(state, { provider, model }, 'changing the pinned model needs the user\'s approval (agents approve-model-change)', 'model_pin_change_requires_approval'));
    }
    const pin = _modelPin.newPin({ provider, model, source, request: task, scope });
    const written = _ledgerEvent({ event: 'model.pinned', taskId, pin, quoteDigest: quote ? _modelPin.digest(quote) : null, executed: false });
    if (!written.ok) { failJson(json, written.code, written.error); return; }
    const kept = written.idempotent ? written.event.pin : pin;
    const out = { ok: true, action: 'model-pinned', taskId, scope, pin: kept, eventId: written.event.eventId, idempotent: !!written.idempotent,
      newRequestVersion: !!state.pin && !written.idempotent, failures: state.failures, limit: _modelPin.MAX_PINNED_FAILURES, executed: false };
    if (json) { log(JSON.stringify(out, null, 2)); return out; }
    ok(t(`모델 고정${out.idempotent ? '(이미 같은 요청으로 고정됨)' : ''}: ${taskId} → ${_modelPin.describe(kept)} (${source})`, `Model pinned${out.idempotent ? ' (already pinned for this request)' : ''}: ${taskId} → ${_modelPin.describe(kept)} (${source})`));
    log(t('  이 작업의 위임은 이 모델만 씁니다. 다른 모델은 사용자의 승인 뒤에만 가능합니다.', '  Delegations for this task use only this model; another model needs the user\'s approval.'));
    return out;
  }

  if (sub === 'approve-model-change') {
    const json = has('--json');
    const taskId = arg('--id', null);
    const requestId = arg('--request', null);
    const provider = arg('--provider', null) || arg('--to', null);
    const model = arg('--model', null);
    const usage = 'agents approve-model-change --id <task-id> --provider <provider> --model <model> [--role reviewer]  →  then: agents approve-model-change --id <task-id> --request <request-id> --human-reply "<the user\'s exact reply>"';
    if (has('--yes') || has('--force')) { failJson(json, 'model_change_flag_not_approval', 'a flag is not approval; the user must answer'); return; }
    if (!taskId || (!requestId && (!provider || !model))) { failJson(json, 'model_change_arguments_required', usage); return; }
    const loaded = _pinStateFor(taskId, _modelPin.scopeOfRole(arg('--role', null)));
    if (!loaded.ok) { failJson(json, loaded.code, loaded.error); return; }
    let state = loaded.state;
    if (requestId && !state.requests.has(requestId)) {
      const other = _modelPin.pinState(loaded.events, taskId, state.scope === 'review' ? 'execution' : 'review');
      if (other.requests.has(requestId)) state = other;
    }
    if (!state.pin) { failJson(json, 'model_pin_missing', `task ${taskId} has no pinned model`); return; }
    const pending = (code, reason, request) => {
      process.exitCode = 1;
      const out = { ok: false, code, status: 'NEEDS_DECISION', taskId, scope: state.scope, requested: _modelPin.canonical(state.pin), target: request ? request.to : null, kind: request ? request.kind : null,
        requestId: request ? request.requestId : null, confirmationPhrase: request ? request.challenge : null, reason, approved: false, executed: false, substituted: false,
        next: request ? `agents approve-model-change --id ${taskId} --request ${request.requestId} --human-reply "<the user's exact reply>"` : null };
      if (json) log(JSON.stringify(out, null, 2));
      else {
        fail(t(`승인되지 않음 (${code}): ${reason}`, `Not approved (${code}): ${reason}`));
        if (request) log(t(`  사용자에게 이 문구를 그대로 보여 주고, 동의하면 그대로 답하게 하세요:\n    ${request.challenge}`, `  Show the user this exact phrase; if they agree they reply with it unchanged:\n    ${request.challenge}`));
      }
      return out;
    };
    let request;
    if (requestId) {
      request = state.requests.get(requestId);
      if (!request) { failJson(json, 'model_change_request_unknown', `no approval request ${requestId} for task ${taskId}`); return; }
      if (request.pinId !== state.pin.pinId) { failJson(json, 'model_change_scope_mismatch', `request ${requestId} belongs to an earlier pinned request`); return; }
      if (state.answered.has(requestId)) { failJson(json, 'model_change_decision_reused', `request ${requestId} was already answered`); return; }
      if ((provider || model) && !_modelPin.sameModel({ provider, model }, request.to)) { failJson(json, 'model_change_target_mismatch', `request ${requestId} is for ${_modelPin.describe(request.to)}`); return; }
    } else {
      const to = _modelPin.canonical({ provider, model });
      if (!to.provider || !to.model) { failJson(json, 'model_change_target_invalid', 'name one specific provider and model'); return; }
      request = _modelPin.newRequest(state, _modelPin.sameModel(to, state.pin) ? 'retry' : 'change', to);
      const written = _ledgerEvent({ event: 'model.change.requested', taskId, request, executed: false });
      if (!written.ok) { failJson(json, written.code, written.error); return; }
    }
    const confirm = (answer, verification) => {
      const text = String(answer == null ? '' : answer).trim();
      if (text !== request.challenge) {
        return pending('model_change_not_approved', text ? 'the answer is not the exact confirmation phrase; refusals, conditions and other wording are not approval' : 'no answer (EOF, timeout or empty) is not approval', request);
      }
      const approval = { requestId: request.requestId, pinId: request.pinId, kind: request.kind, from: request.from, to: request.to, requestDigest: request.requestDigest,
        verification, confirmationDigest: _modelPin.digest(text) };
      const written = _ledgerEvent({ event: 'model.change.approved', taskId, approval, executed: false });
      if (!written.ok) { failJson(json, written.code, written.error); return; }
      const out = { ok: true, action: request.kind === 'retry' ? 'model-retry-approved' : 'model-change-approved', taskId, scope: state.scope, kind: request.kind, from: request.from, to: request.to,
        requestId: request.requestId, approvalEventId: written.event.eventId, verification, uses: request.kind === 'retry' ? null : 1, executed: false,
        limit: verification === 'host-reported-unverified' ? 'The exact phrase was reported by the host; Leerness cannot verify that a person typed it.' : null };
      if (json) { log(JSON.stringify(out, null, 2)); return out; }
      ok(request.kind === 'retry'
        ? t(`재시도 승인 기록: ${taskId} ${_modelPin.describe(request.from)} (실패 횟수 새로 셈)`, `Retry approved: ${taskId} ${_modelPin.describe(request.from)} (failure count restarts)`)
        : t(`변경 승인 기록: ${taskId} ${_modelPin.describe(request.from)} → ${_modelPin.describe(request.to)} (1회)`, `Change approved: ${taskId} ${_modelPin.describe(request.from)} → ${_modelPin.describe(request.to)} (one use)`));
      if (out.limit) log(t('  ⓘ 확인 문구는 호스트가 전달했습니다. 사람이 입력했는지 Leerness 는 확인할 수 없습니다.', `  ⓘ ${out.limit}`));
      return out;
    };
    const reply = arg('--human-reply', null);
    if (reply != null) {
      if (!requestId) return pending('model_change_human_answer_required', 'a reply counts only for an existing approval request; this request was just created, so the reply was not used', request);
      return confirm(reply, 'host-reported-unverified');
    }
    const interactive = typeof deps._isInteractive === 'function'
      ? deps._isInteractive()
      : !!(process.stdin.isTTY && process.stdout.isTTY && process.env.LEERNESS_NO_PROMPT !== '1');
    if (!interactive) return pending('model_change_human_answer_required', 'ask the user to reply with the exact confirmation phrase', request);
    const ask = typeof deps._askHuman === 'function' ? deps._askHuman : (question, timeoutMs) => new Promise(resolve => {
      const rl = require('readline').createInterface({ input: process.stdin, output: process.stderr });
      const timer = setTimeout(() => { rl.close(); resolve(null); }, timeoutMs);
      rl.on('close', () => { clearTimeout(timer); resolve(null); });
      rl.question(question, answer => { clearTimeout(timer); resolve(answer); rl.close(); });
    });
    return Promise.resolve(ask(t(`승인하려면 다음 문구를 그대로 입력하세요(다른 입력은 취소):\n  ${request.challenge}\n> `, `To approve, type this phrase exactly (anything else cancels):\n  ${request.challenge}\n> `), 120000))
      .then(answer => confirm(answer, 'tty-typed'));
  }

  if (sub === 'revoke-model-change') {
    const json = has('--json');
    const taskId = arg('--id', null);
    if (!taskId) { failJson(json, 'model_change_arguments_required', 'agents revoke-model-change --id <task-id> [--role reviewer] [--approval <approval-event-id>]'); return; }
    const current = _pinStateFor(taskId, _modelPin.scopeOfRole(arg('--role', null)));
    if (!current.ok) { failJson(json, current.code, current.error); return; }
    const targets = arg('--approval', null) ? [arg('--approval', null)] : _modelPin.activeApprovals(current.state).map(item => item.approvalEventId);
    const revoked = [];
    for (const approvalEventId of targets) {
      const written = _ledgerEvent({ event: 'model.change.revoked', taskId, approvalEventId, executed: false });
      if (!written.ok) { failJson(json, written.code, written.error); return; }
      revoked.push(approvalEventId);
    }
    const out = { ok: true, action: 'model-change-revoked', taskId, revoked };
    if (json) log(JSON.stringify(out, null, 2)); else ok(t(`승인 철회 ${revoked.length}건: ${taskId}`, `Revoked ${revoked.length} approval(s): ${taskId}`));
    return out;
  }

  if (sub === 'resolve') {
    const task = _taskArg();
    const roleArg = arg('--role', null);
    if (!task || !roleArg) { failJson(has('--json'), 'role_and_task_required', 'agents resolve "<task>" --role <role> [--id <task-id>]'); return; }
    const result = _roleResolution(roleArg, task);
    if (!result.ok) { _failRoleResolution(result); return; }
    const explicitTaskId = arg('--id', null);
    const pinRead = _pinStateFor(explicitTaskId, _modelPin.scopeOfRole(result.role));
    if (!pinRead.ok) { failJson(has('--json'), pinRead.code, pinRead.error); return; }
    const pinned = pinRead.state.pin;
    if (pinned) {
      for (const option of result.resolution.options) {
        if (!option.executor || !option.executor.provider) continue;
        const approval = _pinGuard(pinRead.state, option.executor, { approvalEventId: _modelPin.unusedApprovalFor(pinRead.state, option.executor), requestDigest: _modelPin.requestDigest(task) });
        option.modelPin = _modelPin.sameModel(option.executor, pinned) ? 'pinned-model' : approval.ok ? 'approved' : 'needs-approval';
      }
    }
    const modelPin = pinned ? { requested: _modelPin.canonical(pinned), failures: pinRead.state.failures, openAttempts: [...pinRead.state.open] } : null;
    const taskId = explicitTaskId || _generatedTaskId('task');
    const audit = _commitRoleResolutionEvent(result, {
      event: 'routing.proposed',
      taskId,
      task: task.slice(0, 300),
      role: result.role,
      tier: result.cls.tier,
      policy: result.resolution.policy,
      requestedExecutor: result.resolution.primary ? { provider: result.resolution.primary.provider, model: result.resolution.primary.model } : null,
      decision: result.resolution.decision,
      options: result.resolution.options.map(o => ({ id: o.id, kind: o.kind, executor: o.executor || null, selectable: o.selectable, requiresConfirmation: o.requiresConfirmation })),
      executed: false,
    });
    if (!audit.ok) { failJson(has('--json'), audit.code || 'resolution_commit_failed', audit.error || 'role resolution could not be committed'); return; }
    const out = { ok: true, task, taskId, role: result.role, classification: result.cls, resolution: result.resolution, modelPin, auditWritten: audit.ok === true, auditEventId: audit.event.eventId, auditError: null };
    if (has('--json')) { log(JSON.stringify(out, null, 2)); return out; }
    _renderResolution(result, task, taskId);
    log(`  provenance: task=${taskId} · target=${audit.event.eventId}`);
    if (pinned) log(t(`  고정 모델: ${_modelPin.describe(pinned)} · 다른 모델은 이 작업에 대한 사용자 승인 뒤에만 준비됩니다 (fallback·dispatch 에 --id ${taskId})`,
      `  pinned model: ${_modelPin.describe(pinned)} · another model is prepared only after the user approves it for this task (pass --id ${taskId} to fallback/dispatch)`));
    if (!audit.ok) warn(`실행 이력 기록 실패: ${audit.error}`);
    return out;
  }

  if (sub === 'fallback') {
    const action = _findAgentAction(args, new Set(['primary', 'provider', 'model', 'session', 'session-takeover', 'takeover', 'direct', 'worker', 'session-direct', 'hold', 'defer', 'pause']));
    const choice = action.action || '';
    const task = action.index >= 0 ? (_parseAgentPositional(args, action.index + 1) || arg('--task', null)) : null;
    const roleArg = arg('--role', null);
    if (!choice || !task || !roleArg) { failJson(has('--json'), 'fallback_arguments_required', 'agents fallback provider|session|direct|hold "<task>" --role <role>'); return; }
    const result = _roleResolution(roleArg, task);
    if (!result.ok) { _failRoleResolution(result); return; }
    const taskId = arg('--id', null) || _generatedTaskId('task');
    const selection = selectFallbackOption(result.resolution, {
      choice,
      provider: arg('--to', null) || arg('--provider', null),
      model: arg('--model', null),
      approvedBy: arg('--approved-by', null),
    });
    if (!selection.ok) { failJson(has('--json'), selection.code, selection.error); return; }
    const option = selection.option;
    const pinRead = _pinStateFor(arg('--id', null), _modelPin.scopeOfRole(result.role));
    if (!pinRead.ok) { failJson(has('--json'), pinRead.code, pinRead.error); return; }
    let pinApprovalEventId = null;
    if (pinRead.state.pin && option.kind !== 'hold') {
      const executor = option.executor || null;
      if (executor && _DISPATCH_MODEL_UNSUPPORTED.has(executor.provider)) return _pinDecision(_modelPin.decisionPayload(pinRead.state, executor, `the ${executor.provider} command cannot carry a model id`, 'model_pin_unsupported_path'));
      const guard = _pinGuard(pinRead.state, executor, { dispatching: true, approvalEventId: executor ? _modelPin.unusedApprovalFor(pinRead.state, executor) : null, requestDigest: _modelPin.requestDigest(task) });
      if (!guard.ok) return _pinDecision(guard.payload);
      pinApprovalEventId = guard.approvalEventId;
    }
    if (option.executor && option.executor.provider && ['primary', 'compatible-model', 'compatible-provider'].includes(option.kind)) {
      const delegatedTask = ((has('--raw') || typeof _harnessBrief !== 'function') ? task : (_harnessBrief() + task))
        + (result.role === 'reviewer' ? ' ' + require('./review-feedback-guidance').REVIEW_GUIDANCE : '');
      const optionDefinition = _allProviders(root).find(definition => definition.id === option.executor.provider) || null;
      try { option.command = _dispatchCommand(option.executor.provider, delegatedTask, has('--write'), option.executor.model, optionDefinition); }
      catch (error) { failJson(has('--json'), (error && error.code) || 'dispatch_command_invalid', (error && error.message) || 'dispatch command could not be prepared'); return; }
    }
    const eventName = option.kind === 'hold' ? 'task.held' : 'fallback.selected';
    const audit = _commitRoleResolutionEvent(result, {
      event: eventName,
      task: task.slice(0, 300),
      taskId,
      role: result.role,
      tier: result.cls.tier,
      policy: result.resolution.policy,
      requestedExecutor: result.resolution.primary ? { provider: result.resolution.primary.provider, model: result.resolution.primary.model } : null,
      actualExecutor: option.executor || null,
      substitution: {
        occurred: option.kind !== 'primary' && option.kind !== 'hold',
        kind: option.kind,
        reason: result.resolution.primary && result.resolution.primary.availability
          ? result.resolution.primary.availability.blockingReasons : ['primary-unconfigured'],
        approvedBy: selection.approvedBy,
      },
      contract: option.contract || null,
      ...(option.kind === 'hold' ? {} : _pinRecord(pinRead.state, option.executor, pinApprovalEventId, task)),
      executed: false,
    });
    if (!audit.ok) { failJson(has('--json'), audit.code, `fallback 선택을 기록하지 못해 적용하지 않았습니다: ${audit.error}`); return; }
    const out = {
      ok: true,
      action: option.kind,
      role: result.role,
      tier: result.cls.tier,
      selected: option,
      command: option.command || null,
      contract: option.contract ? { ...option.contract, task: task.slice(0, 300), session: option.executor || null } : null,
      executed: false,
      auditEventId: audit.event.eventId,
      taskId,
      modelPin: pinRead.state.pin ? { requested: _modelPin.canonical(pinRead.state.pin), approvalEventId: pinApprovalEventId } : null,
    };
    if (has('--json')) { log(JSON.stringify(out, null, 2)); return out; }
    if (option.command) {
      log(`# provenance: task=${taskId} · target=${audit.event.eventId}`);
      log(t(`# fallback 선택: ${option.kind} → ${option.executor.provider}${option.executor.model ? ' / ' + option.executor.model : ''}`, `# Fallback selected: ${option.kind} → ${option.executor.provider}${option.executor.model ? ' / ' + option.executor.model : ''}`));
      log(option.command);
      log(t('  ⓘ 명령만 준비했으며 아직 모델을 호출하지 않았습니다.', '  ⓘ Command prepared; no model has been called yet.'));
    } else if (option.kind === 'hold') {
      ok(t(`작업 보류 기록: 역할 ${result.role}`, `Work hold recorded: role ${result.role}`));
    } else {
      log(`# ${option.kind}`);
      log(JSON.stringify(out.contract, null, 2));
      log(t('  ⓘ 현재 채팅 Host가 이 계약을 받아 역할을 수행해야 합니다.', '  ⓘ The current chat host must consume this contract and perform the role.'));
    }
    return out;
  }

  if (sub === 'record') {
    const rawEvent = recordAction.action || '';
    const summary = (recordAction.index >= 0 ? _parseAgentPositional(args, recordAction.index + 1) : '') || arg('--result', null) || arg('--summary', null);
    if (!eventName || !summary) { failJson(has('--json'), 'record_arguments_required', 'agents record started|partial|completed|failed|reviewed|validated "<summary>" [--task T-ID]'); return; }
    const session = sessionIdentityFromEnv(process.env);
    const explicitProvider = arg('--to', null) || arg('--provider', null);
    const explicitModel = arg('--model', null);
    const explicitFamily = arg('--model-family', null);
    const explicitSessionId = arg('--session-id', null);
    const explicitIdentity = !!(explicitProvider || explicitModel || explicitFamily || explicitSessionId);
    const explicitProviderIdentity = explicitProvider ? canonicalLegacyProviderIdentity(explicitProvider) : null;
    const ambientProviderIdentity = session.provider ? canonicalLegacyProviderIdentity(session.provider) : null;
     
     
     
    const sameAmbientProvider = !explicitProvider
      || !!(explicitProviderIdentity && ambientProviderIdentity
        && explicitProviderIdentity === ambientProviderIdentity);
    const sessionBoundCall = ['mcp-session-key', 'mcp-connection'].includes(session.identitySource);
    const actualExecutor = normalizeExecutorIdentity({
      provider: explicitProvider || session.provider,
      model: explicitModel || (sameAmbientProvider ? session.model : null),
      modelFamily: explicitFamily || (sameAmbientProvider ? session.modelFamily : null),
       
       
       
      sessionId: explicitSessionId || ((sameAmbientProvider || sessionBoundCall) ? session.sessionId : null),
      identitySource: explicitIdentity ? 'user-declared' : session.identitySource,
    }, { allowLegacyProviderIds: true });
    const implementer = normalizeExecutorIdentity({
      provider: arg('--agent', null),
      model: arg('--agent-model', null),
      modelFamily: arg('--agent-model-family', null),
      sessionId: arg('--agent-session', null),
      identitySource: 'user-declared',
    }, { allowLegacyProviderIds: true });
    const evidence = arg('--evidence', null);
    const requestedRoleRaw = arg('--role', null);
    const requestedRole = requestedRoleRaw == null ? null : _normalizeRole(requestedRoleRaw);
    const reviewOfAttemptId = arg('--target', null);
    const taskId = arg('--task', null);
    const attemptId = arg('--id', null);
    const event = {
      event: eventName,
      taskId,
      sessionId: actualExecutor.sessionId,
      attemptId,
      parentAttemptId: reviewOfAttemptId,
      ...(arg('--dispatch-id', null) ? { dispatchEventId: arg('--dispatch-id', null) } : {}),
      requestedRole,
      role: requestedRole,
      actualExecutor,
      status: arg('--status', rawEvent),
      result: { summary: String(summary).slice(0, 1000), evidence },
      evidenceRefs: evidence ? [evidence] : [],
      reviewOfAttemptId: eventName === 'review.completed' ? reviewOfAttemptId : null,
      reviewerIndependent: null,
      review: eventName === 'review.completed' ? {
        ...(arg('--feedback-round', null) ? { feedbackRoundId: arg('--feedback-round', null) } : {}),
        reviewOfAttemptId,
         
         
         
        reviewOf: implementer,
        reviewerIndependent: null,
        reviewerIndependence: 'unverified',
        independenceBasis: 'review-target-unresolved',
      } : null,
      executed: true,
    };
    let canonicalEvent;
    try { canonicalEvent = normalizeExecutionEvent(event); }
    catch (error) { failJson(has('--json'), (error && error.code) || 'provenance_event_invalid', (error && error.message) || String(error)); return; }
    if (terminal) {
       
       
       
      const changed = [
        ['--task', taskId, canonicalEvent.taskId],
        ['--id', attemptId, canonicalEvent.attemptId],
        ['--target', reviewOfAttemptId, canonicalEvent.parentAttemptId],
        ['--role', requestedRoleRaw, canonicalEvent.requestedRole],
        ['--provider/--to', explicitProvider, canonicalEvent.actualExecutor && canonicalEvent.actualExecutor.provider],
        ['--model', explicitModel, canonicalEvent.actualExecutor && canonicalEvent.actualExecutor.model],
        ['--model-family', explicitFamily, canonicalEvent.actualExecutor && canonicalEvent.actualExecutor.modelFamily],
        ['--session-id', explicitSessionId, canonicalEvent.actualExecutor && canonicalEvent.actualExecutor.sessionId],
      ].find(([, raw, normalized]) => raw != null && String(raw) !== normalized);
      if (changed) {
        failJson(has('--json'), 'invalid_provenance_identifier', `${changed[0]} must already be canonical, non-empty, and within 200 characters`);
        return;
      }
      const missing = [];
      if (!canonicalEvent.taskId) missing.push('--task');
      if (!canonicalEvent.attemptId) missing.push('--id');
      if (!canonicalEvent.actualExecutor || !canonicalEvent.actualExecutor.provider) missing.push('--provider/--to (or trusted session provider)');
      if (!canonicalEvent.evidenceRefs.length) missing.push('--evidence');
      if (['review.completed', 'validation.completed'].includes(eventName) && !canonicalEvent.parentAttemptId) missing.push('--target');
      if (canonicalEvent.requestedRole && !canonicalEvent.parentAttemptId) missing.push('--target (role selection/attempt link: the routing event id that agents resolve prints; omit --role to record without one)');
      if (missing.length) {
        failJson(has('--json'), 'provenance_fields_required', `terminal provenance requires ${missing.join(', ')}`);
        return;
      }
    }
    const audit = terminal ? _commitTerminalEvent(canonicalEvent) : _ledgerEvent(canonicalEvent);
    if (!audit.ok && String(audit.code || '').startsWith('model_pin_') && canonicalEvent.taskId) {
      const diagnostic = _ledgerEvent({
        event: 'model.pin.violation', taskId: canonicalEvent.taskId, attemptId: canonicalEvent.attemptId || null,
        rejectedEvent: eventName, attempted: _modelPin.canonical(canonicalEvent.actualExecutor), dispatchEventId: canonicalEvent.dispatchEventId || null,
        code: audit.code, reason: String(audit.error || '').slice(0, 300), result: { summary: String(summary).slice(0, 300) }, executed: false,
      });
      failJson(has('--json'), audit.code, `${audit.error} — not recorded as a run; ${diagnostic.ok ? `diagnostic kept as ${diagnostic.event.eventId}` : `diagnostic not saved: ${diagnostic.error}`}`,
        { status: 'NEEDS_DECISION', diagnosticEventId: diagnostic.ok ? diagnostic.event.eventId : null });
      return;
    }
    if (!audit.ok) { failJson(has('--json'), audit.code, audit.error); return; }
    const out = { ok: true, event: audit.event, file: audit.file, idempotent: !!audit.idempotent };
    if (has('--json')) { log(JSON.stringify(out, null, 2)); return out; }
    ok(t(`execution provenance 기록: ${audit.event.event} · ${audit.event.eventId}`, `execution provenance recorded: ${audit.event.event} · ${audit.event.eventId}`));
    log(`  ${audit.file}`);
    return out;
  }

  if (sub === 'history') {
    const history = readExecutionEvents(root, parseInt(arg('--limit', '20'), 10));
    if (history.ok === false && history.code !== 'ledger_invalid_lines') {
      failJson(has('--json'), history.code || 'ledger_read_failed', history.error || 'execution ledger를 읽을 수 없습니다');
      return history;
    }
    if (has('--json')) {
      log(JSON.stringify(history, null, 2));
      if (history.invalidLines) process.exitCode = 1;
      return history;
    }
    log(t(`# agents history — 최근 ${history.events.length}건`, `# agents history — latest ${history.events.length} event(s)`));
    for (const event of history.events) {
      const who = event.actualExecutor && event.actualExecutor.provider
        ? `${event.actualExecutor.provider}${event.actualExecutor.model ? '/' + event.actualExecutor.model : ''}` : '-';
      log(`  ${String(event.at || '').slice(0, 19)}  ${String(event.event || '').padEnd(22)} ${String(event.role || '-').padEnd(11)} ${who}`);
    }
    if (history.invalidLines) {
      warn(t(`해석하지 못한 ledger line ${history.invalidLines}건 (유효 이벤트는 보존)`, `${history.invalidLines} execution-ledger line(s) could not be parsed (valid events were preserved)`));
      process.exitCode = 1;
    }
    if (history.truncated) log(t('  ⓘ 최근 4MB 범위만 읽었습니다.', '  ⓘ Only the latest 4 MB was read.'));
    return history;
  }

   
   
  if (sub === 'recommend') {
    const task = _taskArg();
    if (!task) { failJson(has('--json'), 'missing_task', 'Usage: leerness agents recommend "<작업 설명 또는 유형>"'); return; }
    const rec = _recommendAgent(task) || { target: null, reason: '' };
    if (has('--json')) { log(JSON.stringify({ ok: true, task, recommended: rec.target, reason: rec.reason }, null, 2)); return; }
    log(`# leerness agents recommend`);
    log(`  작업: ${task.slice(0, 80)}${task.length > 80 ? '…' : ''}`);
    if (rec.target) { log(`  💡 추천: ${rec.target}${rec.reason ? ` — ${rec.reason}` : ''}`); }
    else { log(`  (특정 추천 없음 — 기본 provider 사용. leerness agents list 로 활성 확인)`); }
    return;
  }
  if (sub === 'check') {
     
     
     
     
    const providers = _allProviders(root);
    const userIds = new Set(_readUserProviders(root).map(u => canonicalLegacyProviderIdentity(u && u.id)).filter(Boolean));
    const checks = providers.map(a => ({ ...(_checkAgent(a, { auth: true })), source: userIds.has(a.id) ? 'user' : 'builtin' }));
    const authNote = '설치·활성은 확인했습니다. 인증은 무료·비대화형 확인 명령이 있는 provider 만 판정했고(auth: ok|no), 나머지는 unknown 입니다 — 쿼터·과금 권한은 어느 provider 도 확인하지 않았습니다.';
    if (has('--json')) {
      log(JSON.stringify({
        agents: checks, ready: checks.filter(c => c.status === 'ready').map(c => c.id),
        authVerified: checks.filter(c => c.auth === 'ok').map(c => c.id),
        authUnknown: checks.filter(c => c.auth === 'unknown').map(c => c.id),
        authNote,
      }, null, 2));
      return;
    }
    agentsCmd(root, 'list', [], deps);  
    log(`\n## 인증 확인`);
    checks.filter(c => c.installed).forEach(c => {
      const mark = c.auth === 'ok' ? '🟢 확인됨' : c.auth === 'no' ? '🔴 미인증' : '⚪ 확인안됨';
       
      const _why = c.authSource ? `(${c.authSource})`
        : c.authCheckDroppedReason ? `(⚠ ${c.authCheckDroppedReason})`
          : '(등록된 확인 명령 없음 — 무료·비대화형·부작용 없음이 확인된 것만 등록합니다)';
      log(`  ${mark}  ${c.id.padEnd(10)} ${_why}${c.authEvidence ? ' — ' + c.authEvidence : ''}`);
    });
    log(`  ⓘ ${authNote}`);
    return;
  }

   
   
  if (sub === 'multi') {
    const task = _taskArg();
    if (!task) { fail('multi "<task>" 또는 --task 필요'); return process.exit(1); }
    if (arg('--role', null)) {
      failJson(has('--json'), 'role_multi_execution_unsupported', 'agents multi cannot enforce one role/model contract across multiple provider defaults; use agents resolve then dispatch/fallback');
      return;
    }
    const multiPin = _pinStateFor(arg('--id', null));
    if (!multiPin.ok) { failJson(has('--json'), multiPin.code, multiPin.error); return; }
    if (arg('--model', null) || multiPin.state.pin) {
      failJson(has('--json'), 'model_pin_unsupported_path', 'agents multi runs provider default models and cannot carry a specified model; nothing was run. Use agents dispatch --id <task-id>');
      return;
    }
     
     
    const briefTask = (has('--raw') || typeof _harnessBrief !== 'function') ? task : (_harnessBrief() + task);
    const onlyArg = arg('--only', null);   
    const writeMode = has('--write');
    const execute = has('--execute');   
    const checks = _allProviders(root).map(a => ({ def: a, status: _checkAgent(a) }));
    let ready = checks.filter(x => x.status.status === 'ready');
    if (onlyArg) {
      const wanted = new Set(onlyArg.split(/[,\s]+/).filter(Boolean));
      ready = ready.filter(x => wanted.has(x.def.id));
    }
    if (!ready.length) {
      fail('활성 (ready) 에이전트 없음 — `leerness agents list` 로 확인. install 흐름에서 복수 선택 후 .env 활성화 필요.');
      return process.exit(1);
    }
     
    if (execute) {
      const pol = _policyEnforce(root, 'agents multi --execute');
      if (!pol.allowed) { fail(pol.reason); return process.exit(1); }
      if (pol.advisory) warn(`정책 advisory: 'agents multi --execute' 요구 등급 ${pol.required} > 허용 ${pol.allowedTier} (enforce OFF — 진행). leerness policy 로 등급 확인`);
    }
     
    if (execute) {
      const timeoutValue = String(arg('--timeout', '60'));
      if (!/^[1-9][0-9]*$/.test(timeoutValue) || Number(timeoutValue) > 3600) {
        failJson(has('--json'), 'invalid_multi_timeout', 'multi --timeout must be an integer from 1 to 3600 seconds');
        return;
      }
      return (async () => {
        const timeout = Number(timeoutValue) * 1000;
        const executionTaskId = arg('--id', null) || _generatedTaskId('multi');
        const batchAttemptId = `attempt-${crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex')}`;
        const batchAudit = _ledgerEvent({
          event: 'execution.batch.started',
          taskId: executionTaskId,
          task: task.slice(0, 300),
          attemptId: batchAttemptId,
          role: arg('--role', null) ? _normalizeRole(arg('--role', null)) : null,
          mode: writeMode ? 'write' : 'read-only',
          result: { summary: 'agents multi --execute prepared', targets: ready.map(x => x.def.id) },
          executed: false,
        });
        if (!batchAudit.ok) {
          failJson(has('--json'), batchAudit.code || 'ledger_write_failed', `외부 모델 호출 전 실행 원장을 기록하지 못해 중단했습니다: ${batchAudit.error}`);
          return;
        }
        const batchEventId = batchAudit.event.eventId;
        if (!has('--json')) {
          log(`# leerness agents multi --execute — ${ready.length}개 활성 에이전트 병렬 호출`);
          log(`task: ${task.slice(0, 120)}${task.length > 120 ? '…' : ''}`);
          log(`mode: ${writeMode ? '✏ write' : '🔒 read-only'} · timeout=${timeout / 1000}s`);
          log(`대상: ${ready.map(x => x.def.id).join(', ')}`);
          log('');
          log('## 병렬 호출 중...');
        }
        const t0 = Date.now();
         
        const results = await Promise.all(ready.map(async ({ def }) => {
          const start = Date.now();
          let r;
          try { r = await _cliChat(root, def.id, briefTask, { timeout }); }
          catch (error) { r = { ok: false, response: '', error: error && error.message ? error.message : String(error), executed: false }; }
          const result = {
            agent: def.id,
            model: null,
            identitySource: 'cli-default-unverified',
            executed: r.executed !== false,
            elapsed: Date.now() - start,
            ok: !!r.ok,
            response: r.response || '',
            error: r.error || null,
            responseTokens: Math.ceil((r.response || '').length / 4),
          };
          const resultAudit = _ledgerEvent({
            event: result.ok ? 'execution.completed' : 'execution.failed',
            taskId: executionTaskId,
            parentAttemptId: batchEventId,
            attemptId: `${batchAttemptId}:${def.id}`,
            task: task.slice(0, 300),
            role: arg('--role', null) ? _normalizeRole(arg('--role', null)) : null,
            actualExecutor: normalizeExecutorIdentity({ provider: def.id, model: null, identitySource: result.identitySource }),
            mode: writeMode ? 'write' : 'read-only',
            status: result.ok ? 'completed' : 'failed',
            result: {
              summary: result.ok ? 'agents multi --execute completed' : `agents multi --execute failed: ${result.error || 'unknown error'}`,
              evidence: `elapsedMs=${result.elapsed}; responseChars=${result.response.length}`,
            },
            executed: result.executed,
          });
          result.auditWritten = resultAudit.ok === true;
          result.auditEventId = resultAudit.ok === true ? resultAudit.event.eventId : null;
          result.auditError = resultAudit.ok === true ? null : resultAudit.error;
          return result;
        }));
        const totalElapsed = Date.now() - t0;
        const ok = results.filter(r => r.ok);
        const failures = results.filter(r => !r.ok);
        const auditFailures = results.filter(r => !r.auditWritten);
        _recordRun(root, { kind: 'agents_multi_execute', count: ready.length, success: ok.length, durationMs: totalElapsed, task: task.slice(0, 200) });
         
        let best = null, scored = [];
        if (ok.length) {
          const tokenizer = (s) => new Set(String(s || '').toLowerCase().match(/[\w가-힣]{3,}/g) || []);
          const wordsOf = ok.map(o => tokenizer(o.response));
          const maxTokens = Math.max(...ok.map(o => o.responseTokens), 1);
          const avgLen = ok.reduce((s, o) => s + o.response.length, 0) / ok.length;
          const stdLen = Math.sqrt(ok.reduce((s, o) => s + (o.response.length - avgLen) ** 2, 0) / ok.length) || 1;
          scored = ok.map((o, i) => {
            const tokensNorm = o.responseTokens / maxTokens;
            const myWords = wordsOf[i];
            let overlapSum = 0;
            for (let j = 0; j < wordsOf.length; j++) {
              if (i === j) continue;
              let inter = 0;
              for (const w of myWords) if (wordsOf[j].has(w)) inter++;
              overlapSum += inter / Math.max(myWords.size, 1);
            }
            const overlap = (ok.length > 1) ? overlapSum / (ok.length - 1) : 0;
            const z = Math.abs((o.response.length - avgLen) / stdLen);
            const lengthFit = z <= 1.5 ? (1 - z / 1.5) : 0;
            const score = 0.4 * tokensNorm + 0.4 * overlap + 0.2 * lengthFit;
            return { ...o, score, tokensNorm, overlap, lengthFit };
          }).sort((a, b) => b.score - a.score);
          best = scored[0];
        }
        if (has('--json')) {
          log(JSON.stringify({
            task, count: ready.length, success: ok.length, totalElapsedMs: totalElapsed,
            results: scored.length ? scored : results,
            best: best ? { agent: best.agent, score: best.score, response: best.response } : null,
            failures,
            provenance: { taskId: executionTaskId, batchEventId, complete: !!executionTaskId && auditFailures.length === 0, failedWrites: auditFailures.map(r => ({ agent: r.agent, error: r.auditError })) },
          }, null, 2));
          if (auditFailures.length) process.exitCode = 1;
          return;
        }
        log(`\n## 결과: ${ok.length}/${ready.length} 성공 · 총 ${totalElapsed}ms (병렬)`);
        for (const r of results) {
          if (r.ok) log(`  ✓ ${r.agent.padEnd(8)} · ${r.elapsed}ms · ${r.responseTokens} 토큰`);
          else log(`  ✗ ${r.agent.padEnd(8)} · ${r.elapsed}ms · ${(r.error || '').slice(0, 60)}`);
        }
        if (best) {
          log('');
          log(`## 🏆 합의 선택 (multi-signal consensus)`);
          log(`  best: ${best.agent} · score=${best.score.toFixed(3)} (tokens=${best.tokensNorm.toFixed(2)} · overlap=${best.overlap.toFixed(2)} · lengthFit=${best.lengthFit.toFixed(2)})`);
          if (scored.length > 1) {
            log(`  others: ${scored.slice(1, 4).map(s => `${s.agent}=${s.score.toFixed(2)}`).join(', ')}`);
          }
          log(`  --- 처음 600자 ---`);
          log(best.response.slice(0, 600));
           
          try {
            const tlp = taskLogPath(root);
            const block = `\n## ${today()} agents multi --execute\n- task: ${task.slice(0, 200)}\n- agents: ${ready.map(x => x.def.id).join(', ')}\n- success: ${ok.length}/${ready.length}\n- best: ${best.agent} (score=${best.score.toFixed(3)})\n`;
            append(tlp, block);
          } catch {}
           
           
           
          if (process.env.LEERNESS_NO_MULTIAGENT_LESSON !== '1') {
            try {
              const lp = lessonsPath(root);
              const lessonBlock = `\n### ${today()} multi-agent consensus — best=${best.agent} (1.9.193)\n`
                + `- task: ${task.slice(0, 200)}\n`
                + `- agents: ${ready.map(x => x.def.id).join(', ')} (${ok.length}/${ready.length} success)\n`
                + `- best agent: ${best.agent}, score=${best.score.toFixed(3)}\n`
                + (scored.length > 1 ? `- others: ${scored.slice(1, 4).map(s => `${s.agent}=${s.score.toFixed(2)}`).join(', ')}\n` : '')
                + `- lesson: 같은 keyword 재발 시 ${best.agent} 우선 시도 (multi-signal consensus 입증)\n`;
              append(lp, lessonBlock);
            } catch {}
          }
        }
        if (auditFailures.length) {
          warn(`실행 provenance 기록 실패 ${auditFailures.length}건 — 결과를 완료 증거로 사용하지 마세요.`);
          process.exitCode = 1;
        }
        if (failures.length && !best) {
          process.exitCode = 1;
        }
      })();
    }
    if (has('--json')) {
      log(JSON.stringify({
        task, count: ready.length,
        agents: ready.map(x => ({ id: x.def.id, version: x.status.version })),
        commands: ready.map(x => _dispatchCommand(x.def.id, briefTask, writeMode, null, x.def)),
         
        slashCommands: ready.reduce((acc, x) => { const h = _agentSlashHint(root, x.def.id); if (h) acc[x.def.id] = { invoke: h.invoke, commands: h.commands.map(c => c.cmd) }; return acc; }, {})
      }, null, 2));
      return;
    }
    log(`# leerness agents multi — ${ready.length}개 활성 에이전트 일괄 dispatch`);
    log(`task: ${task.slice(0, 120)}${task.length > 120 ? '…' : ''}`);
    log(`mode: ${writeMode ? '✏ write (파일 수정 가능)' : '🔒 read-only (분석 전용, 안전)'}`);
    log(`대상: ${ready.map(x => x.def.id).join(', ')}`);
    log('');
    log('## 각 에이전트 실행 명령 (사용자가 병렬 실행 또는 메인 에이전트가 spawn)');
    log('');
    for (const { def, status } of ready) {
      log(`### [${def.id}]  (v${status.version || '?'})`);
      log('```sh');
      log(_dispatchCommand(def.id, briefTask, writeMode, null, def));
      log('```');
       
      try {
        const hint = _agentSlashHint(root, def.id);
        if (hint && hint.commands.length) log(`  🤖 슬래시: ${hint.commands.slice(0, 8).map(c => c.cmd).join(' ')}${hint.invoke === 'subcommand' ? ' (하위명령)' : ''}`);
      } catch {}
      log('');
    }
    log('## 정책');
    log(`  - 기본 모드: 명령 문자열만 출력 (사용자/메인 에이전트가 명시적으로 실행)`);
    log(`  - \`--execute\` 플래그 시 leerness가 직접 ${ready.length}개 sub-agent 병렬 spawn + multi-signal consensus 자동 합의`);
    log(`     예: leerness agents multi "<task>" --execute  (또는 --execute --json)`);
    log(`  - Leerness의 별도 CLI 위임을 사용하는 경우에만 \`.env\` 또는 \`.leerness/leerness-config.json\`에서 LEERNESS_ENABLE_<CLI>=1/0 설정`);
    log(`  - quota 체크: \`leerness agents quota\``);
    return;
  }
  if (sub === 'dispatch') {
    const task = _taskArg();
    let target = arg('--to', null);
    if (!task) { fail('dispatch "<task>" 또는 --task 필요'); return process.exit(1); }
     
    if (has('--multi') || target === 'all' || target === '*') {
      return agentsCmd(root, 'multi', args, deps);
    }
     
    const roleArg = arg('--role', null);
    const explicitModel = arg('--model', null);
    const explicitTarget = target;
    const roleTaskId = arg('--id', null) || ((roleArg || explicitModel) ? _generatedTaskId('task') : null);
    const pinScope = _modelPin.scopeOfRole(roleArg ? _normalizeRole(roleArg) : null);
    const pinRead = _pinStateFor(roleTaskId, pinScope);
    if (!pinRead.ok) { failJson(has('--json'), pinRead.code, pinRead.error); return; }
    let pinState = pinRead.state;
    if (pinState.pin && !target) target = pinState.pin.provider;
    let roleModel = explicitModel
      || (pinState.pin && (!explicitTarget || explicitTarget === pinState.pin.provider) ? pinState.pin.model : null);
    let rolePersona = '';
    let resolvedRole = null;
    let roleResolutionResult = null;
    if (roleArg) {
      roleResolutionResult = _roleResolution(roleArg, task);
      if (!roleResolutionResult.ok) {
        _failRoleResolution(roleResolutionResult);
        return;
      }
      resolvedRole = roleResolutionResult.resolved;
    }
    if (roleArg && !target) {
      const resolved = resolvedRole;
      if (!resolved) { fail(`역할 미설정: ${_normalizeRole(roleArg)} — leerness roles set ${_normalizeRole(roleArg)} --provider <id> 또는 roles suggest --apply`); return process.exit(1); }
      target = resolved.provider;
      if (!roleModel) roleModel = resolved.model;
      rolePersona = resolved.persona || '';
      if (!has('--json')) {
        log(`🎭 역할 ${_normalizeRole(roleArg)} → ${target}${roleModel ? ' / ' + roleModel : ''}`);
        if (rolePersona) log(`   persona: ${rolePersona}`);
      }
    }
    if (!target) { fail('--to <agent_id> 또는 --role <role> 필요 (leerness agents list 의 id) — 활성 전체 일괄은 `leerness agents multi`'); return process.exit(1); }
    const agentDef = _allProviders(root).find(a => a.id === target);
    if (!agentDef) { fail(`알 수 없는 agent: ${target}`); return process.exit(1); }
     
    const recommendation = _recommendAgent(task);
    const recommended = recommendation.target;
    if (recommended && recommended !== target) {
      if (!has('--json')) log(`💡 추천: 이 작업은 ${recommended}가 더 적합 (${recommendation.reason})`);
    }
    if (explicitModel && !isValidModelIdentifier(explicitModel)) {
      failJson(has('--json'), 'invalid_model_identifier', 'model is not a safe model identifier');
      return;
    }
    if (!pinState.pin && explicitModel) {
      const pin = _modelPin.newPin({ provider: target, model: explicitModel, source: 'cli-arg', request: task, scope: pinScope });
      const written = _ledgerEvent({ event: 'model.pinned', taskId: roleTaskId, pin, executed: false });
      if (!written.ok) { failJson(has('--json'), written.code, written.error); return; }
      const reread = _pinStateFor(roleTaskId, pinScope);
      if (!reread.ok) { failJson(has('--json'), reread.code, reread.error); return; }
      pinState = reread.state;
    }
    const status = _checkAgent(agentDef);
    if (status.status !== 'ready' && pinState.pin) {
      return _pinDecision(_modelPin.decisionPayload(pinState, { provider: target, model: roleModel }, `${target} is not ready (${status.status})`, 'model_pin_unavailable'));
    }
    if (status.status !== 'ready') {
      if (roleArg && resolvedRole) {
        const result = roleResolutionResult || _roleResolution(roleArg, task);
        const audit = result.ok ? _commitRoleResolutionEvent(result, {
          event: 'routing.blocked', task: task.slice(0, 300), role: result.role, tier: result.cls.tier,
          taskId: roleTaskId,
          requestedExecutor: { provider: target, model: roleModel || null },
          reason: status.status, decision: result.resolution.decision, executed: false,
        }) : { ok: false, error: result.error };
        if (has('--json')) {
          log(JSON.stringify({ ok: false, code: 'role_executor_unavailable', taskId: roleTaskId, role: _normalizeRole(roleArg), target, status, resolution: result.ok ? result.resolution : null, auditWritten: audit.ok === true, auditEventId: audit.ok === true ? audit.event.eventId : null, auditError: audit.ok === true ? null : audit.error }, null, 2));
          process.exitCode = 1;
          return;
        }
        fail(`${target} 비활성 (${status.status}). 역할을 유지한 대체 선택지를 표시합니다.`);
        if (result.ok) _renderResolution(result, task, roleTaskId);
        if (!audit.ok) warn(`실행 이력 기록 실패: ${audit.error}`);
        process.exitCode = 1;
        return;
      }
      failJson(has('--json'), 'agent_unavailable', `${target} 비활성 (${status.status}). 환경변수 ${agentDef.envFlag}=1 + CLI 설치 필요.`);
      return;
    }
    let selectedRoleOption = null;
    if (roleArg && roleResolutionResult) {
      const primary = roleResolutionResult.resolution.primary;
      const primarySelected = !!(primary
        && target === primary.provider
        && (!roleModel || roleModel === primary.model));
      const selection = selectFallbackOption(roleResolutionResult.resolution, {
        choice: primarySelected ? 'primary' : 'provider',
        provider: target,
        model: roleModel,
        approvedBy: arg('--approved-by', null),
      });
      if (!selection.ok) {
        const blocked = {
          ok: false,
          code: selection.code,
          error: selection.error,
          role: roleResolutionResult.role,
          target,
          model: roleModel || null,
          resolution: roleResolutionResult.resolution,
        };
        if (has('--json')) log(JSON.stringify(blocked, null, 2));
        else {
          fail(selection.error);
          _renderResolution(roleResolutionResult, task, roleTaskId);
        }
        process.exitCode = 1;
        return;
      }
      selectedRoleOption = selection.option;
      if (selectedRoleOption.executor) {
        target = selectedRoleOption.executor.provider;
        roleModel = selectedRoleOption.executor.model || null;
      }
    }
    if (roleModel && !isValidModelIdentifier(roleModel)) {
      failJson(has('--json'), 'invalid_model_identifier', 'model is not a safe model identifier');
      return;
    }
    let pinApprovalEventId = null;
    if (pinState.pin) {
      const executor = { provider: target, model: roleModel || null };
      if (_DISPATCH_MODEL_UNSUPPORTED.has(target)) {
        return _pinDecision(_modelPin.decisionPayload(pinState, executor, `the ${target} command cannot carry a model id, so the model cannot be guaranteed`, 'model_pin_unsupported_path'));
      }
      const guard = _pinGuard(pinState, executor, { dispatching: true, approvalEventId: _modelPin.unusedApprovalFor(pinState, executor), requestDigest: _modelPin.requestDigest(task) });
      if (!guard.ok) return _pinDecision(guard.payload);
      pinApprovalEventId = guard.approvalEventId;
    }
     
    const writeMode = has('--write');
    const readOnly = has('--readonly') || !writeMode;
     
    if (!has('--json')) {
      log(`# leerness agents dispatch`);
      log(`대상: ${target} (${agentDef.bin})`);
      log(`상태: 🟢 ready, 버전 ${status.version || '?'}`);
      log(`모드: ${writeMode ? '✏ write (파일 수정 가능)' : '🔒 read-only (분석 전용, 안전)'}`);
      log('');
      log(`## 실행 명령 (사용자가 복사해서 실행)`);
      if (roleModel) log(`# 🎭 모델: ${roleModel} (역할 기반 라우팅)`);
      log('');
    }
     
     
     
    const dispatchTask = ((has('--raw') || typeof _harnessBrief !== 'function') ? task : (_harnessBrief() + task))
      + (arg('--role', null) && _normalizeRole(arg('--role', null)) === 'reviewer' ? ' ' + require('./review-feedback-guidance').REVIEW_GUIDANCE : '');
    let preparedCommand;
    const dispatchDefinition = target === agentDef.id
      ? agentDef
      : (_allProviders(root).find(definition => definition.id === target) || null);
    try { preparedCommand = _dispatchCommand(target, dispatchTask, writeMode, roleModel, dispatchDefinition); }
    catch (error) { failJson(has('--json'), (error && error.code) || 'dispatch_command_invalid', (error && error.message) || 'dispatch command could not be prepared'); return; }
    const requestedExecutor = resolvedRole ? normalizeExecutorIdentity({
      provider: resolvedRole.provider,
      model: resolvedRole.model || null,
      modelFamily: resolvedRole.modelFamily || null,
      identitySource: 'role-config',
    }, { allowLegacyProviderIds: true }) : pinState.pin
      ? normalizeExecutorIdentity({ provider: pinState.pin.provider, model: pinState.pin.model, identitySource: 'model-pin' }, { allowLegacyProviderIds: true })
      : null;
    const actualExecutor = selectedRoleOption && selectedRoleOption.executor
      ? normalizeExecutorIdentity({ ...selectedRoleOption.executor, identitySource: 'role-resolution' }, { allowLegacyProviderIds: true })
      : normalizeExecutorIdentity({ provider: target, model: roleModel || null, identitySource: roleArg ? 'role-config' : 'user-declared' }, { allowLegacyProviderIds: true });
    const substituted = !!(requestedExecutor && (requestedExecutor.provider !== actualExecutor.provider || (requestedExecutor.model || null) !== (actualExecutor.model || null)));
    const audit = roleArg && roleResolutionResult
      ? _commitRoleResolutionEvent(roleResolutionResult, {
      event: 'dispatch.prepared',
      taskId: roleTaskId,
      task: task.slice(0, 300),
      role: roleArg ? _normalizeRole(roleArg) : null,
      requestedExecutor,
      actualExecutor,
      substitution: { occurred: substituted, kind: pinApprovalEventId ? 'approved-model-change' : substituted ? 'explicit-provider-or-model' : 'none' },
      mode: writeMode ? 'write' : 'read-only',
      commandPrepared: true,
      ..._pinRecord(pinState, actualExecutor, pinApprovalEventId, task),
          executed: false,
        })
      : _ledgerEvent({
          event: 'dispatch.prepared',
          taskId: roleTaskId,
          task: task.slice(0, 300),
          role: null,
          requestedExecutor: pinState.pin ? requestedExecutor : null,
          actualExecutor,
          substitution: { occurred: substituted, kind: pinApprovalEventId ? 'approved-model-change' : 'none' },
          mode: writeMode ? 'write' : 'read-only',
          commandPrepared: true,
          ..._pinRecord(pinState, actualExecutor, pinApprovalEventId, task),
          executed: false,
        });
    if ((roleArg || pinState.pin || String(audit.code || '').startsWith('model_pin_')) && !audit.ok) {
      failJson(has('--json'), audit.code || 'ledger_write_failed', `역할 실행 명령을 기록하지 못해 준비를 중단했습니다: ${audit.error}`);
      return;
    }
    if (has('--json')) {
      log(JSON.stringify({ ok: true, action: 'dispatch-prepared', taskId: roleTaskId, modelPin: pinState.pin ? { requested: _modelPin.canonical(pinState.pin), approvalEventId: pinApprovalEventId } : null, role: roleArg ? _normalizeRole(roleArg) : null, target, model: roleModel || null, status, mode: writeMode ? 'write' : 'read-only', command: preparedCommand, executed: false, auditWritten: audit.ok === true, auditEventId: audit.ok === true ? audit.event.eventId : null, auditError: audit.ok === true ? null : audit.error }, null, 2));
      return;
    }
    log(preparedCommand);
    if ((roleArg || pinState.pin) && audit.ok) log(`# provenance: task=${roleTaskId} · target=${audit.event.eventId}`);
    if (pinState.pin) log(t(`# 🔒 고정 모델 ${_modelPin.describe(pinState.pin)} — 실패 시 다른 모델로 바꾸지 말고 사용자에게 물으세요`, `# 🔒 pinned model ${_modelPin.describe(pinState.pin)} — on failure ask the user; do not switch models`));
    if (pinApprovalEventId && audit.ok) log(t(`# 승인된 변경 1회분: 실행 기록은 agents record started|completed --task ${roleTaskId} --id <attempt> --dispatch-id ${audit.event.eventId} 로 남기세요`, `# one approved change: record the run with agents record started|completed --task ${roleTaskId} --id <attempt> --dispatch-id ${audit.event.eventId}`));
    if (!audit.ok) warn(`실행 이력 기록 실패: ${audit.error}`);
    if (!has('--raw') && typeof _harnessBrief === 'function') log(`# ℹ harness 위임 브리프 자동 접두 — 원문만 위임하려면 --raw`);
    if (target === 'claude' && writeMode) log(`# ⚠ --dangerously-skip-permissions: 도구 권한 자동 승인 (파일 수정 가능)`);
    if (target === 'codex') { log(`# ℹ codex는 PowerShell 경유 — POSIX /tmp 경로는 C:\\tmp\\로 해석됨`); log(`# ⚠ 비대화형 spawn 시 stdin 을 닫고 실행 — 열린 파이프면 codex 가 'Reading additional input from stdin...' EOF 대기로 hang (1.35.6 실측)`); if (writeMode) log(`# ⚠ --dangerously-bypass-approvals-and-sandbox: sandbox 우회`); }
    if (target === 'agy' && writeMode) log(`# ⚠ --yolo: 워크스페이스 파일 직접 수정 가능`);
    if (target === 'grok' && writeMode) log(`# ⚠ grok --yolo: 자동 승인 (배포판에 따라 플래그 상이 가능)`);
     
    try {
      const hint = _agentSlashHint(root, target);
      if (hint && hint.commands.length) {
        log('');
        log(`## 🤖 ${target} 슬래시 명령`);
        if (hint.invoke === 'subcommand') log(`  ※ 슬래시가 아닌 하위명령: ${hint.commands.map(c => c.cmd).join(' / ')}`);
        else log(`  세션 내 사용 가능: ${hint.commands.slice(0, 10).map(c => c.cmd).join('  ')}`);
        log(`  → 전체/기록: leerness slash-commands ${target} [--record]`);
      }
    } catch {}
    log('');
    log(`## 정책`);
    log(`  - leerness는 외부 CLI를 자동 호출하지 않음 (사용자 명시적 실행)`);
    log(`  - 메인 에이전트(Claude)가 위 명령을 보고 sub-agent로 spawn 가능`);
    log(`  - quota 체크: \`leerness agents quota\``);
    log(`  - 동시 호출 시: \`leerness agents bench "<task>"\``);
    log('');
    log(`## 분배 시 안전 규칙`);
    log(`  - sub-agent 프롬프트에 "당신만 수정할 파일 경로"를 명시 (파일 경로 격리)`);
    log(`  - sub-agent에 "보고 시 \`stat <file>\` 또는 mtime 확인 결과 첨부" 요구 (자기 격리 검증)`);
    log(`  - 사양 사전 정의 (예: TICK_SPEC.md) → \`leerness contract verify\`로 사후 검증`);
    log(`  - 같은 파일 동시 쓰기는 last-writer-wins 위험`);
    return;
  }

  if (sub === 'bench') return (async () => {
     
    const task = _taskArg();
    if (!task) { fail('bench "<task>" 필요'); return process.exit(1); }
    if (arg('--role', null)) {
      failJson(has('--json'), 'role_benchmark_execution_unsupported', 'agents bench uses provider-default models and cannot prove a role/model contract; use agents resolve then dispatch/fallback');
      return;
    }
    const taskId = arg('--id', null);
    const benchPin = _pinStateFor(taskId);
    if (!benchPin.ok) { failJson(has('--json'), benchPin.code, benchPin.error); return; }
    const explicitModel = arg('--model', null) || arg('-m', null);
    const timeoutValue = String(arg('--timeout', '60'));
    if (!/^[1-9][0-9]*$/.test(timeoutValue) || Number(timeoutValue) > 3600) {
      failJson(has('--json'), 'invalid_bench_timeout', 'bench --timeout must be an integer from 1 to 3600 seconds');
      return;
    }
    const timeoutS = Number(timeoutValue);
    const writeMode = has('--write');
    const benchTaskId = taskId || _generatedTaskId('bench');
     
     
     
    const benchProviders = typeof _allProviders === 'function' ? _allProviders(root) : EXTERNAL_AGENTS;
    const enabled = benchProviders.filter(a => process.env[a.envFlag] === '1');
    const only = arg('--only', null);
    if (writeMode && (arg('--to', null) || arg('--provider', null))) {
      failJson(has('--json'), 'bench_selector_unsupported', 'Use --only codex to select the Codex write target.'); return;
    }
    if (only && only !== 'codex') { failJson(has('--json'), 'bench_selector_unsupported', 'The supported single-provider selection is --only codex.'); return; }
    const codexWrite = writeMode && (only === 'codex' || has('--approval-stdin') || benchPin.state.pin?.provider === 'codex' || enabled.some(a => a.id === 'codex'));
    if (!codexWrite && (explicitModel || benchPin.state.pin)) {
      failJson(has('--json'), 'model_pin_unsupported_path', 'This benchmark uses provider defaults and cannot carry a specified model; nothing was run');
      return;
    }
    if (has('--approval-stdin') && !codexWrite) { failJson(has('--json'), 'bench_write_required', 'Approval input is only used for Codex write.'); return; }
    if (codexWrite && (process.env.LEERNESS_ENABLE_CODEX !== '1' || (!only && enabled.some(a => a.id !== 'codex')))) {
      failJson(has('--json'), 'bench_write_provider_selection', 'Enable the built-in Codex provider and select --only codex when other providers are enabled.');
      return;
    }
    // A version check is itself a provider process. The protected path does no discovery by execution.
    const ready = codexWrite ? [{ agent: EXTERNAL_AGENTS.find(a => a.id === 'codex') }]
      : enabled.filter(a => !only || a.id === only).map(a => ({ agent: a, status: _checkAgent(a) })).filter(x => x.status.status === 'ready');
    if (!ready.length) {
      fail('ready CLI 없음 — 별도 CLI 위임이 필요한 경우 .env 또는 .leerness/leerness-config.json에 LEERNESS_ENABLE_X=1 설정 필요');
      return process.exit(1);
    }
    const recordBatch = () => _ledgerEvent({
      event: 'benchmark.batch.started',
      taskId: benchTaskId,
      task: task.slice(0, 300),
      attemptId: `attempt-${crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex')}`,
      role: arg('--role', null) ? _normalizeRole(arg('--role', null)) : null,
      mode: writeMode ? 'write' : 'read-only',
      result: { summary: 'agents bench prepared', targets: ready.map(x => x.agent.id) },
      executed: false,
    });
    let protectedStart;
    const guarded = codexWrite ? require('./agent-bench-codex-write') : null;
    if (codexWrite) {
      try {
        protectedStart = await guarded.start({ root, taskId, task, explicitModel, readPin: _pinStateFor, env: benchHostEnv,
          allowStdin: has('--approval-stdin'), recordBatch, spawn: _spawnPortable });
      } catch (error) {
        failJson(has('--json'), error.code || 'bench_write_refused', error.message);
        return;
      }
    }
    const benchBatchAudit = protectedStart ? protectedStart.batch : recordBatch();
    if (!benchBatchAudit.ok) {
      failJson(has('--json'), benchBatchAudit.code || 'ledger_write_failed', `외부 모델 호출 전 benchmark 원장을 기록하지 못해 중단했습니다: ${benchBatchAudit.error}`);
      return;
    }
    const benchBatchEventId = benchBatchAudit.event.eventId;
    const _recordBenchResult = (agent, entry, executed) => {
      const executor = protectedStart?.executor || { provider: agent.id, model: null, identitySource: 'cli-default-unverified' };
      let attemptError = null;
      if (protectedStart) {
        try { guarded.endAttempt(root, protectedStart, entry, !!executed); }
        catch (error) { attemptError = error.message; }
      }
      const audit = _ledgerEvent({
        event: entry.ok ? 'benchmark.completed' : 'benchmark.failed',
        taskId: benchTaskId,
        parentAttemptId: benchBatchEventId,
        attemptId: `${benchBatchAudit.event.attemptId || benchBatchEventId}:${agent.id}`,
        task: task.slice(0, 300),
        role: arg('--role', null) ? _normalizeRole(arg('--role', null)) : null,
        actualExecutor: normalizeExecutorIdentity(executor),
        ...(protectedStart ? { pinId: protectedStart.scope.pinId, approvalDigest: protectedStart.approvalDigest, sandbox: 'workspace-write' } : {}),
        mode: writeMode ? 'write' : 'read-only',
        status: entry.ok ? 'completed' : 'failed',
        result: {
          summary: entry.ok ? 'agents bench completed' : `agents bench failed: ${entry.error || `exit ${entry.exit}`}`,
          evidence: `elapsedMs=${entry.elapsed}; responseChars=${entry.stdoutChars ?? String(entry.stdout || '').length}; responseBytes=${entry.stdoutBytes ?? 0}; outputComplete=${entry.outputComplete === true}; errorCode=${entry.errorCode || 'none'}; terminationConfirmed=${entry.terminationConfirmed === true}`,
        },
        executed: !!executed,
      });
      return { ...entry, model: executor.model, identitySource: executor.identitySource, auditWritten: audit.ok === true && !attemptError,
        auditEventId: audit.ok === true ? audit.event.eventId : null, auditError: attemptError || (audit.ok ? null : audit.error) };
    };
    log(`# leerness agents bench`);
    log(`task: ${protectedStart ? benchTaskId : task.slice(0, 80) + (task.length > 80 ? '…' : '')}`);
    log(`참여 CLI: ${ready.map(r => r.agent.id).join(', ')} (${ready.length}개)`);
    log(`타임아웃: ${timeoutS}s/CLI · 모드: ${writeMode ? 'write' : 'read-only'}`);
    log('');
    log('병렬 호출 중... (병렬 fork 후 wait)');
    log('');
    const results = [];
    const promises = ready.map(({ agent }) => new Promise((resolve) => {
      const t0 = Date.now();
      const spec = protectedStart ? { input: task } : _benchLaunchSpec(agent, task, writeMode);
      if (spec.unsupported) {
        results.push(_recordBenchResult(agent, { id: agent.id, exit: null, elapsed: 0, stdout: '', stderrLen: 0, error: spec.unsupported, ok: false }, false));
        resolve();
        return;
      }
       
       
      let r;
      try {
        r = protectedStart ? protectedStart.child : _spawnPortable(spec.file, spec.args, { stdio: [spec.stdin, 'pipe', 'pipe'] });
      } catch (err) {
        results.push(_recordBenchResult(agent, { id: agent.id, exit: -1, elapsed: Date.now() - t0, stdout: '', stderrLen: 0, error: err.message, ok: false }, false));
        resolve();
        return;
      }
      let stream = '';
      const stopWithoutTask = protectedStart?.lockReleaseFailed;
      const consume = spec.input === undefined ? {} : { input: Buffer.from(stopWithoutTask ? '' : spec.input, 'utf8') };
      if (agent.id === 'agy') consume.onText = (name, text) => { if (name === 'stdout') stream += text; };
      collectBenchProcess(r, { timeoutMs: stopWithoutTask ? 1 : timeoutS * 1000, ...consume }).then(entry => {
        if (stopWithoutTask) {
          entry.ok = false; entry.errorCode = 'bench_write_lock_release_failed';
          entry.error = 'A write guard lock could not be released after launch. The task was withheld.';
        }
        if (agent.id === 'agy' && entry.ok) {
          try { entry.stdout = require('./agy-input').response(stream).slice(-4096); }
          catch { entry.ok = false; entry.stdout = ''; entry.errorCode = 'response_format_invalid'; entry.error = 'Invalid agy stream result.'; }
        }
         
        results.push(_recordBenchResult(agent, { id: agent.id, ...entry, elapsed: Date.now() - t0 }, entry.executed));
        resolve();
      });
    }));
    return Promise.all(promises).then(() => {
      const auditFailures = results.filter(r => !r.auditWritten);
      if (has('--json')) {
        log(JSON.stringify({ task, results, provenance: { taskId: benchTaskId, batchEventId: benchBatchEventId, complete: !!benchTaskId && auditFailures.length === 0, failedWrites: auditFailures.map(r => ({ agent: r.id, error: r.auditError })) } }, null, 2));
        if (auditFailures.length || results.some(r => !r.ok)) process.exitCode = 1;
        return results;
      }
      log(`| CLI | 시간 | exit | 응답 길이 | 마지막 라인 |`);
      log(`|---|---:|---:|---:|---|`);
       
      results.sort((a, b) => a.elapsed - b.elapsed);
      for (const r of results) {
        const respLen = r.stdoutChars ?? (r.stdout || '').length;
        const last = (r.stdout || '').split('\n').pop().slice(0, 50);
        log(`| ${r.id} | ${r.elapsed}ms | ${r.exit} | ${respLen} | ${(r.error || last).replace(/\|/g, '\\|')} |`);
      }
      log('');
      const okCount = results.filter(r => r.ok).length;
      log(`결과: ${okCount}/${results.length} 성공`);
      const fastest = results.filter(r => r.ok).sort((a, b) => a.elapsed - b.elapsed)[0];
      if (fastest) log(`🏆 가장 빠름: ${fastest.id} (${fastest.elapsed}ms)`);
      if (auditFailures.length) {
        warn(`benchmark provenance 기록 실패 ${auditFailures.length}건 — 결과를 완료 증거로 사용하지 마세요.`);
        process.exitCode = 1;
      }
      if (results.some(r => !r.ok)) process.exitCode = 1;
      return results;
    });
  })();

  if (sub === 'quota') {
     
     
     
     
     
    const availabilityState = readAvailabilityObservations(root, 2000);
    if (availabilityState.ok === false || availabilityState.partial) {
      failJson(has('--json'), availabilityState.code || 'availability_history_partial', availabilityState.error || 'availability observation history is incomplete');
      return;
    }
    const providers = _allProviders(root);
    const userIds = new Set(_readUserProviders(root).map(u => canonicalLegacyProviderIdentity(u && u.id)).filter(Boolean));
    const attemptedAuthChecks = [];
    const attemptedVersionChecks = [];
    const presenceOnlyChecks = [];
    const limitationCodes = [
      'local_prerequisites_only',
      'authentication_is_not_model_entitlement',
      'exact_capacity_requires_verified_official_adapter',
      'recorded_availability_is_not_official_capacity',
      'disabled_providers_presence_only',
      'credential_values_not_passed_to_probe_commands',
    ];
    const humanLimitations = [
      t(
        'CLI 설치·활성 상태와 등록된 안전한 인증 확인만 관측합니다.',
        'Only CLI installation, enablement, and registered safe authentication checks are observed.',
      ),
      t(
        '인증 성공은 특정 모델 호출 권한이나 잔여량을 증명하지 않습니다.',
        'Successful authentication does not prove model entitlement or remaining capacity.',
      ),
      t(
        '정확한 잔여량은 공급자가 공식 비대화형 계약을 제공하고 별도 어댑터가 검증된 경우에만 수치화할 수 있습니다.',
        'Exact remaining capacity can be reported only when a provider exposes an official non-interactive contract and a dedicated adapter is verified.',
      ),
      t(
        'availability 명령으로 기록한 상태는 실행 이력이며 공급자가 검증한 잔여량이 아닙니다.',
        'States recorded through the availability command are execution history, not provider-verified remaining capacity.',
      ),
    ];
    const results = providers.map((agent) => {
      const providerEnabled = !!(agent && agent.envFlag && process.env[agent.envFlag] === '1');
      const base = _checkAgent(agent, {
        auth: providerEnabled,
        executeVersion: providerEnabled,
        cwd: root,
      });
      const source = userIds.has(agent.id) ? 'user' : 'builtin';
      const authCheckAttempted = !!base.authSource;
      if (authCheckAttempted) attemptedAuthChecks.push(agent.id);
      if (base.versionCheckAttempted) attemptedVersionChecks.push(agent.id);
      if (base.presenceCheckOnly) presenceOnlyChecks.push(agent.id);
      const providerIdentity = canonicalProviderIdentity(agent.id);
      const providerObservations = availabilityState.observations
        .filter(observation => canonicalProviderIdentity(observation.provider) === providerIdentity)
        .slice()
        .sort((a, b) => Number(a.ledgerOrdinal || 0) - Number(b.ledgerOrdinal || 0));
      const availabilityObservations = providerObservations
        .map(observation => ({
          model: observation.model || null,
          quota: observation.quota || null,
          rateLimited: observation.rateLimited == null ? null : observation.rateLimited === true,
          retryAfter: observation.retryAfter || null,
          reason: observation.reason || null,
          observedAt: observation.observedAt || observation.at || null,
          expiresAt: observation.expiresAt || null,
        }));
       
       
       
      const observedScopes = [...new Set(providerObservations.map(observation => observation.model || null))];
      const effectiveScopes = observedScopes.map(model => {
        const effective = availabilityExtrasForCandidate(availabilityState, { provider: agent.id, model });
        return {
          model,
          quota: effective.quota == null ? null : effective.quota,
          rateLimited: effective.rateLimited == null ? null : effective.rateLimited === true,
        };
      });
      const observedQuotaStates = new Set(effectiveScopes.map(observation => observation.quota).filter(Boolean));
      const quotaState = observedQuotaStates.size > 1
        ? 'observed-mixed'
        : observedQuotaStates.has('exhausted')
          ? 'observed-exhausted'
          : observedQuotaStates.has('available')
            ? 'observed-available'
            : 'not-observed';

      const effectiveAvailability = normalizeAvailability(
        agent,
        base,
        availabilityExtrasForCandidate(availabilityState, { provider: agent.id, model: null }),
      );
      let routingEligibility;
      let routingReason;
      let hintCode;
      if (!effectiveAvailability.installed) {
        routingEligibility = 'blocked';
        routingReason = 'cli_unavailable';
        hintCode = 'install_cli';
      } else if (!effectiveAvailability.enabled) {
        routingEligibility = 'blocked';
        routingReason = 'provider_disabled';
        hintCode = 'enable_provider';
      } else if (!effectiveAvailability.eligible) {
        routingEligibility = 'blocked';
        routingReason = (effectiveAvailability.blockingReasons[0] || 'availability_blocked').replace(/-/g, '_');
        hintCode = routingReason === 'not_authenticated' ? 'restore_authentication' : 'restore_provider_availability';
      } else if (effectiveAvailability.authenticated === 'ok') {
        routingEligibility = 'eligible';
        routingReason = 'local_prerequisites_met';
        hintCode = 'authentication_only';
      } else {
        routingEligibility = 'unverified';
        routingReason = 'authentication_not_observed';
        hintCode = 'official_adapter_unavailable';
      }

      return {
        id: agent.id,
        source,
        bin: agent.bin,
        status: base.status,
        installed: !!base.installed,
        enabled: !!base.enabled,
        version: base.version || null,
        versionCheckAttempted: !!base.versionCheckAttempted,
        versionCheckState: base.versionCheckAttempted
          ? (base.versionCheckSucceeded ? 'ok' : 'failed')
          : 'not-attempted',
        presenceCheckOnly: !!base.presenceCheckOnly,
        auth: base.auth || 'unknown',
        authCheckAttempted,
        authEvidencePresent: !!base.authEvidence,
        authSource: base.authSource || null,
        routingEligibility,
        routingReason,
        modelCallability: 'not-observed',
         
        callability: 'unknown',
        callabilityReason: 'live_model_call_not_performed',
         
         
        quota: quotaState === 'not-observed' ? 'unknown' : quotaState,
        quotaState,
        verifiedRemainingAmount: null,
        remaining: null,
        unit: null,
        resetAt: null,
        quotaSource: null,
        availabilityObservations,
         
        observed: availabilityObservations,
         
        hint: base.status === 'not-installed' ? `${agent.bin} CLI 미설치`
          : base.status === 'disabled' ? `${agent.envFlag}=1 필요`
            : hintCode,
        hintCode,
        raw: null,
      };
    });
    const policy = {
      projectEnvironmentMayBeLoaded: true,
      credentialValuesIncludedInOutput: false,
      credentialValuesPersistedByCommand: false,
      credentialValuesInspectedForCapacity: false,
      credentialValuesPassedToProbeCommands: false,
      providerCredentialStoresReadDirectly: false,
      providerCliMayReadOwnCredentialStore: attemptedAuthChecks.length > 0 || attemptedVersionChecks.length > 0,
      providerCliMayReadEnvironmentCredentials: false,
      disabledProviderCommandsExecuted: false,
      registeredSafeAuthChecksAttempted: attemptedAuthChecks,
      versionChecksAttempted: attemptedVersionChecks,
      presenceOnlyChecks,
      browserSessionReuse: false,
      guiScraping: false,
      liveModelCalls: false,
      capacityValuesRequireOfficialContract: true,
      recordedAvailabilityTreatedAsOfficialCapacity: false,
      speculativeCapacityClaims: false,
    };
    if (has('--json')) {
      const note = '설치·활성·일부 인증은 확인할 수 있지만, 모델 권한·남은 토큰/크레딧·과금 권한은 공통적으로 검증하지 않습니다. observed-*는 provider 수치 조회가 아니라 append-only 관측 기록입니다.';
      log(JSON.stringify({
        schemaVersion: 2,
        observation: 'provider-capacity',
        quota: results,
        availabilityObservationState: {
          activeCount: availabilityState.activeCount,
          partial: availabilityState.partial,
          truncated: availabilityState.truncated,
        },
        policy,
        limitations: limitationCodes,
        note,
      }, null, 2));
      return;
    }
    log(t(`# 외부 AI 공급자 상태 관측 (Leerness v${VERSION})`, `# External AI provider status observation (Leerness v${VERSION})`));
    log('');
    log(t(
      '| Provider | 출처 | 설치/활성 | 인증 | 로컬 라우팅 | 모델 호출 | 잔여량 |',
      '| Provider | source | installed/enabled | auth | local routing | model call | remaining |',
    ));
    log('|---|---|---|---|---|---|---|');
    for (const q of results) {
      const installation = `${q.installed ? 'yes' : 'no'}/${q.enabled ? 'yes' : 'no'}`;
      log(`| ${q.id} | ${q.source} | ${installation} | ${q.auth} | ${q.routingEligibility} | ${q.modelCallability} | ${q.quotaState} |`);
    }
    log('');
    log(t('## 관측 경계', '## Observation boundary'));
    for (const line of humanLimitations) log(`  - ${line}`);
    log(t(
      '  - 프로젝트 .env는 활성화 설정을 적용하기 위해 로드될 수 있지만, 자격증명 값은 출력·저장하거나 잔여량 계산에 사용하지 않습니다.',
      '  - The project .env may be loaded to apply enablement settings, but credential values are not emitted, persisted, or used to calculate capacity.',
    ));
    log(t(
      attemptedAuthChecks.length
        ? `  - 등록된 안전한 인증 확인을 실행한 공급자 CLI(${attemptedAuthChecks.join(', ')})는 자체 자격증명 저장소를 읽을 수 있습니다. Leerness는 해당 저장소를 직접 읽지 않습니다.`
        : '  - 이번 실행에서는 공급자 인증 확인 명령을 실행하지 않았습니다.',
      attemptedAuthChecks.length
        ? `  - Provider CLIs used for registered safe authentication checks (${attemptedAuthChecks.join(', ')}) may read their own credential stores. Leerness does not read those stores directly.`
        : '  - No provider authentication check command was executed in this run.',
    ));
    log(t(
      '  - 브라우저 세션·GUI를 읽지 않았고 실제 모델 호출도 하지 않았습니다.',
      '  - Browser sessions and GUIs were not read, and no live model call was made.',
    ));
    log(t(
      '  - 비활성 공급자는 실행하지 않고 PATH 상 존재 여부만 확인하며, 모든 공급자 프로브에서 프로젝트 자격증명 환경변수를 제거합니다.',
      '  - Disabled providers are not executed; only PATH presence is checked, and project credential environment variables are removed from every provider probe.',
    ));
    return;
  }
  fail('사용법: leerness agents list|check|quota|availability|resolve|fallback|record|history|dispatch|multi|bench|recommend [--write] "<task>" [--to <id>]');
  return process.exit(1);
}

module.exports = { agentsCmd, _benchLaunchSpec, _parseAgentPositional, _findAgentAction, _singletonFlagIssue };
