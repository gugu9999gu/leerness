# Leerness documentation index

Start with the [project README](../README.md). This page lists every document in
`docs/` so none of them has to be found by browsing. Design drafts and dated
records are marked; they describe a decision or an observation, not a command
you need to run.

## Install, upgrade and release

- [Install, update, and roll back Leerness](release-candidate-guide.md)
- [Leerness 2.0.0 release notes, compatibility and rollback](release-notes-2.0.0.md)
- [Local telemetry preview](telemetry-preview.md)
- [Read-only consumer transition](lean-readonly-compatibility.md)
- [Runtime compatibility, before migration](runtime-compatibility-api.md)
- [Windows test environment and CLI behaviour decided on 2026-11-18](approved-runtime-policies.md)
- [Windows Unicode PATH discovery](windows-unicode-locator.md)
- [SessionStart hooks](session-start-hooks.md)

## Everyday reads and handoff

- [Stored-context reads and explicit handoff effects](lean-readonly.md)
- [Lean defaults and original-source preservation](lean-defaults-20261107.md)
- [Scoped harness reading](context-reading.md)
- [Bounded context packet and exact source reads](context-packet.md)
- [Selected memory and retained-task context](context-memory-history.md)
- [Shared stored-read adapters](stored-read-adapters.md)
- [Harness authoring language](authoring-language.md)
- [Next-action queue recovery](next-action-recovery.md)
- [Resume-state storage errors](resume-state-recovery.md)
- [Past fixes at completion (bugfix areas)](bugfix-areas.md)
- [Rule applicability advisory](rule-applicability.md)
- [Rule observations and historical records](rule-verification.md)
- [Interoperability](interoperability.md)

## Review and verification

- [Actionable feedback and bounded re-review](review-feedback.md)
- [Bounded review coverage and batched findings](review-coverage.md)
- [Task scope lock and hybrid review](task-review-operations.md)
- [Review control: local Git storage and revision CAS](review-control-api.md)
- [Review checkpoint advisory](review-checkpoint-api.md) and its [CLI/MCP adapter](review-checkpoint-transport.md)
- [Review snapshot binding](review-snapshot-api.md) and its [CLI/MCP transport](review-snapshot-transport.md)
- [Verification evidence: what a passing check means](verification-evidence.md)
- [Leerness quality system](quality-system.md)
- [Test execution plan and local prerequisite probes](test-execution-plan.md)
- [Efficient test execution](efficient-testing.md)
- [Lightweight doctor and explicit selftest](doctor-performance.md)
- [Encoding diagnostics and their limits](encoding-diagnostics.md)

## Memory (decisions, lessons, plans)

- [Explicit memory migration](memory-migration-write.md), [read-only migration observation](memory-migration-observation.md) and [canonical restoration](memory-restore-canonical.md)
- [Memory input and output preflight](memory-input-preflight.md), [checked input](memory-checked-input.md) and [UTF-8 admission](memory-utf8-admission.md)
- [Memory write admission](memory-write-admission.md), [item admission](memory-item-admission.md), [write cost preflight](memory-write-budget.md), [prepared writes](memory-write-preparation.md) and [candidate budgets](memory-candidate-budget.md)
- [Explicit policies on memory commands](memory-command-policy.md) and [publication reads and retained cleanup paths](memory-publication-policy.md)
- [Memory recovery transfer and failure costs](memory-recovery-transfer.md), [legacy Markdown preservation](memory-legacy-retention.md) and [read-only footprint observation](memory-footprint.md)
- [Automatic test cleanup retains fixtures](memory-cleanup-safety.md)
- [Explicit task history retention](history-retention.md)

## State, locking and storage of project files

- [State inspection API](state-paths-api.md) and [shared state-store locking](state-store-locking.md)
- [Store diagnostics API](store-diagnostics-api.md) and [store observation boundaries](store-observation-contract.md)
- [Execution ledger storage boundary](execution-ledger-storage.md)
- [Installer text preservation](install-text-storage.md) and [shared managed text storage](managed-text-storage.md)
- [Plain harness text and encoding](harness-text.md), [generated instruction storage](generation-text-storage.md) and [mode changes and regenerated instructions](mode-text-storage.md)
- Per-file writers: [plan](plan-text-storage.md), [rules](rule-text-storage.md), [team registry](teams-text-storage.md), [session close](session-close-text-storage.md), [handoff date writeback](handoff-text-storage.md), [legacy handoff history](handoff-history-text-storage.md), [handoff reminders](reminder-text-storage.md), [project brief and README](brief-text-storage.md), [feature graph](feature-graph-text-storage.md)
- Audit and environment files: [audit timestamps](audit-text-storage.md), [audit README version fixes](audit-readme-storage.md), [audit ignore and environment example](audit-env-storage.md), [environment example sync](env-sync-text-storage.md), [environment snapshot](env-snapshot-storage.md)
- [Role-store publication and recovery](role-publication-recovery.md) and [provider/slash-command registry errors](agent-registry-recovery.md)

## Agents, providers and integrations

- [Agent benchmark output](agent-bench-output.md) and [interactive CLI stream integrity](agent-chat-stream.md)
- [GitHub account login adapter](github-login.md)
- [Stored OpenAI response retrieval](openai-response-retrieval.md)

## UI review and UI boundary checks

- [UI checks without a login](ui-review-cli.md) and [UI review material and receipt contract](ui-review-api.md)
- [UI review run retention](ui-review-run-api.md), [ledger correlation](ui-review-ledger-api.md), [byte observations](ui-review-observation-api.md), [comparison with an exact target](ui-review-target.md) and [restoring interrupted inputs](ui-review-recovery.md)
- Approval proofs: [signed proof checks](ui-review-authorization.md), [host-pinned policy signatures](ui-review-authority-host.md), [durable policy floor](ui-review-authority-floor.md), [one-time proof use](ui-review-proof-use.md)
- OpenAI dispatch: [submission and response locator](openai-ui-review-dispatch.md), [bound GET observations](openai-ui-review-observation.md), [provider receipt observation](openai-ui-review-receipt.md), [publishing a saved result](openai-ui-review-publication.md)
- [UI boundary policy assessment](ui-boundary-api.md), [scanner](ui-boundary-scanner.md), [Chromium collection](ui-boundary-browser-api.md), [role/task/review contracts](ui-boundary-contracts.md) and [fixture measurement](ui-boundary-trials-api.md)
- [UI information quality](ui-information-quality.md)

## Dated records and design drafts

These keep the reasoning behind a decision or a past measurement. They are not current instructions unless a page above links to them for that purpose.

- [Role / agent / routing v2 — compatibility design draft](role-agent-routing-v2.md)
- [Worktree runtime migration design (2026-09-06)](worktree-runtime-migration.md)
- [State scopes and migration design](state-scopes.md)
- [Interrupted initialization and Windows publication paths (fix record)](storage-init-recovery.md)
- [Memory JSON syntax guard ordering (fix record)](memory-guard-order.md)
- [Legacy memory migration candidate assessment](memory-migration-plan.md)
- [Clean-room evaluations](clean-room-evaluations.md)
- [E2E observation contract](e2e-observation-contract.md), [original E2E smoke observation](e2e-smoke-observation.md), [original migration and handoff acceptance](e2e-migration-handoff.md) and [installed handoff test lifecycle](installed-handoff-lifecycle.md)
