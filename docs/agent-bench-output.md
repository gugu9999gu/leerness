# Agent benchmark output

`leerness agents bench "task" --timeout 60 --json` compares enabled providers.
`--timeout` accepts a whole number from 1 to 3600 seconds (default 60), validated
before provider discovery or execution-ledger writes.

## Codex workspace writes

Use an operator-controlled Ed25519 signing key. Install its **public** key in PEM SubjectPublicKeyInfo format at `.leerness/bench-write-approver.pem` under the operating system account’s home directory, outside the project. On POSIX the home, the key directory and the key must be owned by the account and deny group/other writes. On Windows protect the key and its directory with the account’s ACL. Keep the private key with the operator or approval service, outside the agent’s account or sandbox. Leerness reads only the public key.

Enable the built-in Codex provider and grant at least the `shell-write` tier in the selected workspace. Pin the execution model and use the **same task ID and request text** for the benchmark. For example, in an already authorized workspace:

```sh
leerness agents pin --id T-0042 --provider codex --model gpt-5.5 -- "Update the example table"
leerness agents bench --write --only codex --id T-0042 -- "Update the example table"
```

The CLI displays the workspace, task, pin, model, nonce and expiry. A trusted operator reviews these fields and signs the exact bytes obtained by base64-decoding the stderr line prefixed with `LEERNESS_BENCH_WRITE_APPROVAL `. Enter the base64 Ed25519 signature followed by a newline within 120 seconds. A host that forwards this exchange to an operator can use `--approval-stdin`. Each launch generates a fresh challenge. Retries require a new signature. Generic confirmation switches and past approval records cannot authorize a write.

The final policy and model checks share locks with their respective writers through child creation. Provider discovery runs no version or authentication commands on this path. The built-in adapter resolves Codex from the host’s absolute PATH outside the workspace. It starts Codex with the approved directory, exact model, `workspace-write`, escalation disabled, no additional writable roots or temporary-directory exceptions, and shell network access disabled. The prompt travels on stdin. Codex must support these options and its platform sandbox. Trust the host’s Codex installation, PATH, account permissions and signing service. The recorded model identifies the CLI argument. It does not attest to the model served by a remote endpoint.

Codex applies this sandbox to model-generated shell commands. The host controls its own hooks, MCP services and other integrations. If the execution guard cannot release a lock after creating a child, Leerness withholds the task and stops the child. An unconfirmed termination leaves the pinned attempt open and blocks another launch for the task.

When other providers are enabled, select `--only codex` so the signed write cannot fan out. Default read-only benchmarks keep their existing provider selection and require no signing key. The repository regression suite runs with `npm run test:agents-bench-write`.

## Unicode and bounded collection

Each stdout/stderr stream is decoded independently as strict UTF-8, preserving
characters split across process-output chunks. A final decoder flush rejects an
unfinished character. Invalid bytes fail the provider result; Leerness does not
guess another encoding, insert replacement characters, or reconstruct lost text.
The combined stdout/stderr limit is 1 MiB. Exceeding it fails the result instead of
publishing a silently truncated response. Already-decoded streams are rejected
because their original byte integrity cannot be checked.

Previously, each chunk was converted separately, which could corrupt Korean or
emoji crossing a chunk boundary. The displayed final three lines also supplied
the reported response length. Collection now measures the full accepted output
and keeps a separate, bounded display tail.

| Field | Meaning |
| --- | --- |
| `stdout` | Trimmed final three lines from at most 4096 UTF-16 code units; empty on collection failure |
| `stdoutChars` / `stderrLen` | Decoded UTF-16 code units, including whitespace; an emoji may count as two |
| `stdoutBytes` / `stderrBytes` | Raw bytes observed, separate for each stream |
| `stdoutTruncated` | Display text omits some decoded stdout, including trimmed whitespace |
| `outputComplete` | Both streams closed and decoding/collection completed without error |
| `stdoutSha256` / `stderrSha256` | Digests of complete raw streams, or null when collection is incomplete |
| `errorCode` / `errorStream` | Fixed failure reason and affected stream when known |
| `timedOut` | The collection deadline expired |
| `terminationRequested` / `terminationConfirmed` | A stop was requested / the direct child's exit or close was observed |

Counts are partial observations when `outputComplete` is false. On a size-limit
failure, observed byte counts include the offending chunk; it is not decoded or
included in a digest. A digest establishes local byte identity, not model identity,
meaning, or a claim that the answer is correct. Raw stderr is not displayed or
written into the execution ledger; fixed error messages and counts are used.

## Failures and completion

`ok` requires successful collection, exit code zero, and non-whitespace stdout.
Stderr-only responses fail as `empty_stdout`. Exit-zero banners are not semantic
answers merely because they satisfy this transport check. A nonzero exit can have
complete output and digests while still failing as `process_exit`.

Collection errors include `output_encoding_invalid`, `output_limit`,
`output_chunk_invalid`, `output_stream_error`, `process_error`, and `timeout`.
Each provider contributes exactly one terminal ledger event. Successful peers are
retained if another provider fails; any provider or audit-write failure gives the
bench command exit code 1. `provenance.complete` describes ledger writes only.

Timeout covers process execution and output-pipe closure. Leerness requests that
the direct child stop and waits at most another 250 ms before settling the result
and releasing its pipes. An unconfirmed termination stays explicit; this is not a
guarantee that every descendant process stopped. Ledger/file operations outside
the collector are not covered by this output deadline.

This covers `agents bench`. The interactive chat stream is described in
[agent-chat-stream.md](agent-chat-stream.md), encoding checks in
[encoding-diagnostics.md](encoding-diagnostics.md) and English authoring in
[authoring-language.md](authoring-language.md). It does not repair previously
damaged documents or identify the historical cause of a project's garbled text.

Run the deterministic regression cases with `npm run test:agent-bench-output`.
They use synthetic providers and local Node children, without paid model calls.
