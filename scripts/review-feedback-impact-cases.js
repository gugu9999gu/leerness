'use strict';
require('./temp-cleanup').trackTemp(module);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function register({ test, C, F, L, contract, staged, stagedFixture, stagedRound, round, second,
  fixture, issue, resolve, reject, command, bytes, hash, arena }) {
  const impactId = 'operational-impact';
  const controlId = 'normal-input-control';
  const check = (criterionId, status, evidence) => ({ criterionId, status, evidence: [evidence] });
  const fresh = () => fs.mkdtempSync(path.join(arena, 'availability-'));
  const scope = 'Registered and printed names match. A supported order can be issued without changing or splitting it.';
  const c = { ...contract(), scope, maxRounds: 4, criteria: [
    { id: 'parity', outcome: 'Printed and registered names are identical.' },
    { id: impactId, outcome: 'Multi-item orders can be issued. Staff cannot rename stock or split the order.' },
  ] };
  const f02 = { ...issue('F02'), criterionId: 'parity', issue: 'The displayed and registered names may differ.',
    whyItFails: 'A field boundary affects the registered label.', requiredOutcome: 'Refuse an unsupported value at registration.',
    acceptanceCriteria: [
      { id: 'impact-refusal', outcome: 'Identify refused input and its effect. Staff cannot split real orders.' },
      { id: controlId, outcome: 'A supported many-item order issues one label with identical printed and registered text.' },
    ] };
  const base = { ...round(c), findings: [f02], criteriaResults: [
    check('parity', 'failed', 'baseline label comparison'), check(impactId, 'passed', 'normal-input-control: baseline many-item issuance'),
  ] };
  const manyItems = Array.from({ length: 25 }, (_, i) => 'Item ' + (i + 1)).join(', ');
  const source = 'Shipping: ' + manyItems;
  function issueLabel(input, rejectLong) {
    if (rejectLong && input.length > 120) return [];
    const label = input.slice(0, 120);
    return [{ printed: label, registered: label }];
  }

  test('operational impact: new contracts and raw ledger starts require a workflow assessment', () => {
    for (const value of [contract(), staged()]) {
      const root = fresh(), old = { ...value, criteria: value.criteria.filter(x => x.id !== impactId) };
      const result = command(root, ['start', '--stdin', '--json'], old);
      assert.equal(result.status, 2); assert.equal(JSON.parse(result.stdout).error.code, 'feedback_operational_impact_required');
      reject(() => L.appendExecutionEvent(root, { event: C.START, taskId: old.taskId, feedbackContract: old }), 'feedback_operational_impact_required');
      assert.equal(F.start(root, value).status, 'open');
    }
  });
  test('operational impact: a previously frozen contract keeps its digest and remains reviewable', () => {
    const old = require('./review-feedback-legacy')(), root = fresh();
    const legacy = { ...contract(), criteria: contract().criteria.filter(x => x.id !== impactId) };
    for (const attemptId of ['impl-1', 'impl-2']) old.ledger.appendExecutionEvent(root, { event: 'execution.completed',
      taskId: legacy.taskId, attemptId, actualExecutor: { provider: 'worker', model: 'fixture' }, executed: true, evidenceRefs: ['fixture'] });
    old.feedback.start(root, legacy);
    const before = bytes(root);
    assert.equal(F.start(root, legacy).contractDigest, C.digest(legacy));
    assert.deepEqual(bytes(root), before);
    const historical = round(legacy);
    historical.criteriaResults = historical.criteriaResults.filter(x => x.criterionId !== impactId);
    historical.findings[0].acceptanceCriteria = [{ id: 'old-check', outcome: 'Existing frozen check' }];
    old.feedback.submit(root, historical);
    const next = second(legacy);
    next.criteriaResults = next.criteriaResults.filter(x => x.criterionId !== impactId);
    next.resolutions[0].checks = [check('old-check', 'passed', 'unchanged frozen check was exercised')];
    assert.equal(F.submit(root, next).status, 'PASS');
    assert.equal(old.feedback.show(root, legacy.reviewId).status, 'PASS');
  });
  test('operational impact: a legacy criterion with the same name keeps its frozen evidence format', () => {
    const legacy = require('./review-feedback-legacy')(), frozen = contract();
    const passed = { ...round(frozen), verdict: 'PASS', findings: [],
      criteriaResults: frozen.criteria.map(c => check(c.id, 'passed', 'tests/orders: supported order completed')) };
    const oldRoot = fresh();
    legacy.ledger.appendExecutionEvent(oldRoot, { event: 'execution.completed', taskId: frozen.taskId, attemptId: passed.implementationAttemptId,
      actualExecutor: { provider: 'worker', model: 'fixture' }, executed: true, evidenceRefs: ['synthetic implementation'] });
    legacy.feedback.start(oldRoot, frozen);
    const before = bytes(oldRoot);
    assert.equal(F.start(oldRoot, frozen).contractDigest, C.digest(frozen));
    assert.deepEqual(bytes(oldRoot), before);
    const result = command(oldRoot, ['submit', '--stdin', '--json'], passed);
    assert.equal(result.status, 0, result.stdout || result.stderr);
    assert.equal(legacy.feedback.show(oldRoot, frozen.reviewId).status, 'PASS');

    const newRoot = fixture(frozen);
    const prior = bytes(newRoot);
    reject(() => F.submit(newRoot, passed), 'feedback_operational_evidence_required');
    assert.deepEqual(bytes(newRoot), prior);
  });
  test('operational impact: every finding declares its effect and every refusal needs a normal-input control', () => {
    const root = fixture(c), before = bytes(root);
    for (const [checks, code] of [
      [[{ id: 'boundary', outcome: '121 characters issues zero labels' }], 'feedback_finding_impact_required'],
      [[...f02.acceptanceCriteria, { id: 'impact-preserved', outcome: 'Contradictory effect' }], 'feedback_finding_impact_required'],
      [[f02.acceptanceCriteria[0]], 'feedback_normal_input_control_required'],
    ]) {
      const r = { ...base, findings: [{ ...f02, acceptanceCriteria: checks }] };
      reject(() => F.submit(root, r), code);
      reject(() => L.appendExecutionEvent(root, { event: C.SUBMIT, taskId: c.taskId, feedbackRound: r }), code);
    }
    assert.deepEqual(bytes(root), before);
  });
  test('operational impact: an unsupported PASS from an older writer stays in history without approving the review', () => {
    const legacy = require('./review-feedback-legacy')(), frozen = contract(), root = fixture(frozen);
    const unsupported = { ...round(frozen), verdict: 'PASS', findings: [],
      criteriaResults: frozen.criteria.map(c => check(c.id, 'passed', 'only the short boundary case was exercised')) };
    assert.equal(legacy.feedback.submit(root, unsupported).status, 'PASS');
    const before = bytes(root);
    const lookup = command(root, ['show', frozen.reviewId, '--json']);
    assert.equal(lookup.status, 2);
    assert.equal(JSON.parse(lookup.stdout).error.kind, 'tool-error');
    assert.equal(JSON.parse(lookup.stdout).error.code, 'feedback_operational_evidence_required');
    reject(() => F.submit(root, unsupported), 'feedback_operational_evidence_required');
    assert.equal(F.project(L.readExecutionEvents(root).events).states.has(frozen.reviewId), false);
    assert.deepEqual(bytes(root), before);

    const other = { ...frozen, reviewId: 'unrelated-review', taskId: 'T-other' };
    F.start(root, other);
    L.appendExecutionEvent(root, { event: 'execution.completed', taskId: other.taskId, attemptId: 'other-implementation',
      actualExecutor: { provider: 'worker', model: 'fixture' }, executed: true, evidenceRefs: ['synthetic implementation'] });
    const verified = { ...round(other), implementationAttemptId: 'other-implementation', verdict: 'PASS', findings: [],
      criteriaResults: other.criteria.map(c => check(c.id, 'passed', 'normal-input-control: supported multi-item order completed')) };
    assert.equal(F.submit(root, verified).status, 'PASS');
    assert.equal(F.show(root, other.reviewId).status, 'PASS');
  });
  test('operational impact: a declared integrity and availability conflict stops even a staged review for an owner decision', () => {
    const sc = staged(), root = stagedFixture(sc);
    const conflict = { ...issue('F02'), acceptanceCriteria: [
      { id: 'impact-conflict', outcome: 'The required refusal stops a normal order. No split or renaming is possible.' },
      { id: controlId, outcome: 'Representative authorized workflow still completes.' }] };
    const first = stagedRound({ contract: sc, stageId: 'first', roundId: 'r1', session: 'reviewer-1', verdict: 'FAIL', findings: [conflict] });
    reject(() => F.submit(root, first), 'feedback_operational_decision_required');
    first.verdict = 'NEEDS_DECISION';
    reject(() => F.submit(root, first), 'feedback_operational_decision_required');
    first.criteriaResults.find(x => x.criterionId === impactId).status = 'unverified';
    const s = F.submit(root, first);
    assert.equal(s.outcome, 'decision-pending'); assert.equal(s.currentStageId, 'first');
    assert.equal(s.goRequirements.automaticRevisionAllowed, false);
    assert.ok(s.goRequirements.decisions.some(x => x.code === 'operational-impact-conflict'));
    assert.ok(s.nextResumeTemplate); assert.equal(s.nextRoundTemplate, null);
    const old = require('./review-feedback-legacy')();
    assert.equal(old.feedback.show(root, sc.reviewId).status, 'NEEDS_DECISION');
    for (const lang of ['ko', 'en']) {
      const human = command(root, ['show', sc.reviewId, '--language', lang]);
      assert.equal(human.status, 1); assert.match(human.stdout, /\[OPERATIONAL_IMPACT\].*no split/i);
    }
  });
  test('operational impact: 121 chars and zero labels cannot close F02; owner decision and a successful many-item control can', () => {
    assert.equal(issueLabel('A'.repeat(120), true).length, 1);
    assert.equal(issueLabel('A'.repeat(121), true).length, 0);
    assert.ok(source.length > 120);
    const blocked = issueLabel(source, true);
    assert.equal(blocked.length, 0);
    const root = fixture(c);
    F.submit(root, base);
    const guarded = { ...second(c), verdict: 'PASS', resolutions: [{ issueId: 'F02', status: 'resolved',
      evidence: ['Boundary only'], checks: [check('impact-refusal', 'passed', '121 characters issued zero labels')] }],
      criteriaResults: [check('parity', 'passed', 'short label matches'), check(impactId, 'passed', 'boundary only')] };
    const before = bytes(root);
    reject(() => F.submit(root, guarded), 'feedback_operational_evidence_required');
    guarded.criteriaResults[1].evidence = ['no-rejection-path: no outgoing carrier call at 121'];
    reject(() => F.submit(root, guarded), 'feedback_operational_evidence_required');
    guarded.criteriaResults[1].evidence = ['normal-input-control: short order succeeds'];
    reject(() => F.submit(root, guarded), 'feedback_coverage_missing');
    guarded.resolutions[0].checks.push(check(controlId, 'failed', 'supported many-item order issued ' + blocked.length + ' labels'));
    reject(() => F.submit(root, guarded), 'feedback_resolution_inconsistent');
    assert.deepEqual(bytes(root), before);
    guarded.verdict = 'NEEDS_DECISION';
    guarded.resolutions[0].status = 'disputed';
    guarded.criteriaResults[1] = check(impactId, 'unverified', 'Many-item issuance measured zero. Owner has not selected how to satisfy both outcomes.');
    const paused = F.submit(root, guarded);
    assert.ok(paused.stopReasons.includes('disputed-issue')); assert.equal(paused.outcome, 'decision-pending');
    assert.equal(paused.goRequirements.automaticRevisionAllowed, false);
    const allowed = F.resume(root, { ...paused.nextResumeTemplate, decisionId: 'owner-choice', decisionSource: 'fixture owner approved a shared display string',
      evidence: ['synthetic decision for this test'] });
    assert.equal(allowed.decision, 'NO GO');
    const labels = issueLabel(source, false);
    assert.equal(labels.length, 1); assert.equal(labels[0].registered, labels[0].printed); assert.equal(labels[0].registered.length, 120);
    L.appendExecutionEvent(root, { event: 'execution.completed', taskId: c.taskId, attemptId: 'impl-3',
      actualExecutor: { provider: 'worker', model: 'fixture' }, executed: true, evidenceRefs: ['synthetic corrected implementation'] });
    const done = { ...guarded, roundId: 'round-3', expectedRound: 2, implementationAttemptId: 'impl-3', sourceRevision: hash('c'), verdict: 'PASS',
      resolutions: [{ issueId: 'F02', status: 'resolved', evidence: ['owner choice and actual synthetic issuance'], checks: [
        check('impact-refusal', 'passed', 'unsupported registration value never sent; the supported workflow completed'),
        check(controlId, 'passed', 'one label issued; printed and registered strings match')] }],
      criteriaResults: [check('parity', 'passed', 'printed and registered strings match'), check(impactId, 'passed', 'normal-input-control: many-item order completed')] };
    reject(() => F.submit(root, { ...done, expectedRound: 1 }), 'feedback_stale_round');
    assert.equal(F.submit(root, done).status, 'PASS');
  });
  test('operational impact: genuine authorization denials and unrelated suggestions retain their outcomes', () => {
    const root = fixture(); F.submit(root, round());
    const optional = { ...issue('wording', 'non-blocking'), requiredOutcome: 'Clarify the explanatory copy.',
      acceptanceCriteria: [{ id: 'impact-preserved', outcome: 'Only help text changes. No workflow is rejected.' }] };
    assert.equal(F.submit(root, { ...second(), findings: [optional], resolutions: [resolve()] }).status, 'PASS');
  });
  test('operational impact: closure checks the actual diff even when F02 originally required a length check only', () => {
    const root = fixture(c);
    const initial = { ...f02, requiredOutcome: 'Check the original value against the field limit.',
      acceptanceCriteria: [{ id: 'impact-preserved', outcome: 'Measure the original value. The operation still runs.' }] };
    F.submit(root, { ...base, findings: [initial] });
    const closure = { ...second(c), criteriaResults: [check('parity', 'passed', 'short label matches'),
      check(impactId, 'passed', '121 characters produces zero labels')], resolutions: [{ issueId: 'F02', status: 'resolved',
      evidence: ['raw length check'], checks: [check('impact-preserved', 'passed', '121 rejected')] }] };
    reject(() => F.submit(root, closure), 'feedback_operational_evidence_required');
    assert.equal(issueLabel(source, true).length, 0);
    closure.verdict = 'NEEDS_DECISION';
    closure.resolutions[0].status = 'disputed';
    closure.resolutions[0].checks = [check('impact-preserved', 'failed', 'New rejection prevents supported many-item issuance')];
    closure.criteriaResults[1] = check(impactId, 'unverified', 'Operator cannot split orders; owner policy pending');
    assert.equal(F.submit(root, closure).outcome, 'decision-pending');
  });
  test('operational impact: a source-based non-applicability reason can close an unaffected workflow', () => {
    const root = fixture(c);
    const r = { ...base, verdict: 'PASS', findings: [], criteriaResults: [check('parity', 'passed', 'formatter snapshot'),
      check(impactId, 'passed', 'no-rejection-path: the diff corrects a help string and contains no workflow changes')] };
    assert.equal(F.submit(root, r).status, 'PASS');
  });
};
