# Actionable feedback and bounded re-review

When a reviewer is assigned, start one feedback contract for the task before its
first review. Generated AGENTS.md, the project review checklist, reviewer role
prompt, persona review prompts and role dispatch/fallback commands include this
protocol. Because Leerness serves several agents, AGENTS.md holds the one full copy
in generated instructions, in standard and minimal mode. CLAUDE.md imports it with
an `@AGENTS.md` line, which Claude Code expands at launch, and the Cursor rule, the
Copilot instructions and the session workflow point to it. It is model-neutral: provider/model are configured labels,
not a ranking or a claim to authenticate Astra, Opus or another backend.

The reviewer explains the problem, evidence, why it prevents acceptance, the
required final state, and observable pass criteria. The worker chooses how to
implement it. `implementationHint` is optional and cannot change those criteria.
An optional `mandatoryConstraint` needs a `security`, `data-loss`, `api-contract`
or `standard` reason, a requirement and evidence; it is frozen with its finding.

## NO GO must explain the route to GO

The reviewer's **final response itself** must include a `TO_GO` section for NO GO,
even when reviewing without the CLI. A verdict alone or a pointer to another log
does not fulfill the response contract. Write it as a numbered checklist in fix
order. For each unresolved blocker, state its ID, affected file/component/behavior,
evidence and how to reproduce it, why it fails, the changed behavior required, and
each observable check with how it will be verified and the evidence needed for
re-review. End with the fixed criteria and regression check still pending, the
reviews left and the next steps. State the required result first; implementation
hints remain optional.

For example: “NO GO — user requests can run without a valid user ID. Change the
behavior so absent IDs send no request. GO checks: null/undefined IDs send zero
requests, valid IDs retain their behavior, and the related tests pass with no
authentication regression.” Link the issue and checks to their original IDs and
source evidence; do not create new preferences during re-review.

Human reports group unresolved corrections under `TO_GO`, retained fixed checks
under `FIXED_CRITERIA`, and missing owner actions under `DECISION_REQUIRED`.
Non-blocking suggestions, scope risks and resolved issues have separate sections;
each finding is rendered once. An unrun check requests actual verification, not a
fabricated code correction. A stopped review requires an owner decision before a
further round; do not restart under a new ID to evade its budget. The resume
procedure below permits one additional review against the same criteria and
remaining budget, including the current stage of a v2 review.

The public result adds `decision` (`GO`, `NO GO` or `NOT_REVIEWED`) and a derived
`goRequirements` index: unresolved `issueIds`, pending `criterionIds`, whether the
regression check is required, decision issue IDs and stop-reason actions. Outcomes
and evidence remain in the original findings, fixed criteria and recorded checks;
the index does not duplicate or redefine them. `automaticRevisionAllowed` is true
only for an ordinary FAIL, never NEEDS_DECISION. The fields are derived on read,
not another stored authority. Existing history and v1 input remain compatible:
structured verdicts are still `PASS`, `FAIL`, `NEEDS_DECISION`, **not** `GO`/`NO GO`.
GO is a declared review result, not deployment permission or an automatic promise
that performing the listed actions will pass the next review.

`outcome` (derived on read, also printed as `[OUTCOME]`) says which NO GO it is, so
an orchestrating agent does not turn every NO GO into another code change:

| `outcome` | Meaning | Next action |
| --- | --- | --- |
| `fix-required` | FAIL: an implementation defect blocks GO | change the code for the open blockers |
| `verification-pending` | NEEDS_DECISION only because checks are unverified (or a resume allowed a re-review with no open blocker) | run the missing tests and submit their evidence; do not invent a code change |
| `decision-pending` | NEEDS_DECISION for a dispute, scope risk, exhausted budget, unchanged source or no resolved blocker | stop automatic revisions; the owner decides |
| `passed` | PASS | continue the existing verification and approval gates |
| `not-reviewed` | no round yet | run the first review |

