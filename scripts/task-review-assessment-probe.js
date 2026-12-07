'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const C = require('../lib/task-review-assessment');

function sample() {
  const manifest = {
    taskId: 'T-0384', baselineCommit: 'a'.repeat(40),
    scopePaths: ['lib/', 'scripts/task-review-assessment-probe.js', 'docs/task-review-operations.md'],
    excludedPaths: ['lib/secrets.js'],
    criteria: [{ id: 'AC-1', outcome: 'Focused regression passes.' },
      { id: 'AC-2', outcome: 'A fresh reviewer has no earlier verdicts.' }],
    reviewMode: 'hybrid', risk: 'normal'
  };
  return { schema: C.SCHEMA, manifest, observation: {
    frozenDigest: C.scopeDigest(manifest), headCommit: 'b'.repeat(40),
    changedPaths: ['lib/task-review-assessment.js', 'docs/task-review-operations.md'],
    criteriaResults: [{ id: 'AC-1', status: 'passed', evidence: ['test:focused'] },
      { id: 'AC-2', status: 'passed', evidence: ['packet:independent'] }],
    checks: [{ id: 'focused', status: 'passed', evidence: ['run:1'] }],
    review: { stageA: 'PASS', stageB: 'PASS' }, unresolvedBlockers: 0,
    metrics: { elapsedHours: 5, checkpoints: 1, noProgress: 0, repeatFailures: 0, reviewRounds: 2, executedValidationMs: 1000 },
    runs: [{ id: 'run-1', kind: 'test', sourceRevision: 'change-1', status: 'passed', durationMs: 1000, costUsd: null, reusedFrom: null }]
  } };
}
function rejected(run, code) { assert.throws(run, error => error instanceof C.TaskReviewInputError && error.code === code); }
test('frozen scope and evidence yield a candidate, never completion', () => {
  const r = C.assessTaskReview(sample());
  assert.equal(r.scope.state, 'locked'); assert.equal(r.completion.state, 'candidate');
  assert.equal(r.effects.taskCompleted, false); assert.equal(r.effects.reviewApproved, false);
  assert.equal(r.sourceTrust, 'caller-supplied');
});
test('scope checksum mismatch is not a valid lock', () => {
  const s = sample(); s.manifest.criteria[0].outcome = 'changed acceptance';
  assert.deepEqual(C.assessTaskReview(s).scope.reasons, ['frozen-scope-mismatch']);
});
test('unknown path and excluded path require change decision', () => {
  const s = sample(); s.observation.changedPaths.push('other/file.js', 'lib/secrets.js');
  const r = C.assessTaskReview(s);
  assert.deepEqual(r.scope.outOfScope, ['other/file.js', 'lib/secrets.js']);
  assert.equal(r.bottleneck.splitSuggested, true); assert.equal(r.completion.state, 'blocked');
});
test('missing or unverified criteria cannot be called done', () => {
  const s = sample(); s.observation.criteriaResults.pop();
  assert.deepEqual(C.assessTaskReview(s).completion.missingCriteria, ['AC-2']);
  s.observation.criteriaResults[0].evidence = [];
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
});
test('an interrupted comparison keeps the local run and leaves the required live result open', () => {
  const s = sample();
  s.manifest.criteria[0].outcome = 'Local queue replay preserves pending jobs.';
  s.manifest.criteria[1].outcome = 'Independent read-only comparison matches the expected count.';
  s.observation.frozenDigest = C.scopeDigest(s.manifest);
  const replay = { id: 'AC-1', status: 'passed', evidence: ['local-replay/run-1'] };
  s.observation.criteriaResults = [replay, { id: 'AC-2', status: 'unverified', evidence: [] }];
  const pending = C.assessTaskReview(s);
  assert.equal(pending.completion.state, 'blocked');
  assert.ok(pending.completion.reasons.includes('criteria-not-verified'));
  assert.equal(pending.effects.reviewApproved, false);

  s.observation.criteriaResults[1] = { id: 'AC-2', status: 'passed', evidence: ['live-comparison/run-2'] };
  assert.equal(C.assessTaskReview(s).completion.state, 'candidate');
  assert.deepEqual(s.observation.criteriaResults[0], { id: 'AC-1', status: 'passed', evidence: ['local-replay/run-1'] });
});
test('unknown extra criterion is a blocker rather than silently ignored', () => {
  const s = sample(); s.observation.criteriaResults.push({ id: 'AC-3', status: 'passed', evidence: ['claim'] });
  assert.deepEqual(C.assessTaskReview(s).completion.unknownCriteria, ['AC-3']);
});
test('test failures and no evidence block completion', () => {
  const s = sample(); s.observation.checks[0].status = 'failed';
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
  s.observation.checks[0].status = 'passed'; s.observation.checks[0].evidence = [];
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
});
test('hybrid review requires both stages; optional self review is not independence', () => {
  const s = sample(); s.observation.review.stageB = 'not-run';
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
  s.manifest.reviewMode = 'optional'; s.observation.frozenDigest = C.scopeDigest(s.manifest);
  assert.equal(C.assessTaskReview(s).completion.state, 'candidate');
});
test('unresolved blockers remain blockers despite passing review', () => {
  const s = sample(); s.observation.unresolvedBlockers = 1;
  assert.ok(C.assessTaskReview(s).completion.reasons.includes('unresolved-blockers'));
});
test('a repeated stall suggests splitting but never does it', () => {
  const s = sample(); s.observation.metrics.noProgress = 2;
  const r = C.assessTaskReview(s);
  assert.ok(r.bottleneck.triggers.includes('noProgress'));
  assert.equal(r.bottleneck.splitSuggested, true);
  assert.equal(r.effects.filesWritten, false);
});
test('unknown timing is not zero or a completed measurement', () => {
  const s = sample(); for (const k of Object.keys(s.observation.metrics)) s.observation.metrics[k] = null;
  s.observation.runs[0].durationMs = null;
  const r = C.assessTaskReview(s);
  assert.equal(r.bottleneck.state, 'insufficient-data');
  assert.equal(r.validationCost.unmeasuredExecutedRuns, 1);
});
test('cost counts only execution; reuse is not fresh execution', () => {
  const s = sample(); s.observation.runs.push({
    id: 'run-2', kind: 'test', sourceRevision: 'change-1', status: 'passed',
    durationMs: 1000, costUsd: 0.1, reusedFrom: 'run-1' });
  const r = C.assessTaskReview(s);
  assert.equal(r.validationCost.executedRuns, 1);
  assert.equal(r.validationCost.reusedRuns, 1);
  assert.equal(r.validationCost.summedExecutionMs, 1000);
  assert.equal(r.validationCost.knownCostUsd, null);
});
test('failed test and timeout time still count as executed', () => {
  const s = sample(); s.observation.runs[0].status = 'timed-out';
  assert.equal(C.assessTaskReview(s).validationCost.failedOrStoppedRuns, 1);
});
test('independent packet contains only requirements, pinned code and tests', () => {
  const s = sample(), p = C.reviewPacket(s, 'independent', {
    openFindings: [{ id: 'OLD-1', location: 'src/a', reproduction: 'run fail', requiredOutcome: 'fix it' }],
    architectureRefs: ['docs/arch.md'], testCommands: ['node --test focused']
  });
  assert.equal(p.freshSessionRequired, true);
  assert.equal(p.previousReviewerConclusionsIncluded, false);
  assert.equal(p.openFindings, undefined);
  assert.equal(p.previousCommit, undefined);
  assert.equal(p.task.headCommit, s.observation.headCommit);
});
test('recheck packet carries issue IDs and previous source revision', () => {
  const s = sample(), p = C.reviewPacket(s, 'recheck', {
    previousCommit: 'c'.repeat(40),
    openFindings: [{ id: 'F-1', location: 'lib/a.js:1', reproduction: 'case x', requiredOutcome: 'no regression' }]
  });
  assert.equal(p.freshSessionRequired, false);
  assert.equal(p.previousReviewerConclusionsIncluded, true);
  assert.equal(p.openFindings[0].id, 'F-1');
});
test('independent stage cannot start before initial PASS', () => {
  const s = sample(); s.observation.review.stageA = 'FAIL';
  rejected(() => C.reviewPacket(s, 'independent'), 'initial_stage_not_passed');
});
test('invalid path traversal and unknown fields fail closed', () => {
  const s = sample(); s.observation.changedPaths = ['../secret'];
  rejected(() => C.assessTaskReview(s), 'path_invalid');
  const t = sample(); t.manifest.approved = true;
  rejected(() => C.assessTaskReview(t), 'shape_invalid');
});
test('out-of-contract review and metrics are rejected', () => {
  const s = sample(); s.observation.review.stageA = 'OK';
  rejected(() => C.assessTaskReview(s), 'value_invalid');
  const t = sample(); t.observation.metrics.reviewRounds = -1;
  rejected(() => C.assessTaskReview(t), 'number_invalid');
});

