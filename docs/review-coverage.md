# Bounded review coverage and batched findings

Use this protocol when a review is selected. It strengthens the existing
[task-review packets](task-review-operations.md) and [review feedback](review-feedback.md);
it adds no mandatory review for every task, new review engine or ledger schema.
It applies to newly generated guidance and packets from the changed source.
Existing project instructions and installed releases are not silently rewritten.

## One bounded pass, not a promise to find every defect

Freeze the task, criteria, base/target commits and authorized scope. For the
initial review and a fresh independent final review, inspect the whole frozen
scope and directly affected call and storage boundaries. Build a checklist from
the actual source; add missing in-scope cases rather than trusting only the
implementer's list. New requirements still need a scope decision.

For stateful work, consider absent -> A, A -> absent, A -> B, A -> absent -> A
and A -> B -> A, including old asynchronous responses after an identity returns.
Add loading/success/failure, cancellation, retries, repeated effects, source
precedence, reload or lock during submit, and concurrent clients when relevant.
Trace the same invariant from local state through the request payload into the
server transaction and stored result. A client-side guard alone is not proof
of server-side safety. Mark irrelevant cases with a reason.

Do not stop safe inspection because the first blocking finding is known.
Collect all findings found during the bounded pass and report them together.
This does not require unsafe execution, unauthorized access or an endless search.
If inputs, access, time, context or record limits prevent completion, identify
what was inspected, what remains, why, and the next bounded action. Do not claim
that unlisted event orders or all combinations were covered.

## Small coverage checklist

Keep the checklist with task evidence and reference it using the existing
`details.architectureRefs` field. No new `transitions` JSON field is accepted.
Pin the checklist to the reviewed source; a path alone does not verify its content.

| ID | Criterion / invariant | Transition or event order | Method and evidence | Status / finding |
| --- | --- | --- | --- | --- |
| S-1 | Current target owns the submitted values | A -> B; A response arrives late | Fill with source file:line and/or actual test output | unverified |
| S-2 | Retry cannot reuse a stale payload | failure -> retry during reload | Fill with source and observed result | unverified |
| S-3 | Existing stored content is not overwritten | two clients create the same record | Fill with server transaction evidence | unverified |

Row statuses are `checked`, `issue-found`, `unverified` and `not-applicable`.
Always state whether the method was static inspection or an executed test.
`checked` does not mean a test passed. Record a reason for `not-applicable`.
An unexecuted required test or missing criterion evidence remains unverified;
neither a coverage table nor stronger prompt wording turns it into PASS.

## Report and recheck

Report all blocking findings found, each with its ID, location, evidence,
reproduction, reason it fails, required outcome and observable acceptance checks.
Keep non-blocking notes separate. Apply word limits to the summary, not by
silently discarding findings: retain the complete report and reference it.
The existing 32-finding/issue limits remain. If a record cannot represent the
whole pass, preserve the evidence, report the limit and seek a bounded decision;
do not reset a review ID, drop findings or claim an incomplete ledger is GO.

For a repair recheck, continue the same stage session where available. Supply
existing finding IDs, previous reviewed revision, diff and actual test results.
Check affected transitions, related unverified rows, regressions and fixed
criteria without restarting unrelated whole-project searches. Late pre-existing
criterion violations retain the existing risk-escalation/NEEDS_DECISION path;
do not call them new regressions or downgrade them to non-blocking advice.

For an independent final stage, provide source, fixed requirements and neutral
scenario/invariant descriptions, not earlier findings or verdicts, including
inside referenced documents. Reconcile earlier findings only after recording
the independent result. Session continuation remains a host capability; a
recorded session string does not authenticate or restore a live conversation.

## Implementation and checks

`lib/review-feedback-guidance.js` owns the shared English coverage clauses used
by role/dispatch guidance and packets, plus Korean generated project guidance.
`lib/task-review-assessment.js` appends those clauses to all three packet modes.
A project in token-budget mode (`--mode minimal`) keeps the review protocol in
its `AGENTS.md` without this coverage section, the same way it omits the loop
limit paragraph, so it stays inside its context budget. Review packets and the
reviewer role prompt still carry the clauses in every mode.
Validation, scope digests, verdict logic, round budgets and ledger transitions
are unchanged. The checklist is reviewer guidance, not an automatic semantic gate.

```sh
node --test scripts/task-review-assessment-probe.js
```

This checks the existing assessor behavior and coverage instruction propagation.
It does not measure an AI's defect recall, execute external reviewer sessions,
validate a user's application or grant release/deployment permission.