A refused CLI operation returns `ok: false` with `error.kind`: `rejected` when the
caller's input breaks the contract, `tool-error` when the ledger, stored history or
I/O failed. A tool error is reported as a tooling blocker, never as evidence of a
product defect or of a pass. Verdict values and exit codes are unchanged.

## The GO route

Human output of `start`, `submit` and `show` is written in the project language
(`--language ko|en`, then `LEERNESS_LANG`, then the project manifest, then
Korean). Section markers such as `[ISSUE]`, status values and the JSON text stay
the same in every language. The report begins with a `[GO_ROUTE]` block:

- the current stage and reviewer, the rounds used and the reviews left;
- each open blocker with its required outcome and every acceptance check, marked
  `[x]` when its latest recheck passed or `[ ]` with its latest status (failed,
  unverified, not rechecked yet) and evidence, plus any mandatory constraint and
  optional hint;
- the fixed criteria and the regression check with their latest results;
- when the review stopped, the owner decisions it needs instead of next steps;
- otherwise the ordered next steps with their commands: change the implementation,
  record the attempt (`agents record completed ... --id`), request the re-review
  (stage, reviewer, `expectedRound`; for a staged review the session to continue,
  or a session no other stage or the implementation used), record the review
  (`agents record reviewed ... --feedback-round`), then later stages.

JSON adds the same data as `result.goRoute` (`decision`, `status`, `stage`,
`passedStages`, `laterStages`, `reviewer`, `budget`, `reviewBudget`, `blockers` with their
`checks`, `criteria`, `regression`, `decisions`, `steps`) and
`result.nextRoundTemplate`: a skeleton of the next round with the frozen IDs,
contract digest, expected round, stage, and every resolution and check the round
must cover. Its `<…>` placeholders and empty evidence lists are invalid on
purpose, so an unfilled skeleton is rejected instead of being recorded as a
review. It is `null` after GO or a stop without a valid resume decision. Both fields are derived on read like
`goRequirements`; nothing extra is stored.

## Keep the review loop short

**Budget.** New reviews default to 10 rounds across all stages. A single
reviewer gets 10. For staged reviews, explicit limits are reserved first and
the remaining rounds are divided evenly among unspecified stages, with any
extra rounds assigned in stage order. Each stage receives at least one round.
Two unspecified stages get 5 each. Use 8 and 2 explicitly to reserve more
rounds for implementation review. Existing frozen limits and digests still
apply. The first round checks every criterion and affected entry point and
records all evidenced blockers together. Reuse that stage's session for repairs
and affected regressions. Finish when all criteria pass. The independent final
stage starts in a fresh session. The route reports the total and flags explicit
budgets above the recommended 10. A spent budget is not GO: unresolved blockers stop as
`NEEDS_DECISION` (`round-budget-exhausted`), resume cannot extend it, and another
review ID for the same task is rejected (`feedback_contract_exists`).

Only accepted rounds count. Rejected submissions consume nothing, and model calls
that never produced a submitted round are not observable by Leerness; report
them separately when they matter.

**Sessions.** A new stage starts in a session that no other stage and not the
implementation used (`feedback_session_reused`, `feedback_session_not_independent`).
A re-review within the same stage may continue that stage's reviewer session; the
route's `request-review` step names it in `continueSession`. For a repair re-review, give the reviewer `leerness review-feedback show REVIEW-ID --brief`,
the diff since the last reviewed revision and actual test results. For a new
**independent final stage**, do not provide that brief or the previous reviewer's
verdicts/findings before the first cold inspection. Give frozen requirements,
base/target Git commits, affected code context and actual test results instead.
After recording the independent findings, reconcile against earlier open issues.
Reusing a review ID does not restore conversation memory.

**Scope.** The first review covers the agreed change, the related source/API/state
boundaries, authentication, permission and data-loss risk, the related tests and
the frozen criteria. A re-review covers the open finding IDs, the diff since the
previously reviewed revision, the call paths that diff affects, the related
regression tests, the frozen criteria, and real new regressions or serious risks.
Widen it only where the change reached a new module or data boundary.