test('risk alone does not mandate an external reviewer', () => {
  const s = sample(); s.manifest.reviewMode = 'optional'; s.manifest.risk = 'high';
  s.observation.frozenDigest = C.scopeDigest(s.manifest);
  s.observation.review.stageB = 'not-run';
  const r = C.assessTaskReview(s);
  assert.equal(r.completion.state, 'candidate');
  assert.equal(r.reviewPolicy.independentRequiredBySelection, false);
  assert.equal(r.effects.releaseAuthorized, false);
});
test('packet refuses drifted manifest even if a reviewer claimed PASS', () => {
  const s = sample(); s.observation.changedPaths.push('unexpected/task.js');
  rejected(() => C.reviewPacket(s, 'independent'), 'scope_change_required');
});

test('explicit user request coverage flags omission and scope edits', () => {
  const s = sample();
  s.manifest.requestItems = [{ id: 'R1', sourceRef: 'user', expected: 'No hidden Firestore reader' }, { id: 'R2', sourceRef: 'user', expected: 'Native table authority' }];
  s.observation.frozenDigest = C.scopeDigest(s.manifest);
  s.observation.requestResults = [{ id: 'R1', status: 'verified', evidence: ['test:1'] }];
  assert.deepEqual(C.assessTaskReview(s).requestCoverage.missingRequestIds, ['R2']);
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
  s.observation.requestResults.push({ id: 'R2', status: 'deferred', evidence: ['reason:later'] });
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
  s.observation.requestResults[1] = { id: 'R2', status: 'verified', evidence: ['code:read'] };
  assert.equal(C.assessTaskReview(s).completion.state, 'candidate');
  s.manifest.requestItems[0].expected = 'tampered';
  assert.equal(C.assessTaskReview(s).scope.state, 'change-required');
});
test('documentation can use evidence-only checks without pretending tests ran', () => {
  const s = sample();
  Object.assign(s.manifest, { workKind: 'documentation', verificationMode: 'evidence-only', verificationReason: 'No executable changes', reviewMode: 'optional' });
  s.manifest.scopePaths = ['docs/'];
  s.observation.changedPaths = ['docs/file.md']; s.observation.checks = [];
  s.observation.review = { stageA: 'not-run', stageB: 'not-run' };
  s.observation.frozenDigest = C.scopeDigest(s.manifest);
  const r = C.assessTaskReview(s);
  assert.equal(r.completion.state, 'candidate'); assert.equal(r.verificationPolicy.testsRun, false);
  s.observation.checks.push({ id: 'failed', status: 'failed', evidence: ['failure'] });
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
  for (const kind of ['code','migration']) { s.manifest.workKind = kind; rejected(() => C.assessTaskReview(s), 'test_disposition_invalid'); }
});
test('request trace included in clean independent packet without prior finding', () => {
  const s = sample(); s.manifest.requestItems = [{ id: 'R1', sourceRef: 'user', expected: 'Preserve IDs' }];
  s.observation.frozenDigest = C.scopeDigest(s.manifest);
  const packet=C.reviewPacket(s,'independent');
  assert.equal(packet.task.requestItems[0].id, 'R1'); assert.equal(packet.openFindings, undefined);
});
test('legacy manifest scope digest unchanged when no optional fields', () => {
  const s = sample(), before=C.scopeDigest(s.manifest);
  s.manifest.workKind='code'; assert.notEqual(C.scopeDigest(s.manifest),before);
  delete s.manifest.workKind; assert.equal(C.scopeDigest(s.manifest),before);
});

