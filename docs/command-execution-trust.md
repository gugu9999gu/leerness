# Stored command execution

Project files can describe a reproduction or verifier command, but copying a
receipt or calibration into a checkout does not approve its execution on this
machine. Review the command and the project code before approving it.

`bugfix start T-0001 --repro "node probe.cjs" --expect-bad "BAD_SIGNAL"`
runs the explicitly supplied command and, when the baseline is valid, records
approval for subsequent completion checks in this project. For an existing
receipt, inspect `bugfix list`, then use
`bugfix trust T-0001 --repro "node probe.cjs"` with the exact stored command.

`referee add` approves the explicitly supplied `--check`, `--good`, `--bad`
and `--expect-bad` definition. To approve an existing definition on a new
machine, pass those same flags to `referee verify <id>`. Without a matching
approval, calibration and required referee checks refuse execution.

Approvals are stored outside the repository, in the operating system's
per-user Leerness state directory under `command-trust`. They bind the project
directory identity, command kind, identifier and exact definition. Copying a
project, changing its command definition or using another machine requires
approval again. Approval is not a sandbox or a hash of all executable project
code; commands may execute the project's current code. Do not reuse approval
for a checkout whose code you no longer trust.

`verify-claim --run-tests` reports stored configuration or inferred npm test
commands as skipped. Select the command explicitly with, for example,
`verify-claim T-0001 --run-tests --test-cmd "npm test"`. A skipped command is
not evidence that tests passed. Existing runtime permission checks still apply.

# Other audit repairs

`init` preserves Git hooks by default. Use `init --enforce` or `enforce install`
to select the pre-commit handoff requirement. Existing installed hooks stay
active until `enforce remove` is explicitly selected.

Malformed, truncated or duplicate task rows now stop task reads and writes
instead of silently appearing as an empty tracker. Repair or restore the source;
a missing tracker remains distinct from an existing empty or damaged file.

A changed lease target is reported in `unresolvedTargets`. It keeps its stored
ownership protection while its owner can release it by lease ID and unrelated
files can still be leased. Unsafe acquisition targets remain rejected.

If a lock release fails before detachment, a later operation in the same
process retries that release without replaying the earlier callback. The
error marks `mutationMayHaveApplied`; inspect the state before retrying the
mutation itself. Once the owned lock is safely detached and its empty cleanup
directory alone remains, the completed mutation returns success. Ownership
loss or unexpected files in the cleanup directory still fail closed.

Generated guidance records exact normalized template hashes and lengths in the
installation manifest. Updates replace matching generated prefixes and retain
custom suffixes. A mismatching recorded prefix remains user content. For
installations without provenance, a bounded catalog recognizes exact templates
from the published 1.36.165 package; unknown layouts are preserved. Cursor
policy overrides retain their existing preservation rules. Manifest provenance
is published after core guidance writes, and original migration backups remain.