**Brief view.** `show REVIEW-ID --brief` (human or `--json`, schema
`leerness.review-feedback-brief/v1`) returns the scope, contract digest, `outcome`,
stage and review-wide budget, open blockers with their checks and latest evidence,
fixed criteria, the regression check, required decisions, scope-risk issues, the
last reviewed round (source revision, attempt, session) and the IDs of resolved and
non-blocking findings with the command for the full history. Nothing is deleted;
`show --json` is unchanged and still returns every round and finding.

**Severity.** Preferences, UX ideas and out-of-scope requests are non-blocking
follow-ups. Severity alone does not make a medium finding non-blocking, and rarity
does not lower a real data-loss risk. Security bypass, access to another user's
data, data loss and a required contract violation can still block.

**Normal range.** A reviewer judges blocking against the data and environments the
service is meant to handle, taken from its requirements and project documents. A
defect that needs an unrealistic value (a consumer shop order of a billion items)
or an unsupported environment and only changes what is displayed or printed is a
`low`, `non-blocking` note, unless normal data in a legal, payment or receipt
document is cut off or lost. The same value blocks when it can corrupt money, stock
or stored data, overflow, reach the server as invalid input, bypass authorization
or crash the service. When the verdict depends on a range the documents do not
settle, the reviewer asks the user one short question per decision in the final
response, uses `NEEDS_DECISION` when no other blocker remains, and finishes the rest
of the review.

**Tests.** Add a regression test for a reproduced defect; reuse existing tests that
already cover it; use mutation testing only for a critical boundary whose test
detection is uncertain; run one source through one check rather than several
wrappers; never weaken or delete a failing security or data-integrity test.

**When to test a checker.** Name the frozen criterion and the specific mistake
that could make the checker accept a broken product or reject a working one.
First look for direct product evidence or an existing test that distinguishes
those outcomes. If a critical boundary is still uncertain, start with a working
case and a faulty case. Check that the latter fails for the expected reason.
Stop when the stated risk is covered. Further mutations need a remaining
material risk or an explicit contract requirement. A wording change in a report
can block when it changes the decision or violates a fixed output requirement.
Ten rounds is a ceiling. Close the review as soon as its criteria are met.

**When a collection is interrupted.** For an expensive run with a live
dependency, check access before starting when practical. For each completed
result, use its original command, revision, inputs, dependencies and timestamp
to decide whether it still covers its criterion. Record reused evidence with
its original run. If a local queue replay passed and credentials expired during
an independent read-only comparison, retain the valid replay and retry the
comparison and checks that depend on it. Keep the review open while a required
result is missing. If both counts must describe the same database snapshot and
that snapshot is gone, collect both counts together again. A changed checker
also invalidates results that relied on its changed behavior. The ledger records
the reviewer's assessment. It does not resume collectors or authenticate evidence.

## Resume a stopped review without changing its result

Read `review-feedback show REVIEW-ID --json`. When `resumeEligibility.allowed`
is true, copy `result.nextResumeTemplate` into a decision file and fill in a
unique decision ID, the actual owner's instruction/source, and evidence references.
Record it with `review-feedback resume --file decision.json --path PROJECT --json`.
Both v1 and staged v2 reviews are supported. For v2, `stageId` names the current
stopped stage and `expectedRound` is its used round count, not the review-wide count.

`resume` records a caller-declared decision; it does not contact or authenticate
the owner. Its schema is `leerness.review-feedback-resume/v1`, with reviewId,
taskId, contractDigest, expectedRound, lastRoundId, stopReasons, decisionId,
decisionSource, evidence and (for staged reviews) stageId. The template includes
the exact frozen bindings and intentionally invalid placeholders for the decision.
All current stop reasons must be listed. Verification gaps, disputed findings,
unchanged source and lack of resolved blockers can be re-reviewed. Serious scope
risks require a separate scope decision and are rejected by this command; exhausted
budgets cannot be extended. Neither condition authorizes a new review ID to evade
the contract. `resumeEligibility.code` explains why no template is offered.