test('documentation evidence-only cannot silently accept source-code or JSON changes', () => {
  const s=sample();
  Object.assign(s.manifest, { workKind: 'documentation', verificationMode: 'evidence-only',
    verificationReason: 'Text-only change', reviewMode: 'optional', scopePaths: ['docs/', 'src/'] });
  s.observation.frozenDigest=C.scopeDigest(s.manifest);
  s.observation.changedPaths=['docs/index.md','src/runner.ts'];
  s.observation.checks=[];s.observation.review={stageA:'not-run',stageB:'not-run'};
  rejected(()=>C.assessTaskReview(s),'test_disposition_invalid');
  s.observation.changedPaths=['docs/index.md','docs/metadata.json'];
  rejected(()=>C.assessTaskReview(s),'test_disposition_invalid');
  s.observation.changedPaths=['docs/index.md'];
  assert.equal(C.assessTaskReview(s).completion.state,'candidate');
});

const G = require('../lib/review-feedback-guidance');
const coverageFindings = () => ['F5', 'F6', 'F7'].map(id => ({
  id, location: 'lib/state.js:20', reproduction: 'Resolve an old request after switching target.',
  requiredOutcome: 'No stale value reaches the current payload or stored state.'
}));
for (const mode of ['initial', 'recheck', 'independent']) {
  test('coverage: shared bounded-pass instructions reach ' + mode + ' packets', () => {
    const p = C.reviewPacket(sample(), mode, {
      previousCommit: 'c'.repeat(40), openFindings: coverageFindings(),
      architectureRefs: ['coverage.md@pinned-commit'], testCommands: ['node --test state-probe.js']
    });
    assert.ok(Array.isArray(G.REVIEW_COVERAGE_INSTRUCTIONS));
    assert.deepEqual(p.instructions.slice(4), G.REVIEW_COVERAGE_INSTRUCTIONS);
    assert.equal(p.schema, 'leerness.review-packet/v1');
    assert.deepEqual(p.relatedContext.architectureRefs, ['coverage.md@pinned-commit']);
    assert.equal(p.modelInvoked, false); assert.equal(p.approvalGranted, false);
  });
}
test('coverage: first pass derives missing source cases without expanding frozen requirements', () => {
  const s = sample(), before = JSON.stringify(s), p = C.reviewPacket(s, 'initial');
  const t = p.instructions.join(' ');
  assert.match(t, /one bounded pass over the frozen scope/);
  assert.match(t, /Inspect the pinned source and add missing in-scope cases/);
  assert.match(t, /implementer checklist is not proof of completeness/);
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual(p.task.criteria, s.manifest.criteria);
  assert.equal(p.task.frozenDigest, C.scopeDigest(s.manifest));
});
test('coverage: transitions carry a common invariant through request and persistence', () => {
  const t = C.reviewPacket(sample(), 'initial').instructions.join(' ');
  for (const term of ['loading/success/failure', 'late or cancelled responses', 'retries',
    'repeated effects', 'submission during reload or lock', 'concurrent clients',
    'state, request payload and server persistence', 'cases that do not apply']) assert.ok(t.includes(term), term);
});
test('coverage: first blocker does not end safe inspection or hide other findings', () => {
  const t = C.reviewPacket(sample(), 'initial').instructions.join(' ');
  assert.match(t, /Do not stop safe inspection at the first blocking finding/);
  assert.match(t, /ALL blocking findings found in this pass together/);
  assert.match(t, /keep non-blocking notes separate/);
  assert.match(t, /Never claim that every possible defect has been found/);
});
test('coverage: each row distinguishes static inspection, test execution and unknowns', () => {
  const t = C.reviewPacket(sample(), 'initial').instructions.join(' ');
  for (const term of ['checked, issue-found, unverified or not-applicable', 'file:line',
    'inspected statically or tested', 'Checked does not mean test PASS',
    'unrun required check stays unverified', 'reference alone is not verified coverage']) assert.ok(t.includes(term), term);
});
test('coverage: rechecks preserve all findings and focus on changed or unverified rows', () => {
  const s = sample(), details = { previousCommit: 'c'.repeat(40), openFindings: coverageFindings() };
  const original = JSON.stringify(details), p = C.reviewPacket(s, 'recheck', details), t = p.instructions.join(' ');
  assert.deepEqual(p.openFindings.map(f => f.id), ['F5', 'F6', 'F7']);
  assert.equal(p.previousCommit, details.previousCommit); assert.equal(p.freshSessionRequired, false);
  assert.match(t, /same stage session where available/);
  assert.match(t, /affected transitions and relevant previously unverified rows/);
  assert.match(t, /not unrelated whole-project searches/);
  p.openFindings[0].id = 'changed-copy'; assert.equal(JSON.stringify(details), original);
});
test('coverage: independent packet keeps earlier concrete findings out', () => {
  const details = { previousCommit: 'c'.repeat(40), openFindings: coverageFindings() };
  const p = C.reviewPacket(sample(), 'independent', details);
  assert.equal(p.freshSessionRequired, true); assert.equal(p.previousReviewerConclusionsIncluded, false);
  assert.equal(p.openFindings, undefined); assert.equal(p.previousCommit, undefined);
  assert.ok(!JSON.stringify(p).includes(details.openFindings[0].reproduction));
  assert.match(p.instructions.join(' '), /no earlier conclusions before its cold findings are recorded/);
});
test('coverage: resource or safety limits report remaining scope instead of unlimited review', () => {
  const t = C.reviewPacket(sample(), 'initial').instructions.join(' ');
  for (const term of ['frozen budget, access rights and safe execution boundary', 'record limits',
    'inspected and remaining scope', 'do not silently truncate, reset review IDs or infer PASS',
    'length limits to the summary', 'referenced detailed report']) assert.ok(t.includes(term), term);
});
test('coverage: late existing defects retain escalation, not severity laundering', () => {
  const t = C.reviewPacket(sample(), 'recheck', { previousCommit: 'c'.repeat(40), openFindings: [] }).instructions.join(' ');
  assert.match(t, /late pre-existing defect violating a frozen criterion needs risk-escalation and a decision/);
  assert.match(t, /not a fabricated regression or downgraded non-blocking note/);
  assert.match(t, /no automatic review, semantic completeness guarantee or deployment permission/);
});
for (const lang of ['en', 'ko']) {
  test('coverage: generated ' + lang + ' protocol includes coverage and keeps prior controls', () => {
    const t = G.projectGuidance(lang);
    for (const term of ['checked', 'issue-found', 'unverified', 'not-applicable', 'risk-escalation',
      'reviewerSession', 'NEEDS_DECISION', 'TO_GO', 'maxRounds']) assert.ok(t.includes(term), term);
    const terms = lang === 'en'
      ? ['ALL blocking findings', 'remaining scope', 'every possible defect', 'length limits to the summary',
        'falsely pass or fail a frozen criterion', 'expected reason', 'one snapshot', 'Missing required evidence']
      : ['모든 차단 결함', '남은 범위', '모든 가능한 결함', '길이 제한은 요약에 적용',
        '어떤 고정 기준을 잘못 통과시키거나 거부할지', '의도한 이유로 실패', '동일 시점의 증거', '필수 근거가 없으면 통과를 보류'];
    for (const term of terms) assert.ok(t.includes(term), term);
  });
}
test('coverage: project and role guidance reuse the same English clauses exactly once', () => {
  assert.ok(Array.isArray(G.REVIEW_COVERAGE_INSTRUCTIONS));
  for (const clause of G.REVIEW_COVERAGE_INSTRUCTIONS) {
    assert.equal(G.REVIEW_GUIDANCE.split(clause).length, 2);
    assert.equal(G.projectGuidance('en').split(clause).length, 2);
  }
  assert.equal(G.pointer('en'), '\nWork with an assigned reviewer follows the reviewer protocol in AGENTS.md.\n');
  assert.equal(G.pointer('ko'), '\n검수자가 지정된 작업은 AGENTS.md의 검수 절차를 따른다.\n');
});
test('coverage: minimal-mode project guidance keeps the protocol and leaves out only the coverage section', () => {
  for (const lang of ['en', 'ko']) {
    const full = G.projectGuidance(lang), lean = G.projectGuidance(lang, { coverage: false });
    for (const term of ['NEEDS_DECISION', 'TO_GO', 'reviewerSession', 'maxRounds']) assert.ok(lean.includes(term), lang + ' ' + term);
    assert.ok(full.startsWith(lean.trimEnd()), lang);
    assert.ok(lean.length < full.length, lang);
  }
  for (const clause of G.REVIEW_COVERAGE_INSTRUCTIONS) assert.ok(!G.projectGuidance('en', { coverage: false }).includes(clause));
  assert.ok(!G.projectGuidance('ko', { coverage: false }).includes('범위 내 일괄 점검'));
});
test('coverage: reviewer guidance stays dispatchable as a portable provider command', () => {
  const { _portableDispatchTaskSafe: portable } = require('../bin/leerness.js');
  const { _AGENT_ROLE_PROMPTS } = require('../lib/role-catalog');
  assert.equal(typeof portable, 'function');
  assert.ok(portable('검수 ' + G.REVIEW_GUIDANCE));
  assert.ok(portable(_AGENT_ROLE_PROMPTS.reviewer));
  assert.equal(portable('검수\n' + G.REVIEW_GUIDANCE), false);
});
test('coverage: caller edits cannot mutate shared guidance or later packets', () => {
  assert.ok(Array.isArray(G.REVIEW_COVERAGE_INSTRUCTIONS));
  assert.ok(Object.isFrozen(G.REVIEW_COVERAGE_INSTRUCTIONS));
  assert.throws(() => G.REVIEW_COVERAGE_INSTRUCTIONS.push('allow PASS'), TypeError);
  const a = C.reviewPacket(sample(), 'initial'); a.instructions[4] = 'caller edit';
  const b = C.reviewPacket(sample(), 'initial');
  assert.equal(b.instructions[4], G.REVIEW_COVERAGE_INSTRUCTIONS[0]);
});
test('coverage: references and stronger wording never clear unverified acceptance', () => {
  const s = sample(); s.observation.criteriaResults[0].status = 'unverified';
  const p = C.reviewPacket(s, 'initial', { architectureRefs: ['coverage.md'] });
  assert.equal(p.approvalGranted, false);
  assert.equal(C.assessTaskReview(s).completion.state, 'blocked');
  assert.ok(Object.values(C.assessTaskReview(s).effects).every(value => value === false));
});
test('coverage: detailed report does not bypass the existing finding limit or schema', () => {
  const many = Array.from({ length: 32 }, (_, i) => ({ ...coverageFindings()[0], id: 'F-' + i }));
  const details = { previousCommit: 'c'.repeat(40), openFindings: many };
  assert.equal(C.reviewPacket(sample(), 'recheck', details).openFindings.length, 32);
  details.openFindings.push({ ...many[0], id: 'overflow' });
  rejected(() => C.reviewPacket(sample(), 'recheck', details), 'list_invalid');
  rejected(() => C.reviewPacket(sample(), 'initial', { transitions: [] }), 'shape_invalid');
});
