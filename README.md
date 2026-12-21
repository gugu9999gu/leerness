# leerness

Install Leerness 2.1.2 with `npm install -g leerness@2.1.2`. Before updating an existing project, follow the [upgrade and rollback guide](docs/release-candidate-guide.md) on a copy.

```
██╗     ███████╗███████╗██████╗ ███╗   ██╗███████╗███████╗
██║     ██╔════╝██╔════╝██╔══██╗████╗  ██║██╔════╝██╔════╝
██║     █████╗  █████╗  ██████╔╝██╔██╗ ██║█████╗  ███████╗
██║     ██╔══╝  ██╔══╝  ██╔══██╗██║╚██╗██║██╔══╝  ╚════██║
███████╗███████╗███████╗██║  ██║██║ ╚████║███████╗███████║
╚══════╝╚══════╝╚══════╝╚═╝  ╚═╝╚═╝  ╚═══╝╚══════╝╚══════╝
```

> **Persistent project memory, optional evidence checks, and clear handoffs for AI coding agents.**
> Leerness stores context inside your repo as plain files, exposed via CLI + MCP. A recorded `done` status is a declaration; evidence checks run when explicitly requested.

[![npm](https://img.shields.io/npm/v/leerness)](https://www.npmjs.com/package/leerness) · ![MCP tools](https://img.shields.io/badge/MCP--tools-104-blue) · **0 runtime deps** · **0 install scripts** · offline-first · Node ≥ 18 · MIT

**🇰🇷 한국어 전문: [README.ko.md](./README.ko.md)**

Check the published version on [npm](https://www.npmjs.com/package/leerness) and read the [latest GitHub release notes](https://github.com/gugu9999gu/leerness/releases/latest).

If you are upgrading from 1.x, the changes introduced in 2.0.0 affect hooks and JSON consumers. Ordinary handoff reads no longer record sessions or run environment diagnostics, default JSON can omit diagnostics, and `doctor.healthy` can be `null`. See the [2.0.0 compatibility and recovery notes](docs/release-notes-2.0.0.md). Installing a package does not by itself update project instructions or restore project data.

---

## Try it in 30 seconds

In an initialized project, the default home for shared session memory is the project’s `.leerness/` directory. During writable work, the agent records a decision with `leerness decision add`, a reusable fact with `leerness lesson save`, or the current task’s evidence and next step with `leerness task update`. Include the task ID when applicable. Another agent in the same checkout can run `leerness memory search "<term>"` immediately, even while the first session is open. With MCP, use `leerness_context_packet` with `includeMemory: true` and a task ID or `memoryQuery`. Agents select which facts to record. Read-only sessions can consult those records.

For a read-only project handoff in Claude Code or Codex, use the [standalone skill without npm](docs/standalone-skill.md).

The commands below use the version installed above. For a one-off run with `npx`, specify the same package version if you need reproducible results.

```bash
leerness init . --yes   # adds .leerness/ memory + guard files to your project
leerness handoff .      # reads stored project context
```

`init` preserves existing Git hooks by default. Opt in to the handoff pre-commit hook with `leerness init . --yes --enforce` or `leerness enforce install`. That hook requires `leerness handoff . --record` within the last 24 hours; ordinary `handoff .` only reads. Existing installed hooks remain active until explicitly removed with `leerness enforce remove`.

Since Leerness 2.0.0, ordinary `handoff`, `handoff --compact` and `handoff --json` read stored context without session or freshness writes, environment/provider inventories, or automatic workspace migration. This applies on the first read without a Leerness cache too; it is not a timing guarantee. Use `handoff --record` when presence or a freshness receipt is required, `handoff --inspect` for diagnostics, and `handoff --writeback` only when automation explicitly needs legacy state updates. `--no-record` suppresses recording. A session that has only read is invisible to other sessions, so an empty session list does not prove nobody else is working. See [the exact flag effects and read limits](docs/lean-readonly.md).

For an existing project using `.harness/`, ordinary commands leave it in place. Writes that require conversion report how to proceed. Inspect an isolated project copy first with `leerness migrate-workspace-dir <project-copy> --dry-run`; use `--full-backup` in place of `--dry-run` to authorize the retained copy for this migration. The migration retains the legacy tree in ignored `.leerness-backup/` after canonical copies and hashes verify, preserves an existing structured-state substrate, remaps old observability runs, and rewrites operational path references. It refuses independently live conflicting state, an existing backup destination, or escaping links/junctions. Retain hidden files, untracked originals and all existing backups; Git alone may not contain them. Follow the [upgrade and recovery procedure](docs/release-notes-2.0.0.md#upgrade-with-originals-preserved).

By default, `init`, `update` and `migrate` save existing installation candidate files, regular files directly inside `.leerness/`, and the manifests and READMEs of the selected skills. The manifest lists the selected paths. Nested review evidence, temporary outputs and other unselected subdirectories stay in the project. Use `leerness migrate . --full-backup` to include the workspace tree and legacy candidates, or add `--plain-backup` to that command for the unpacked full layout. Used alone, `--plain-backup` only changes the format. Each invocation needs its own `--full-backup`. Delegated updates stop before migration if the selected CLI cannot confirm this policy. Full snapshots retain the usual exclusions for the archive itself, `.git`, `node_modules` and symlinks. An up-to-date installation can skip creating a snapshot.

Read the small files under `files/`. If the snapshot includes `restore.cjs`, run `node "<snapshot>/restore.cjs" "<new-directory>"` to restore all selected files under `<new-directory>/files/`. Keep the snapshot together. Identical compressed blocks can share space with the preceding snapshot in the same group, and each snapshot restores independently. `--keep N` (default 10) rotates installation, compact full and plain full snapshots separately.

For Gemini CLI, `leerness init .` creates a project-local `GEMINI.md` that imports `AGENTS.md`. In an existing Leerness project, preview the changes with `leerness adapter gemini --dry-run` and apply them with `leerness adapter gemini`. The adapter preserves your instructions and leaves global and MCP settings alone. See [agent integration](docs/interoperability.md).

For Cursor, `leerness adapter cursor --path .` preserves existing project hooks and generates a local `sessionStart` bridge that maps the host's session address to `LEERNESS_SESSION_ID`. Verify hook execution and rule applicability in the actual installed editor before relying on them. If the host supplies no session identity, provide one explicitly. Request `handoff --record` when a receipt is required.

Your project now has agent-independent memory. To see the flagship feature — catching a false "done" claim:

```bash
leerness task add "Implement payment API"   # prints the new id, e.g. T-0002 — use it below
leerness task update T-0002 --status done --evidence "payment.js implemented + tested"
leerness verify-claim T-0002   # exit 1 — payment.js does not exist. Claim rejected.
```

Now write the implementation and record evidence, then run the **same** `verify-claim T-0002` again. A successful check means the applicable evidence checks passed; creating a file alone does not prove that the payment API works.

> Tip: test counts are static declaration-pattern heuristics, not execution or coverage proof. Add `--run-tests --test-cmd "<your trusted test command>" --json` to check the selected command's exit status and supported reporter output. `evidenceLevel: "executed"` includes failed runs; inspect `ok`, `reasons`, and `run` together. `semanticVerified` remains `false`. See [verification evidence and runnable examples](docs/verification-evidence.md) for skipped runs, unparsed output, and reporting limits.

> Want a smaller footprint? `leerness init . --minimal` installs only the core memory + verification files instead of the full set.

---

## No terminal? Let your AI run it

You never have to type a command yourself. Paste this into Claude Code, Cursor, Codex, or any coding agent:

> Set up leerness in this project by running `npx -y leerness init . --yes`. Follow my existing project rules and use the host agent's planning and test tools. Read `leerness handoff .` when project context is needed, select verification commands for the work's actual acceptance criteria, and use `leerness session close .` when a handoff needs recording. Keep my custom instructions and backups.

The agent installs and operates it for you. Newly generated AGENTS/CLAUDE/Cursor/Copilot guidance makes Leerness tools optional unless an actual owner or project policy requires them. Retained custom text and existing rules remain authoritative. Existing instructions need an explicit, rehearsed project migration; external editor applicability needs its own check.

Connect an MCP client such as Claude Desktop to one of these servers to read a handoff or check a task's evidence. Request `tools/list` on that connection to see the available tools.

- `leerness mcp serve` uses the default `full` profile with 104 tools.
- `leerness mcp serve --profile core` exposes 22 tools.

Explicit-input rule applicability advisory: [`rule assess` and `leerness_rule_assess`](docs/rule-applicability.md). This does not change existing rules or gates.

Optional interface: [`memory-migration inspect` and its MCP tool](docs/memory-migration-observation.md) inspect and recheck bounded legacy migration candidates without writing files.

Optional interface: [explicit memory migration](docs/memory-migration-write.md) retains original Markdown before CLI `prepare`, `apply` and `rollback` steps. Each write command requires `--confirm`.

Optional behavior: [memory item admission](docs/memory-item-admission.md) rejects unsupported writer items before duplicate checks or publication, preserving original domain files on rejection.

Optional [memory command policies](docs/memory-command-policy.md) apply explicit resource limits to CLI/MCP decision and lesson writes before candidate serialization. Operating defaults remain unchanged.

Optional API: [memory candidate budgets](docs/memory-candidate-budget.md) measure caller-supplied JSON against explicit limits without enabling writer limits or granting write permission.

Optional API: [memory footprint observation](docs/memory-footprint.md) checks bounded file bytes and recovery metadata without exporting content or enabling writer limits.

Optional interface: [`review-snapshot candidate|compare --stdin` and `leerness_review_snapshot`](docs/review-snapshot-transport.md) compare caller-supplied snapshot bindings without source inspection, persistence, model calls or review approval.

---

## Claude and Codex already have memory. Why leerness?

Built-in harnesses remember what the AI **said**. leerness verifies what the AI **did** — and keeps working when you switch agents.

| | Built-in (CLAUDE.md, agent memory) | leerness |
|---|---|---|
| Memory | per-agent, free-form notes | structured tasks / decisions / lessons / rules — agent-independent files in your repo |
| "Done" claims | trusted as written | **optional evidence checks**: `verify-claim --require-evidence` checks supplied claims and rejects missing evidence. Recording `done` alone does not verify completion |
| Switching agents (Claude → Codex → Cursor) | context lost | same `.leerness/` state, same one-call handoff |
| Secrets · encoding · drift guards | none | `scan secrets` · `encoding check` · `drift check --auto-fix` — CI-ready |
| Lock-in | one vendor | any agent, any language, 0 runtime dependencies |

---

## Role-first model routing and fallback

Roles remain stable while providers and models are replaceable execution resources. Configure a role with a primary executor, ordered candidates, and a fallback policy, then resolve the current task against separate installation, opt-in, authentication, entitlement, quota, reachability, and policy signals:

```bash
leerness roles set coder --provider codex --model gpt-model-id \
  --candidate claude:claude-model-id --policy balanced
leerness roles validate --json
leerness agents resolve "implement the API" --role coder --json
leerness agents fallback provider "implement the API" --role coder \
  --provider claude --model claude-model-id --approved-by owner --json
leerness agents history --json
```

Resolution never silently executes a fallback. Each applied choice is bound to the role-store and availability revisions it inspected. High-risk substitutions require a visible approver, lowering detected high risk requires both `--approved-by` and `--reason`, and high-risk review is selectable only when different families can be inferred from concrete model IDs. `dispatch` and `fallback` normally prepare or record a choice with `executed:false`. Role-free `agents multi --execute` and `agents bench` can spawn opted-in external CLIs and record their outcomes. Both reject `--role`. Codex benchmark writes require an execution pin for the exact task, the shell-write tier, and a fresh operator signature. The child starts in the approved workspace with the workspace-write sandbox. [Codex benchmark write setup](docs/agent-bench-output.md#codex-workspace-writes)

---

## Make it enforced, not optional

Before changing a multi-agent project's storage, inspect its actual workspace and proposed
Git-private/common scopes with `leerness state inspect . --json`. It is read-only: no data
migration, runtime activation, or provider calls. See [the state inspection API](docs/state-paths-api.md)
and [the staged architecture plan](docs/state-scopes.md).

`leerness state compatibility . --json` separately checks whether the observed runtime
layout permits this client's legacy writes. It creates no state and exposes bounded
failure reasons. This is a pre-migration compatibility guard, not a migration or a way
to stop older clients. See [the compatibility API and limits](docs/runtime-compatibility-api.md).

By default leerness is **cooperative**: your AI agent runs the commands because CLAUDE.md / AGENTS.md tell it to. A determined agent could skip them. To turn the guideline into a guardrail:

```bash
leerness ci init          # writes .github/workflows/leerness-gate.yml — runs `leerness gate` on every PR
```

Commit the generated workflow. It pins the Leerness version, requests `contents: read`, and cancels superseded runs. To block a merge on failure, configure GitHub branch protection to require its `gate` job.

The generated workflow runs the five default gate checks. To check the evidence for every completed task in CI, add `--claims` to its gate command. This sixth check uses the same static rules as `verify-claim` and applies the repository's claims baseline, if present. A failure outside that baseline fails the gate. A completed claim has tracker status `done`, `completed`, `verified` or `완료`, ignoring case and optional brackets such as `[완료]`. Functional correctness still needs tests for the task's acceptance criteria.

For a mature repository that predates strict claim verification, do not rewrite historical evidence merely to make the gate green. Create an explicit, reviewed debt boundary instead:

```bash
leerness verify-claim baseline create --before T-0123 --yes
leerness verify-claim --all          # applies exact-match legacy debt policy
leerness verify-claim --all --raw    # ignores the baseline and audits raw verdicts
```

The baseline stores no replacement evidence. It accepts only failures before the named tracker row whose **complete row and failure reasons still match their SHA-256 fingerprint**. A changed legacy row, a newly failing task, an entry at/after the boundary, or a corrupt baseline fails closed. `verify-claim <T-ID>` always remains raw for focused audits. Creation is one-shot: the CLI refuses to recalculate or overwrite an existing baseline, so a changed historical row cannot be relaundered by rerunning the command. The tracked `.leerness/claims-baseline.json` is repository policy, not a signature against a malicious repository writer: protect any removal or replacement with ordinary branch review and CODEOWNERS when the threat model requires that separation.

For read-only `verify-claim --all`, completed claims share one Git working-tree snapshot taken when the first claim needs it. A sweep with `--run-tests` or `--referee` reads Git per claim because those commands can change files during the sweep. A single-task check continues to read Git for itself.

For secrets, pair the gate with a **dedicated scanner** in the same workflow. `scan secrets` gives your agent the same signal locally; a dedicated scanner is the hard-guarantee layer:

```yaml
# add to .github/workflows/leerness-gate.yml (or a separate job)
- uses: gitleaks/gitleaks-action@v2                 # dedicated scanner — the hard-guarantee layer
- run: npx leerness@<pinned-version> scan secrets . --json   # same check your agent runs locally
```

---

## Low-risk by design

**MIT · 0 runtime dependencies · offline-first**, and all state is plain files in *your* repo. Lock-in is near zero — if it doesn't earn its place, remove the tool and your `task` / `decision` / `lesson` files stay exactly where they are. **Pin a version** in CI so the gate's verdict can't change from a silent upgrade.

---

## What is inside (the 60-second tour)

- **Memory** — `task` / `plan` / `decision` / `lesson` / `rule`: canonical JSON + markdown projections, archive/restore.
- **Handoff** — `handoff` (session start context) · `session close` (closing report). Survives agent swaps.
- **Verification** — `verify-claim` (evidence vs reality, stub/fake-test/inflated-count detection, `--run-tests --test-cmd` for any language; `--all` checks every completed claim for CI; `baseline create --before <T-ID> --yes` isolates fingerprint-bound legacy debt; `--raw` audits the original verdicts) · `contract verify` (spec ↔ impl) · `gate` (one-call CI gate).
- **Audit** — `audit` · `lazy detect` · `drift check` keep the workspace honest over time.
- **Security** — `scan secrets` (committed-secret detection) · `encoding check` (BOM/CP949) — also runs at `session close`.
- **Visualize** — Open the self-contained `leerness.html` from `leerness graph --html --path .` offline. Use the eight views for triage, Git worktrees and branches, folder volume, file hierarchy and dependencies, roadmap, memory, operations, and saved documents. Press 1–8 to switch views, / to search, and F to fit the node tree. CLI buttons copy commands. Large repositories show a partial inventory (1,800 files, five levels) and mark worktrees whose status was not sampled. Local environment files are excluded except `.env.example`. Credential-bearing documents are withheld. Optional tracked auto-refresh uses `LEERNESS_AUTO_GRAPH=1 leerness handoff . --writeback`.

Full command reference, workflows, and architecture: **[README.ko.md](./README.ko.md)** (Korean) · `leerness commands` · `leerness help`.

## More opt-in tools

- Assigned-reviewer results record why a check failed, the required outcome and the acceptance checks. `review-feedback start|submit|show` freezes the criteria and finding history, and ends repeated rounds without progress, or a spent budget, as a decision request. Reviewers can be ordered stages (for example first and final, each in a new session); a NO GO shows each criterion's state, the remaining rounds and the next command in the project language. [Setup, examples and scope](docs/review-feedback.md).
- Explicit local storage API for review batches: [ownership generations, snapshots, CAS and recovery](docs/review-control-api.md). It does not run or approve reviews.
- To keep Korean explanations while writing new harness files in English, set the [authoring language](docs/authoring-language.md). Existing records are not translated.
- [Scoped context reading](docs/context-reading.md) has workers and reviewers reuse the current rules and their assigned task instead of rereading everything; source and verification evidence are still checked. Existing projects get it after a harness update.
- Installer and update writes (README, configuration, line merges, migration report) stop on invalid characters or a detected concurrent edit, keep valid multilingual text and existing settings, and report the earlier steps that finished. `init`, `migrate` and `update` do not create `.env` files. [Write checks and scope](docs/install-text-storage.md).
- Installation does not ask to "activate CLI agents": Codex, Claude Code and other hosts read the generated project instructions and adapters. `LEERNESS_ENABLE_*` values from an earlier agent-delegation setup are kept during install and update.
- Check UI copy and review results without a login: `ui scan` and `ui review packet|assess` ([usage](docs/ui-review-cli.md)).
- Plain-language work reports: `leerness toggle set plain-language-reporting on` in an installed project (off by default); a one-off request to explain simply does not change the setting. The [duplicate-information check](docs/ui-information-quality.md), `leerness ui information --stdin --json`, reviews supplied screen metadata and separates candidates from undecidable items without deleting or approving anything.
- Test planning and focused runs ([inputs and limits](docs/test-execution-plan.md)): `test-plan assess` orders declared failing, related and required final checks and lists unrun items without running them. `test-plan probe`, `http-probe` and `firestore-probe` check a local port, a local HTTP response, or the shape of a local Firestore rules response (optionally against the ports the Firebase hub reports). `test-plan script-probe` confirms that a named npm script exists and rejects unverified filter options. `test-run node` runs exactly one named `node:test` case and refuses zero or several matches; `test-run npm-script` runs one npm script with the hashes from a prior `script-probe`; `test-run suite-list` observes whether a case appears in a suite's `--list` output. None of these proves a service's identity or that a suite passed.
- Server adapter that confirms a GitHub login account: [setup, connection and how it differs from approval](docs/github-login.md). App registration, browser-session linking and per-target approval are not built yet.

## Links

- npm: https://www.npmjs.com/package/leerness
- Site & release videos: https://leerness.com
- Changelog: [CHANGELOG.md](./CHANGELOG.md)
- How this gets tested — methodology, results, and limitations: [docs/clean-room-evaluations.md](./docs/clean-room-evaluations.md)
- Quality terms (QA, QC, gate, RCA, CAPA, traceability) mapped to the commands that do them, what may block, and what is not built yet: [docs/quality-system.md](./docs/quality-system.md)
- Optional interface: [review-checkpoint CLI/MCP advisory](./docs/review-checkpoint-transport.md) (`leerness_review_checkpoint`, included in the 2.0.0 package). It does not approve work or call a model.
- Every document in `docs/`, grouped by topic: [docs/README.md](./docs/README.md)
- Interoperability (MCP · ACP stance · state substrate): [docs/interoperability.md](./docs/interoperability.md)
- Contributing & test tiers (`test:fast` / `test:core` / `npm test`): [CONTRIBUTING.md](./CONTRIBUTING.md)
- Complete local suite with bounded concurrency: `npm run test:parallel` from a source checkout.

## License

MIT

<!-- leerness:project-readme:start -->
## Leerness Project Harness

이 프로젝트는 Leerness v2.1.2 하네스를 사용합니다. 호스트 에이전트의 계획·검토·테스트 도구를 재사용합니다. `leerness handoff`·`leerness check`·`leerness audit`·`leerness session close`는 관련이 있거나 명시적으로 선택했거나 적용되는 현재 사용자·프로젝트 규칙이 요구할 때만 사용합니다. 완료 주장에는 실제 근거가 필요하며 명령과 쓰기는 해당 범위의 승인이 필요합니다.

### 정체성 — AI 에이전트 운영 레이어

Leerness 는 **실행기/코딩 에이전트가 아니라**, 어떤 AI 코딩 에이전트(Claude Code · Codex · Cursor · Goose 등) 위에도 얹는 **범용 운영 레이어**입니다. 5개 공통 계층을 제공합니다:

- **기억(Memory)** — 프로젝트 상태/결정/진행을 `.leerness/` 에 영속화
- **정책(Policy)** — 8단계 권한 등급 + enforce (read-only→publish), MCP 호출 게이트
- **인수인계(Handoff)** — 에이전트 간 컨텍스트 표준 전달 + `get_project_context` 1콜 온보딩
- **검증(Verification)** — 근거 기반 완료 검증으로 허위 완료 감지 (권고; CI 게이트 필수화 시 차단)
- **감사(Audit)** — drift/idempotency/secret/encoding 자동 감사 (self-heal: drift·idempotency --auto-fix, encoding --apply; secret 은 감지 전용)

AGENTS.md(정적 지침)을 **대체하지 않고 보완**합니다 — 정적 규칙은 AGENTS.md, 동적 상태·검증·인수인계는 leerness. 정체성 조회: `leerness about` (MCP `leerness_about`).

### Core Commands

```bash
leerness handoff .            # 세션 시작 컨텍스트 자동 로드
leerness status .             # 설치 상태
leerness verify .             # 필수 파일 검증
leerness audit .              # 일관성·계획-진행 정렬 감사
leerness scan secrets .       # 시크릿 패턴 스캔
leerness encoding check .     # UTF-8 / BOM / NUL / .bat 인코딩 검사
leerness lazy detect .        # 게으름 방지 자동 평가
leerness memory search "키"   # 결정/이력 검색
leerness session close .      # 세션 종료 + handoff 자동 작성
leerness update .             # 자동 버전 감지 + 마이그레이션
```

### Memory Surface CRUD (5 surfaces × add/list/drop)

```bash
# Tasks
leerness task add "T-9999 작업 제목"
leerness task list --json
# Decisions
leerness decision add "결정 제목" --reason "이유"
leerness decision list --query "키워드"
# Rules (영구 자연어 룰)
leerness rule add "매 commit마다 changelog 갱신" --trigger every-commit
leerness rule list
# Plan (milestones)
leerness plan add "M-XXXX 계획" --next "다음 단계"
leerness plan list
# Lessons (영구 교훈)
leerness lesson save "교훈 본문" --tag perf
leerness lesson list --query "키워드"
# DELETE → RESTORE
leerness memory archive list . --query "키워드"
leerness memory restore decision <date|title>
```

### MCP server (외부 AI 통합)

Leerness v2.1.2는 stdio JSON-RPC MCP server를 내장합니다 — Claude Code · Cursor · Codex CLI 등 외부 AI에 **104개 도구**를 노출:

```jsonc
// 카테고리별
// • Core: handoff / drift_check / audit / health / verify_claim / contract_verify
// • Memory READ:  task_list / decision_list / lesson_list / plan_list / rule_list / memory_status
// • Memory WRITE: task_add / decision_add / lesson_save / plan_add / rule_add
// • Memory DELETE: task_drop / decision_drop / lesson_drop / plan_remove / rule_remove
// • Skill: skill_match / skill_list / skill_search / skill_info / skill_suggest
// • Insight: lessons / brainstorm / retro / benchmark / lazy_detect
// • Workflow: session_close / agents_list / task_export / env_check / usage_stats / reuse_map / whats_new

// MCP server 실행: leerness mcp serve
// tools/list 응답: 104 도구
```

### Autonomous mode (자율 모드)

`<<autonomous-loop-dynamic>>` 신호는 적용되는 현재 규칙 안에서 범위가 정해진 개발 반복을 요청할 수 있습니다.
관련 변경과 실제 테스트를 선택합니다. 신호·테스트 통과·session close는 배포 승인이 아니며, npm 게시·Git 태그·main push·다음 라운드 예약은 해당 작업과 대상을 명시한 승인이 필요합니다.

현재 사용 중인 하네스 버전: **2.1.2**.

### 성능 가이드

- `leerness handoff .` — 필요한 프로젝트 컨텍스트 조회
- `leerness memory status --json` — 메모리 상태 조회
- `leerness task list --json` — 작업 목록 조회
- `leerness drift check --json` — 명시적으로 선택한 정합성 진단
- MCP `tools/list` — 사용 가능한 도구 목록 조회
- 실행 시간은 데이터·환경·캐시 상태에 따라 달라집니다. 필요한 명령만 선택하고 같은 조건에서 직접 측정합니다.

### 빠른 시작

```bash
# 1. 설치 (글로벌)
npm install -g leerness

# 2. 프로젝트에 하네스 설치
cd my-project && leerness init . --yes --skills recommended

# 3. 필요한 경우 컨텍스트 읽기
leerness handoff .            # 컨텍스트 자동 로드

# 4. 기록이 필요한 경우 마감 도구 선택
leerness session close .      # 9 카테고리 + 룰 검증 + 다음 라운드 추천

# 5. release 자동화 (main 자동 push 포함)
leerness release pack --close --auto-main-push
```

### Planning Files

- `.leerness/plan.md`: 전체 목표, milestone, 제외/드랍 범위
- `.leerness/progress-tracker.md`: 요청 단위 상태와 증거
- `.leerness/current-state.md`: 지금 이어서 할 작업
- `.leerness/session-handoff.md`: 다음 세션 인수인계 (자동 작성)
- `.leerness/lessons.md` / `decisions.md` / `rules.md`: 영구 메모리 (5 surface)

Last synced by Leerness v2.1.0: 2026-12-01
<!-- leerness:project-readme:end -->