A recorded decision keeps NEEDS_DECISION / NO GO, all rounds, findings, the
reviewer, criteria, contract digest and remaining budget unchanged. Automatic
revision stays stopped and approvalGranted stays false. Only a valid submission
consumes the one-round permit. Rejected input does not consume it. The existing
full coverage, reviewer/session independence and implementation-attempt checks
still apply. Another stopped result needs a new decision bound to that result;
a decision cannot erase stop reasons or mark an issue resolved.

The exact same decision ID and content is idempotent, including retries after the
permit has been consumed: it returns the current state and never grants another
permit. Changed content under the same ID is rejected. Round IDs follow the same
rule. Conflicting decisions and submissions are serialized under the existing
canonical execution-ledger lock, with history reread under that lock.

Successful `resume` normally returns process exit code 1 because the verdict
remains NO GO. Inspect `ok: true` and `result.resumePermit`; exit 2 / `ok: false`
means rejection. An old idempotent decision retry returns the current verdict's
exit code, which may be 0 after a later PASS. GO remains a declared review result,
not deployment approval.

### Mixed-version ledgers

The resume decision uses `review.feedback.resume_authorized` / `feedbackResume`.
Every round after the first decision, including later stages, uses the additive
`review.feedback.continued` / `feedbackContinuedRound` event. Ordinary v1/v2
contract and round payloads are unchanged. Do not write those rounds as the old
`review.feedback.submitted` event: 1.36.305 would replay them without the decision
and fail even when showing an unrelated review in the same ledger.

Version 1.36.305 can read and append unrelated reviews in this mixed ledger. For
the resumed review, it deliberately retains the older stopped NO GO projection,
with its older round count, and cannot continue or attest the new rounds. Use the
new CLI/MCP process for that review's current state and review recording. New
readers project the full history. An old process is not upgraded merely because
the package on disk changed; verify the executable/version used by the process.
No global restart or change to other projects is needed to preserve their reads.
This is safe legacy readability, not a claim that old tools understand new results.

### Keep product work within its scope

If the installed CLI lacks resume or reports a tool/ledger error, record the error,
review ID, digest and remaining budget as a tooling blocker. Continue independent
product work where possible. Do not repair the verification tool, edit its ledger,
reset a review ID, update shared installations, or stop other projects' processes
unless that work is explicitly requested. Report product readiness separately from
the tooling blocker and retain the existing NO GO. A tool error is not evidence
that the product itself has a new defect or has passed review.

## Staged reviewers

To assign several reviewers, for example a first and a final reviewer, start a v2
contract with ordered `stages` instead of `reviewer` and `maxRounds`:

```json
{
  "schema": "leerness.review-feedback-contract/v2",
  "reviewId": "review-user-api",
  "taskId": "T-42",
  "scope": "User API request eligibility; retain the existing normal-ID behavior.",
  "criteria": [
    { "id": "valid-user", "outcome": "Only valid user IDs cause an API request." },
    { "id": "operational-impact", "outcome": "Signed-in users can still submit valid requests. An expired session can be renewed by signing in again." }
  ],
  "stages": [
    { "id": "first", "label": "First review", "reviewer": { "provider": "codex", "model": "your-review-model" }, "maxRounds": 8 },
    { "id": "final", "label": "Final review", "reviewer": { "provider": "codex", "model": "your-review-model" }, "maxRounds": 2 }
  ]
}
```

- One to five stages, each with a unique ID, a label of up to 80 characters, a
  reviewer and `maxRounds` (1..10, shared default budget above). They are frozen with the shared
  scope and criteria.
- Stages review in order. The current stage is the first one that has not
  passed; a round for another stage is rejected (`feedback_stage_not_current`,
  `feedback_stage_unknown`). A stage that gives NO GO re-reviews the revision
  itself while later stages wait. When it passes, the next stage starts, and its
  route points to the attempt the previous stage passed; a change made after a
  stage passed is reviewed only by the later stages. The review is GO only after
  the last stage passed.
