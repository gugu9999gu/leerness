# Memory JSON syntax guard ordering

The original guard-order fix followed 1.36.188. Its regression remains in 2.1.0,
but the memory handlers now use the stronger checked-input path described below.
The historical results are retained separately from the current contract.

## Contract

`decision add/drop`, `lesson save/drop` and `memory restore decisions/lessons`
call `_memoryCommandInput` inside their canonical operation lock before duplicate
or target selection and before domain writes. By default, `_assertMemoryStoreArray`
captures checked canonical/effective legacy bytes and validates active items.
An explicit `--write-policy-json` selects the bounded admission path instead.
The generic `_assertStoreParsable` is not the current memory-handler entry point.
See [checked input](memory-checked-input.md), [item admission](memory-item-admission.md)
and [explicit command policy](memory-command-policy.md).

When that guard detects an existing malformed or blank JSON file, the operation
fails before these handler-domain changes. Duplicate requests and `--force` do
not bypass it. CLI `--json` returns the existing `store_corrupt` error code for
all five handlers, using the same wrapper as add/save. Invalid input arguments
can still fail before the operation lock is entered.

Read-only list fallback, valid duplicate rules, plan restore and positively
missing canonical fallback retain their separate contracts. Invalid canonical
shape, unsupported items and source changes have their own refusal codes; they
are not all classified as JSON syntax corruption.

## Evidence and boundary

`scripts/memory-guard-order-probe.js` executes real CLI processes in owned fixture
directories. Its 44 checks cover both stores, malformed/blank JSON, new/duplicate/
forced writes, matched/unmatched drop/restore, restore aliases, valid mutations,
canonical unknown-field survival on add, and existing read/missing fallback.
Rejected cases compare bytes and mtimes of both stores' canonical, Markdown,
archive and selected task/evidence/handoff files. Fixtures/results are retained
under the printed temporary path for debugging.

In the original recorded trial, before the fix 20/44 passed; afterward 44/44
passed on Windows Node26.3.0. These are historical observations, not a new run.
Independent baseline byte comparison confirmed that failed drops changed archive
files and failed restores changed active Markdown. Probe wiring joins full/core/
fast/command suites; these are entry points, not independent aggregate counts.

This guard-order probe alone does not establish every storage boundary. Current
strict UTF-8, checked source selection, [legacy preservation](memory-legacy-retention.md),
[canonical restoration](memory-restore-canonical.md) and explicit resource policy
have separate contracts and tests. Startup bookkeeping and lock artifacts are
outside this probe's selected domain-file snapshot. No multi-file transaction,
automatic rollback or protection against every external writer is claimed.

The multi-agent consensus writer in `lib/agents.js` still appends to lessons
Markdown separately; it is not covered by this canonical CRUD patch. MCP uses
these CLI handlers, but its own tool result formatting is a separate contract.