- Each stage applies the v1 rules to its own rounds: its own budget and
  `expectedRound` (rounds already stored for that stage), new blockers only in its
  first round, regressions bound to its previous round, and the same stop reasons.
  A stop in any stage stops the review. Round and issue IDs are unique across the
  review; issues keep their `stageId`.
- A v2 round (`leerness.review-feedback-round/v2`) adds `stageId` and
  `reviewerSession`. The same model may serve several stages, but each stage
  starts in its own new session, which its later re-reviews may continue: a
  session another stage used is rejected
  (`feedback_session_reused`), and so is the session that recorded the reviewed
  implementation attempt (`feedback_session_not_independent`, compared with the
  attempt's recorded `sessionId`). Sessions are declared strings, not
  authenticated identities.
- `agents record reviewed --feedback-round ID` binds the latest round of that
  round's stage, so a stage can record its review after the next stage started.

Generated project instructions, role prompts and review/dispatch prompts carry
this response rule after an explicit install, update or migrate. Free-form model
adherence is guidance; structural enforcement applies to an activated feedback
contract and does not authenticate the meaning or truth of supplied evidence.

## Commands and storage

```text
leerness review-feedback start --stdin --path PROJECT --json
leerness review-feedback submit --stdin --path PROJECT --json
leerness review-feedback submit --file ROUND.json --path PROJECT --json
leerness review-feedback resume --file DECISION.json --path PROJECT --json
leerness review-feedback show REVIEW-ID --path PROJECT --json
leerness review-feedback show REVIEW-ID --path PROJECT --language ko
leerness review-feedback show REVIEW-ID --path PROJECT --brief [--json]
```

Pipe a UTF-8 JSON document into start/submit, or name a file with `--file` (relative
to the current directory; for shells without `<` redirection, such as PowerShell).
`--file` accepts a regular file only and never reads more than the limit, even from a
file that grows while it is read.
Input is limited to 65,536 bytes (and five seconds on stdin); a byte-order mark,
invalid UTF-8, duplicate JSON keys, unknown fields, oversized or
malformed values fail before append. Output without `--json` presents
`VERDICT`, `GO_ROUTE`, `ISSUE`, `EVIDENCE`, `WHY_IT_FAILS`, `REQUIRED_OUTCOME`,
`ACCEPTANCE_CRITERIA`, optional constraints/hints and the latest recheck evidence.
`show` is read-only. Start/submit append to the existing execution ledger under
its canonical lock; no second task database, model invocation or login is needed.
The library equivalents are `start(root, contract)`, `submit(root, round)` and
`show(root, reviewId)` and `resume(root, decision)` from `leerness/lib/review-feedback`.

Successful recording is distinct from a passing review: CLI exit 0 means open/PASS,
1 means a valid recorded FAIL/NEEDS_DECISION, and 2 means rejected input/operation.
JSON `ok: true` means the operation succeeded; consumers must inspect
`result.status`. `approvalGranted` is always false. Never use storage success as
permission to release.

## Frozen contract

```json
{
  "schema": "leerness.review-feedback-contract/v1",
  "reviewId": "review-user-api",
  "taskId": "T-42",
  "reviewer": { "provider": "codex", "model": "your-review-model" },
  "scope": "User API request eligibility; retain the existing normal-ID behavior.",
  "criteria": [
    { "id": "valid-user", "outcome": "Only valid user IDs cause an API request." },
    { "id": "operational-impact", "outcome": "Signed-in users can still submit valid requests. An expired session can be renewed by signing in again." }
  ],
  "maxRounds": 10
}
```

`maxRounds` defaults to 10 and accepts 1..10. The entire contract, including reviewer, scope and budget, is frozen;
`start` returns `contractDigest` for subsequent rounds. One contract per task:
another review ID cannot reset the budget. Exact repeated start/submit operations
are idempotent; conflicting payloads fail. Keep the review ID across sessions.

For each new single or staged review, the `operational-impact` criterion records
the supported workflow, what a refusal does to it, and a workaround available
to the operator or why none exists. If the change has no rejection path, a
short explanation is sufficient. A new start event records the impact policy
version. Previously frozen contracts keep their criteria, digests and evidence
format, including ones that already used the name `operational-impact`.
Use a current writer for new reviews. If an older writer records a round
without the required evidence, the current CLI identifies that round as a
history error. It preserves the ledger and permits unrelated reviews to
continue. The same assessment belongs in a human review conducted without
the CLI.

## Round format

A round contains:

- `schema`: `leerness.review-feedback-round/v1`;
- `reviewId`, unique `roundId`, `expectedRound` (number of already stored rounds),
  and the returned `contractDigest`;
- `reviewer`: the same provider/model labels;
- `implementationAttemptId`: one recorded, executed implementation attempt from
  this task; record implementation evidence using the existing `agents record`
  flow first;
- `sourceRevision`: a `sha256:` digest of the exact reviewed source. This is a
  caller declaration; the protocol does not calculate or verify its contents;
- `verdict`: `PASS`, `FAIL` or `NEEDS_DECISION`, consistent with the fixed checks;
- `findings`: new findings only, max 32 across the review;
- `resolutions`: all previously reported blockers, including resolved ones;
- `criteriaResults`: exactly one `{criterionId, status, evidence}` for each frozen
  contract criterion. Status is `passed`, `failed` or `unverified`;
- `regressionCheck`: `{status, evidence}`, with the same three status values.

Evidence arrays contain 1..8 nonempty references or concise observations, never
credentials or complete private logs. Unknown/unrun checks use `unverified` and
an explicit explanation; they cannot produce PASS. A failed contract criterion
must have a matching open issue or serious-risk escalation, not just `FAIL`.

Example of a finding (inside `findings`):

```json
{
  "id": "I-1",
  "severity": "high",
  "classification": "blocking",
  "criterionId": "valid-user",
  "issue": "The request runs when userId is absent.",
  "evidence": ["src/api/user.ts:82; test:no-user-id fails"],
  "whyItFails": "A request can access the wrong user's data or fail authentication.",
  "requiredOutcome": "Only a valid userId permits the request.",
  "acceptanceCriteria": [
    { "id": "absent-id", "outcome": "null/undefined IDs cause zero API calls." },
    { "id": "impact-refusal", "outcome": "An expired session stops submission until the user signs in again." },
    { "id": "normal-input-control", "outcome": "A signed-in user submits the same request once successfully." }
  ],
  "implementationHint": "Consider a guard or separated call condition; the worker chooses."
}
```

Each finding in a new review includes exactly one operational impact check.
Use `impact-preserved` when the outcome maintains normal work or has no
rejection path. Use `impact-refusal` when the required outcome denies an
input. Use `impact-conflict` when an integrity requirement and the continued
processing of supported input call for incompatible outcomes. Describe what
happens to the operator and whether they can recover in that check.

For a refusal or conflict add a separate `normal-input-control` acceptance
check. Pair the rejection boundary with a representative supported input
when applicable. For example, a test proving that 121 characters produces
zero labels cannot establish that a many-item order is still fulfilled.
Check issuance and the actual registered and printed strings on a synthetic
many-item order. A shared shortened string is an option to present to the
owner when the original requirement permits it. Keep documented authorization,
safety and data-integrity boundaries in the comparison.

At every round, including closure of an earlier finding, inspect refusals
introduced by the actual revision. For a passed `operational-impact` result,
use an evidence entry beginning with `normal-input-control:` and the
observed supported outcome. Where no refusal applies, `no-rejection-path:`
and a source-based reason suffice. A negative boundary result alone leaves
the operational check unverified. Evidence and applicability are declared by
the reviewer.

Request `NEEDS_DECISION` when a required remedy would stop supported work and
the owner has not selected a tradeoff. For an in-scope unresolved choice, use
a blocking finding (or an evidenced regression) with the owner's pending
outcome on the `operational-impact` criterion marked `unverified`. Record the
actual observed failure and available alternatives in the evidence. If a
conflict first becomes apparent on recheck, mark the original resolution
`disputed` with the failed control. The ordinary owner resume procedure can
authorize one recheck within the same frozen criteria and remaining budget.
A change to the frozen scope belongs in a `risk-escalation` decision.

Severity is `low`, `medium`, `high` or `critical`. Blocking findings must refer to
an original contract criterion. Nonblocking findings can use `criterionId: null`.
Finding outcomes and acceptance criteria cannot be replaced on later rounds.
Each resolution is `{issueId, status, evidence, checks}`; status is `resolved`,
`unresolved` or `disputed`. Its `checks` cover every original finding criterion
using `{criterionId, status, evidence}`. Only all-passed checks can mark an issue
resolved. Resolved issues retain that result; a later real regression gets a new
ID and its own evidence.

## Preventing moving criteria and endless revisions

After the first round, ordinary new `blocking` findings are rejected. New style,
preference or unrelated requests belong to `non-blocking` and cannot prevent PASS.
A `regression` needs `regression: {previousRevision, currentRevision,
beforeEvidence, afterEvidence}` tied to the immediately preceding and current
source digests. A newly discovered serious existing risk is `risk-escalation`
(high/critical), which stops for a scope decision instead of disappearing as a
suggestion or silently becoming another automatic revision.

A pre-existing medium defect found after the first round that breaks a frozen
criterion is recorded as `risk-escalation` with `severity: "medium"` and that
`criterionId` (a medium escalation without a criterion, or a low one, is still
rejected). The criterion may then be marked `failed`, and the review stops as
NEEDS_DECISION / `new-risk-needs-decision` without inflating the severity or
calling a pre-existing defect a regression. Before this, the only accepted shapes
were a false `high`, a false regression or a false `passed`/`unverified` check.
Such a round is stored as the additive `review.feedback.continued` event, because
1.36.305 rejects a medium escalation while replaying and would fail every review in
the ledger. 1.36.305 skips that round and keeps showing the earlier FAIL projection
of that review; unrelated reviews stay usable. Do not continue an escalated review
with 1.36.305: a round it appends there makes newer readers report the ledger as a
`tool-error` (`feedback_review_stopped` from history).

PASS requires all fixed criteria and the regression check to pass with no open
blockers. Disputes, serious risks, exhausted round budget, unchanged source with
unresolved work, or a repeated unresolved blocker set produce NEEDS_DECISION.
The repeated-set rule deliberately stops even when partial implementation effort
occurred: evidence of effort is not evidence that a blocker was resolved.
Stop automatic revision/review calls and show the remaining issues and evidence.
There is no force-PASS, automatic restart, baseline-amend or budget-reset command.
Owner decisions to re-review use the resume protocol above. Scope changes remain
separate; this command does not authorize a new task or approve deployment.

After activation, `agents record reviewed` also requires `--feedback-round ID`
matching the latest round (in a staged review, the latest round of its stage),
implementation target and reviewer. MCP's existing
`leerness_agents_record` accepts `feedbackRoundId`. Its terminal event means the
review was performed, not that FAIL was converted to PASS. Historical unstructured
records remain readable and tasks without a started contract retain legacy
behavior; they do not acquire the guarantees of this protocol. Tools that ignore
the generated instructions and never start a contract are not universally policed.

## Limits and validation

The ledger is local runtime history, not tamper-proof Git retention. Deleting or
editing it outside Leerness is not prevented by an advisory harness. Missing,
malformed or truncated history is rejected. The protocol validates data, bindings
and stopping rules; it cannot prove evidence truth, semantic relevance, reviewer
identity or independence from supplied strings. Existing verification, identity,
independence and release checks still apply. No production deployment or
independent external model review is implied by a deterministic test result.

Run `npm run test:review-feedback` for isolated real CLI, ledger, concurrent-write,
re-review and refusal cases. Generated instructions apply on installation or
migration to this version; existing unrelated projects are not edited remotely.

## Resume decision boundary

A decision permits one submission. It is never a review result, identity proof, issue waiver, scope change, budget extension, or deployment approval. This is the contract implemented by `lib/review-feedback-resume.js`; moving this explanation out of source does not change its checks.
