> **English version: [README.md](./README.md)** — 영어권 우선 정책에 따라 첫 화면은 영문이며, 이 문서가 한국어 전문입니다.

Leerness 2.1.2를 설치하려면 `npm install -g leerness@2.1.2`를 실행하세요. 기존 프로젝트를 업데이트할 때는 먼저 사본에서 [업그레이드 및 복구 절차](docs/release-candidate-guide.md)를 확인하세요.

# leerness

Claude Code와 Codex에서 npm 설치 없이 기존 프로젝트를 인수인계하려면 [독립형 Skill 설치와 사용법](docs/standalone-skill.md)을 참고하세요.

```
██╗     ███████╗███████╗██████╗ ███╗   ██╗███████╗███████╗
██║     ██╔════╝██╔════╝██╔══██╗████╗  ██║██╔════╝██╔════╝
██║     █████╗  █████╗  ██████╔╝██╔██╗ ██║█████╗  ███████╗
██║     ██╔══╝  ██╔══╝  ██╔══██╗██║╚██╗██║██╔══╝  ╚════██║
███████╗███████╗███████╗██║  ██║██║ ╚████║███████╗███████║
╚══════╝╚══════╝╚══════╝╚═╝  ╚═╝╚═╝  ╚═══╝╚══════╝╚══════╝
```

> **어떤 언어, 어떤 AI 에이전트로 작업하든 — "증거 없이는 끝났다고 말할 수 없게" 만드는 AI 코딩 운영 레이어.** 코드를 대신 쓰는 도구가 아니라, AI 에이전트의 **기억·인수인계·검증·감사·보안 가드**를 프로젝트에 영속화하는 CLI + MCP 서버입니다.

[![npm](https://img.shields.io/npm/v/leerness)](https://www.npmjs.com/package/leerness) · ![MCP tools](https://img.shields.io/badge/MCP--tools-104-blue) · **런타임 의존성 0** · **install-script 0** · offline-first · Node ≥ 18 · MIT

[npm 패키지](https://www.npmjs.com/package/leerness)에서 배포 버전을, [최신 GitHub 릴리스](https://github.com/gugu9999gu/leerness/releases/latest)에서 변경 내역을 확인할 수 있습니다.

1.x에서 업그레이드하는 경우에는 2.0.0부터 달라진 훅과 JSON 동작을 확인하세요. 일반 handoff는 세션 기록·환경 진단을 생략하며, 기본 JSON에 진단 필드가 없거나 `doctor.healthy`가 `null`일 수 있습니다. 패키지 설치와 기존 지침·프로젝트 데이터의 복구 절차는 [2.0.0 호환성·업그레이드·롤백 안내](docs/release-notes-2.0.0.md)를 참고하세요.

기본 `init`·`update`·`migrate` 백업에는 기존 설치 대상 파일, `.leerness/` 바로 아래의 일반 파일, 선택한 스킬의 설정과 README가 들어갑니다. 실제 경로 목록은 스냅샷의 매니페스트에서 확인할 수 있습니다. 하위 검수 자료와 임시 산출물 등 선택되지 않은 폴더는 프로젝트에 그대로 둡니다. 작업 폴더 전체와 기존 설치 후보까지 보관하려면 `leerness migrate . --full-backup`, 압축하지 않은 전체 백업이 필요하면 `--full-backup --plain-backup`을 사용하세요. `--plain-backup`만 주면 설치 대상 백업의 형식만 바뀝니다. 전체 백업은 실행할 때마다 따로 요청해야 합니다. 업데이트를 위임할 CLI가 이 정책을 지원하는지 확인할 수 없으면 마이그레이션 전에 중단합니다. 전체 모드에서도 아카이브 자신, `.git`, `node_modules`, 심볼릭 링크는 기존과 같이 제외됩니다. 이미 최신 상태여서 적용할 변경이 없으면 백업 생성을 건너뛸 수 있습니다.

작은 파일은 `files/`에서 읽을 수 있습니다. 스냅샷에 `restore.cjs`가 있으면 `node "<스냅샷>/restore.cjs" "<새 폴더>"`로 선택된 파일을 `<새 폴더>/files/`에 복원하세요. 스냅샷은 폴더 단위로 보관합니다. 같은 그룹의 연속 스냅샷은 동일한 압축 블록을 공유할 수 있고 각각 독립적으로 복원됩니다. `--keep N`(기본 10)은 기본 설치 백업, 압축 전체 백업, 비압축 전체 백업에 따로 적용됩니다.

---

## leerness가 뭔가요?

AI 코딩 에이전트(Claude Code, Cursor, Codex, Aider, Goose 등)는 코드를 잘 쓰지만 세 가지 약점이 있습니다.

1. **기억하지 못합니다** — 세션이 바뀌면 현재 상태·결정·다음 작업을 잊습니다.
2. **거짓 완료를 선언합니다** — 증거(파일·테스트·로그) 없이 "완료했습니다"라고 말합니다.
3. **표준이 없습니다** — 여러 에이전트 간 인수인계, 보안/인코딩 점검, 드리프트 관리가 제각각입니다.

leerness는 이 문제들을 해결하는 **외부 운영 substrate**입니다. 어떤 에이전트 위에도 얹어, 프로젝트의 상태를 `.leerness/` 파일로 영속화하고 CLI · MCP 도구로 노출합니다. 기본 상태에서는 외부 모델을 임의 호출하지 않습니다. 다만 사용자가 `agents multi --execute`, `agents bench` 같은 실행 명령을 명시하면 opt-in 된 외부 CLI를 시작하고 실제 실행 결과를 원장에 기록할 수 있습니다.

---

## 해결하는 문제

| 문제 | leerness의 해법 |
|---|---|
| 세션 간 맥락·결정·다음 작업 유실 | `task`/`decision`/`lesson`/`plan`/`rule` 메모리를 영속화하고, 세션 시작 시 `handoff` 1콜로 회수 |
| 증거 없는 "완료" 주장 | `done`은 기록된 상태이며 검증 완료가 아닙니다. 명시적으로 실행한 `verify-claim --require-evidence`가 누락 증거와 주장을 검사하고, `lazy detect`가 문제를 알립니다 |
| Claude → Codex → Cursor 교체 시 맥락 소실 | 필요할 때 handoff 조회와 session close 기록을 선택해 에이전트 독립 인수인계 |
| 하드코딩 시크릿 · 인코딩 깨짐(BOM/CP949) | `scan secrets`, `encoding check` 자동 감지 (CI 게이트) |
| 워크스페이스 노화(drift)를 에이전트가 모름 | `drift check [--auto-fix]` 점수화 + 자동 회복 |
| 명세 ↔ 구현 불일치 | `contract verify spec.md impl.js` 함수/필드 일치 검사 |
| 여러 AI CLI의 역할/분배 표준 부재 | `agents`/`roles`/`team` 오케스트레이션(기본 opt-in, dispatch는 실행이 아닌 명령 생성) |

---

## 도입 부담이 낮은 설계

MIT, **런타임 의존성 0**, offline-first, 모든 상태가 *당신의* 저장소 안 평문 파일입니다. lock-in 이 거의 없어 — 값을 못 하면 도구만 빼도 `task`/`decision`/`lesson` 파일은 그대로 남습니다. CI 에서는 **버전을 핀**하세요 — 조용한 업그레이드로 게이트 판정이 바뀌지 않습니다. (시크릿은 gitleaks/trufflehog 같은 전용 스캐너와 병행하세요 — `scan secrets` 는 에이전트가 로컬에서 보는 것과 같은 신호를 주는 편의 레이어입니다.)

---

## 빠른 시작

설치한 프로젝트에서는 `.leerness/`가 세션 간 공유 기억의 기본 저장소입니다. 쓰기가 허용된 작업에서 에이전트는 합의한 결정을 `leerness decision add`, 다시 쓸 사실·교훈을 `leerness lesson save`, 검증 근거와 다음 행동을 `leerness task update`로 기록합니다. 관련 작업 ID가 있으면 함께 적습니다. 첫 세션이 열려 있는 동안에도 같은 작업 폴더의 다른 에이전트가 `leerness memory search "<검색어>"`로 기록을 찾을 수 있습니다. MCP에서는 `leerness_context_packet`에 `includeMemory: true`와 작업 ID 또는 `memoryQuery`를 지정합니다. 에이전트가 공유할 사실을 골라 기록하며, 읽기 전용 세션은 기존 기록을 조회합니다.

문서 첫머리의 명령으로 버전을 고정해 설치한 뒤, 프로젝트 폴더에서 필요한 명령을 실행하세요. 기존 사용자·프로젝트 규칙을 우선합니다.

```bash
# 프로젝트 초기화 (.leerness/ 거버넌스 문서 + .claude/.cursor/.github 어댑터 생성)
# 기본 init은 기존 Git 훅을 보존함. 훅 설치 선택: leerness init . --enforce 또는 leerness enforce install
# 설치한 훅은 최근 24시간 내 `leerness handoff . --record`를 요구함. 기존 훅 해제: leerness enforce remove
leerness init .

# 맥락이 필요할 때 조회 — 기록·진단 효과는 선택한 버전에 따라 다름
leerness handoff .

#   ... 에이전트가 작업 ...
leerness task add "사용자 인증 API 구현"
leerness gate .                 # verify + audit + scan secrets + encoding + lazy 통합 게이트

# 마감·인수인계 기록이 필요할 때 명시적으로 실행
leerness session close .
```

2.0.0부터 일반 `handoff`, `handoff --compact`, `handoff --json`은 저장된 맥락을 읽으며 세션·freshness 기록, 환경/provider 목록 조회, 자동 워크스페이스 마이그레이션을 수행하지 않습니다. Leerness 캐시가 없는 첫 조회에도 같지만 실행 시간 보장은 아닙니다. 세션 존재·freshness 영수증이 필요하면 `--record`, 진단은 `--inspect`, 구형 자동화의 상태 갱신은 `--writeback`을 명시하세요. `--no-record`는 기록 요청을 억제합니다. 조회만 한 세션은 다른 세션에게 보이지 않으므로 빈 목록이 다른 작업자의 부재를 뜻하지 않습니다. [정확한 옵션 효과와 읽기 한계](docs/lean-readonly.md)를 확인하세요.

기존 `.harness/`는 일반 명령에서 그대로 유지됩니다. 상태 쓰기에 전환이 필요하면 명령이 필요한 절차를 안내합니다. 먼저 원본 전체를 보존한 격리 복사본에서 `leerness migrate-workspace-dir <project-copy> --dry-run`으로 확인하고, 전체 사본을 보관하며 전환하기로 한 경우 `--dry-run` 대신 `--full-backup`을 지정하세요. canonical 복사와 해시 검증이 모두 끝난 뒤에만 레거시 원본 트리를 ignored `.leerness-backup/`으로 원자적 이동해 바이트 단위로 보존하고, 기존 `.leerness/` 구조화 상태 substrate도 유지합니다. 구형 관측 run은 `.leerness/cache/agent-runs/`로 분리하고 실제 경로 참조만 갱신합니다. 두 디렉터리에 독립적인 live 상태가 있거나 백업 이름이 이미 존재하거나 링크/junction이 프로젝트 밖을 가리키면 자동 병합하지 않고 차단합니다. 경로처럼 보이는 일반 명령 본문은 마이그레이션 대상으로 해석하지 않습니다. 숨김·미추적 파일, 지침과 기존 백업도 보존하세요. 패키지 롤백과 데이터 복원은 별개입니다. [원본 보존·복구 절차](docs/release-notes-2.0.0.md#upgrade-with-originals-preserved)를 따르세요.

Gemini CLI는 `leerness init .`이 만든 `GEMINI.md`를 통해 프로젝트의 `AGENTS.md`를 읽습니다. 기존 Leerness 프로젝트라면 `leerness adapter gemini --dry-run`으로 변경 내용을 확인하고 `leerness adapter gemini`로 적용하세요. 기존 지침을 보존하며 개인 전역 설정과 MCP 설정은 그대로 둡니다. [에이전트 연동 안내](docs/interoperability.md)

Cursor용 `leerness adapter cursor --path .`는 기존 project hook을 보존하면서 호스트 세션 주소를 `LEERNESS_SESSION_ID`로 전달하는 로컬 `sessionStart` 브리지를 생성합니다. 실제 설치한 에디터에서 훅 실행과 규칙 적용 범위를 확인한 뒤 사용하세요. 호스트가 세션 식별자를 제공하지 않으면 명시적으로 전달하고, 영수증이 필요하면 `handoff --record`를 요청하세요.

2.0.0부터 생성되는 AGENTS/CLAUDE/Cursor/Copilot 지침은 호스트 에이전트의 계획·테스트 도구를 재사용하고, 필요한 Leerness 명령만 선택하도록 안내합니다. 기존 사용자 지침·보존 원문·활성 규칙을 임의로 완화하지 않습니다. 실제 프로젝트 갱신은 복사본에서 검토하고 명시적으로 적용하세요. 진단 통과는 작업 완료나 배포 승인이 아니며, 공개 게시·배포는 실제 소유자 승인 요건을 따릅니다.

---

### 오프라인 프로젝트 뷰어

`leerness graph --html --path .`을 실행한 뒤 생성된 `leerness.html`을 브라우저에서 여세요. 숫자 1~8로 개요, 워크트리·브랜치, 폴더 부피, 파일 계층, 로드맵, 기억, 운영, 문서를 오갈 수 있습니다. 부피트리에서는 용량·파일 수·연결 밀도를 전환하고, 계층에서는 노드를 펼쳐 모듈 의존성을 확인할 수 있습니다. 명령 버튼은 CLI 명령을 복사합니다.

파일 목록은 깊이 5단계, 최대 1,800개까지 수집합니다. Git 변경 상태는 최대 16개 워크트리에서 확인하며 나머지는 ‘미조회’로 표시합니다. 로컬 환경 파일은 `.env.example`만 포함합니다. 문서 리더에는 본문을 생략하거나 일부만 담은 이유를 표시합니다.

## 완료 주장의 근거 확인

에이전트가 작업을 완료로 기록하면, `verify-claim`으로 그 주장의 근거를 확인할 수 있습니다.

```bash
# 에이전트가 "결제 API 연동 완료"라고 주장하지만 코드엔 호출 흔적이 없으면:
leerness verify-claim T-0001 --require-evidence
#   ⚠ FAIL (낙관 1) · [Payment] 결제: evidence에 주장 있으나 코드에 호출 흔적 없음 → exit 1
```

- `optimism-check` · `verify-claim` — evidence의 도메인 주장(API·DB·결제·이메일·큐·캐시·알림·스토리지 등 10종)을 실제 소스 호출과 대조. **JavaScript뿐 아니라 Python·Ruby·Go·C#·Java·PHP·Rust 구현도 인식**합니다.

`verify-claim`의 통과는 적용된 증거 검사 통과이며 요구사항의 의미적 정확성 보장이 아닙니다. 단건 `--json`의 `evidenceLevel: "executed"`에는 실패한 실행도 포함되고 `semanticVerified`는 항상 `false`입니다. `--run-tests`를 지정해도 명령이 없거나 차단되면 실행을 건너뜁니다. `ok`·`reasons`·`run.skipped`·`run.allPassed`를 함께 확인하세요. [검증 결과 해석 및 실행 예제](docs/verification-evidence.md)를 참고하세요.
- `lazy detect` — 증거 없는 done, 빈 handoff, 테스트 미실행, 미추적 TODO를 탐지.
- `leerness ci init`은 기본 검사 5개를 실행하는 GitHub Actions 워크플로를 생성합니다. 이를 커밋하고 GitHub 브랜치 보호에서 `gate` 작업을 필수 검사로 지정하면 실패 시 병합이 차단됩니다. 완료된 태스크마다 정적 근거 검사도 적용하려면 워크플로의 gate 명령에 `--claims`를 추가하세요. 기존 claims 기준선이 있으면 그 정책도 적용됩니다.

---

## 핵심 개념 — 5계층

- **기억(Memory)** — `task`/`plan`/`decision`/`lesson`/`rule`/`feature`(그래프). canonical JSON 을 단일 진실소스로 저장하고 마크다운은 projection. archive/restore 지원.
- **인수인계(Handoff)** — `handoff`(세션 시작 컨텍스트), `session close`(마감 보고). 에이전트 교체에도 맥락 보존.
- **검증(Verification)** — `verify-claim`(완료 주장의 근거 검사), `contract verify`(명세↔구현), `verify-code`(테스트/빌드 실행 + 증거 기록).
- **감사(Audit)** — `scan secrets`, `encoding check`, `lazy detect`, `drift check`, `audit`, 그리고 이를 묶는 `gate`.
- **정책/보안(Policy)** — 8단계 권한 등급 enforce, 외부 에이전트 opt-in, 자연어 영구 룰(`rule add ... --trigger`).

---

## 명령 카테고리

- **초기화/진단**: `init` · `status` · `which` · `doctor` · `selftest` · `capabilities`
- **메모리**: `task` · `plan` · `decision` · `lesson` · `rule` · `feature` · `memory status/search`
- **인수인계/세션**: `handoff` · `session close` · `pulse` · `health`
- **검증/감사**: `check` · `gate` · `audit` · `drift check` · `lazy detect` · `scan secrets` · `encoding check` · `verify-code` · `verify-claim` · `contract verify`
- **외부 에이전트**: `agents list/check/quota/resolve/fallback/availability/record/history/dispatch` · `provider` · `roles` · `adapter`
- **운영/확장**: `release` · `migrate` · `team` · `install-safety` · `route` · `review`(페르소나)
- **브리지(opt-in)**: `web`(playwright) · `pc`(robotjs) · `lsp`
- **선택형 검수 체크포인트**: `review-checkpoint assess --stdin` 및 `leerness_review_checkpoint`로 검수 묶음을 읽기 전용 판정합니다. 모델 호출·검수 승인·상태 저장은 하지 않습니다. [입출력 계약](docs/review-checkpoint-transport.md).
- **선택형 스냅샷 비교**: `review-snapshot candidate|compare --stdin` 및 `leerness_review_snapshot`으로 전달된 스냅샷 결박 정보를 식별·비교합니다. 실제 소스 조회·저장·모델 호출·검수 승인은 하지 않습니다. [입출력 계약](docs/review-snapshot-transport.md).

- **MCP**: `mcp serve` — stdio JSON-RPC 서버. 기본 설정에는 완료 주장을 일괄 검사하는 도구도 포함합니다.

전체 명령은 `leerness commands` 또는 `leerness --help` 로 확인하세요.

> **경로 규칙** — 대부분 명령은 `[path]` 위치 인자를 받습니다. `task`/`decision`/`lesson` 등 메모리 명령에 다른 폴더를 지정할 땐 `--path <dir>` 또는 `./dir` 형태를 쓰세요(맨 폴더 이름만 주면 현재 폴더로 처리됩니다). 출력은 한국어가 기본이며 `--language en` 으로 영어를 늘릴 수 있습니다(일부 메시지는 한국어 유지).

---

## 대표 워크플로

**필요에 따라 선택하는 세션 인수인계 예시**
```bash
leerness handoff .                          # 이전 맥락 자동 로드
leerness task add "API 응답 검증 로직 구현"
leerness task update T-0001 --status in-progress --evidence "검증 함수 구현"
leerness gate .                             # 배포 전 통합 품질 게이트
leerness session close .                    # 마감 + 다음 에이전트 인수인계
```

**보안·검증 게이트 (CI)**
```bash
leerness scan secrets .                     # 커밋 대상 하드코딩 시크릿 → exit 1
leerness contract verify spec.md src/api.js # 명세 함수/필드 누락 → exit 1
leerness verify-claim T-0001 --require-evidence
```

**역할 우선 다중 에이전트 조율**
```bash
leerness roles set coder --provider codex --model gpt-model-id \
  --candidate claude:claude-model-id --policy balanced
leerness roles validate --json
leerness agents resolve "API 구현" --role coder --json
leerness agents fallback provider "API 구현" --role coder \
  --provider claude --model claude-model-id --approved-by owner --json
leerness agents history --json
```

역할은 유지하고 Provider/모델만 교체합니다. 해석 결과는 설치·활성화·인증·모델 권한·쿼터·도달성·정책을 별도 축으로 공개하며, 폴백을 묵시적으로 실행하지 않습니다. 적용할 선택은 해석 당시 role-store와 availability revision에 묶입니다. 고위험 대체는 가시적인 승인자가 필요하고, 감지된 고위험 등급을 낮추려면 `--approved-by`와 `--reason`이 모두 필요하며, 고위험 검수는 구체적인 모델 ID에서 서로 다른 family를 입증할 때만 선택할 수 있습니다. `dispatch`와 `fallback`은 기본적으로 명령 준비·선택 기록만 하므로 `executed:false`입니다. 역할 없는 `agents multi --execute`와 `agents bench`는 opt-in 외부 CLI를 시작해 결과를 기록할 수 있지만, provider 기본 모델 fan-out으로 하나의 역할/모델 계약을 입증할 수 없으므로 `--role`을 거부합니다.

**MCP (외부 AI 에이전트에 도구로 노출)**
```bash
leerness mcp serve                          # 기본값 full, 104개 도구
leerness mcp serve --profile core           # 22개 도구
```

연결한 서버에 `tools/list`를 요청하면 그 프로필에서 사용할 수 있는 도구 목록을 확인할 수 있습니다.

---

## 아키텍처

`leerness state inspect . --json`으로 현재 상태 위치와 Project / Worktree /
Common-Control / Immutable-Record / Generated-View의 제안 경로를 확인할 수 있습니다.
읽기 전용 진단이며 데이터 이동·runtime 활성화·모델 호출은 하지 않습니다.
[진단 API](docs/state-paths-api.md)와 [단계별 구조 전환 계획](docs/state-scopes.md)을 참고하세요.

- **런타임 의존성 0 / install-script 0** — `package.json` 의 dependencies/optional/peer 가 전부 비어 있고 postinstall 도 없습니다. 순수 Node stdlib(`fs`/`path`/`child_process`/`readline`). 공급망 공격면 최소. `leerness install-safety` 로 확인 가능.
- **canonical JSON 단일 진실소스 + 마크다운 projection** — 메모리는 JSON 으로 저장하고 사람이 읽는 `.md` 는 파생물. 파이프(`|`)·개행·백틱·이모지·한글이 마크다운 테이블에서도 안전(셀 이스케이프 + round-trip).
- **원자적 UTF-8 쓰기** — temp + rename 으로 부분쓰기 손상 방지, BOM 자동 strip.
- **shell 미경유 MCP** — `mcp serve` 의 도구 호출은 셸을 거치지 않고 인자를 직접 전달(명령 주입 차단).
- **`--json` / 명령별 결과 계약** — 각 명령의 JSON 스키마와 종료 코드를 함께 확인합니다. 기본 handoff의 진단 필드 부재나 `doctor.healthy: null`은 검사 통과가 아닙니다.
- **모듈 분리(DI)** + **내장 자가검증** — `lib/` 순수 유틸/IO/카탈로그 분리. `doctor`는 기본적으로 환경만 관측하며 `selftest.status: "not_run"`, `selftest.ok: null`, `healthy: null`을 반환합니다. 코어 검사는 `leerness selftest --json`으로 명시하거나 `LEERNESS_DOCTOR_SELFTEST=1`로 doctor에 포함하세요. `doctor --selftest` 옵션은 없습니다.

---

## 차별점

- **진짜 0-dependency** — SaaS 가 아니라 파일 기반 로컬 운영 메모리. 네트워크 불필요(업데이트 확인 제외).
- **에이전트 중립** — Claude / Codex / Cursor / Aider / Goose 등 어디에나 적용.
- **완료 근거 검사** — `verify-claim --require-evidence`로 완료 기록에서 빠진 근거를 확인합니다.
- **통합 게이트** — 보안·인코딩·드리프트·검증을 `gate` 하나로.
- **Windows/인코딩 1급 시민** — CP949/BOM 가드, 터미널 인코딩 자동 회복. 출력 언어는 기본 ko · `--language en` 으로 영어.
- **자기기술(self-describing)** — `about`/`commands`/`capabilities`/`doctor` 로 도구가 스스로 설명.

---

## 보안

- 시크릿/키/토큰을 소스에 하드코딩하지 마세요. `.env` 사용 + `.gitignore` 포함. `scan secrets`/`gate` 가 커밋 대상 시크릿을 차단합니다.
- 외부 AI CLI 연동은 **기본 비활성**입니다(`LEERNESS_ENABLE_*` opt-in). 브리지(web/pc/lsp)도 opt-in.
- 자세한 권한 표면은 [SECURITY.md](./SECURITY.md) 참고.

---

## 추가 기능 안내

검수 batch의 명시적 로컬 저장 API: [소유권 세대·스냅샷·CAS·복구](docs/review-control-api.md). 자동 검수/승인과 runtime 전환은 별도 단계입니다.

한국어 설명을 유지하며 새 하네스를 영어로 작성하려면 [선택형 작성 언어](docs/authoring-language.md)를 설정할 수 있습니다. 기존 기록은 자동 번역하지 않습니다.

작업자·검수자의 반복 읽기를 줄이는 [컨텍스트 읽기 범위](docs/context-reading.md)는 현재 규칙과 담당 작업을 재사용하도록 안내합니다. 실제 소스·검증 근거 확인은 유지하며, 기존 프로젝트에는 하네스 업데이트가 필요합니다.

GitHub 로그인 계정 확인용 서버 어댑터: [설정·연결·승인과의 구분](docs/github-login.md). 실제 앱 등록/브라우저 세션 연결과 대상별 승인은 후속입니다.

지정 검수자의 결과에는 실패 이유·필수 개선 결과·통과 조건을 남깁니다. `review-feedback start|submit|show`는 기준과 지적 이력을 고정하고, 진전 없는 반복이나 횟수 소진을 판단 요청으로 종료합니다. 1차·최종처럼 검수자를 순서 있는 단계로 지정할 수 있고(단계마다 새 세션), NO GO이면 통과 조건별 상태·남은 검수 횟수·다음 명령을 담은 GO까지의 경로를 프로젝트 언어로 보여 줍니다. [설정·사용 예와 적용 범위](docs/review-feedback.md).

설치·업데이트의 README·환경설정·줄 병합·마이그레이션 보고서 저장은 잘못된 문자나 감지된 동시 수정이 있으면 중단합니다. 정상 다국어와 기존 설정값을 보존하며, 도중에 실패하면 앞서 완료된 단계를 알립니다. [저장 검사와 적용 범위](docs/install-text-storage.md).

로그인 없이 화면 문구와 검수 결과를 검사하려면 [UI 검사 명령 사용법](docs/ui-review-cli.md)의 `ui scan` 및 `ui review packet|assess`를 사용합니다.

쉬운 작업 보고는 설치 프로젝트에서 `leerness toggle set plain-language-reporting on`으로 켭니다(기본 꺼짐). 한 번만 쉽게 설명해 달라는 요청은 설정을 바꾸지 않습니다. [중복 정보 검사](docs/ui-information-quality.md)는 `leerness ui information --stdin --json`으로 제공된 화면 메타데이터를 검토하며 자동 삭제나 승인 없이 후보와 판단 불가를 구분합니다.

[검사 계획](docs/test-execution-plan.md)은 `leerness test-plan assess --stdin --json`으로 선언된 실패 검사, 관련 검사, 필수 최종 검사의 순서와 미실행 항목을 보여 줍니다. 계획만 만들며 검사 실행이나 통과 판정은 하지 않습니다.

로컬 에뮬레이터나 서버의 포트가 열려 있는지는 `leerness test-plan probe --stdin --json`으로 짧게 확인할 수 있습니다. `leerness test-plan http-probe --stdin --json`은 로컬 HTTP 응답이 지정한 상태·본문 조건과 맞는지도 확인합니다. `leerness test-plan firestore-probe --stdin --json`은 로컬 Firestore 규칙 검사 응답의 형식을 관측하고, 선택적으로 Firebase 허브가 알리는 포트와 대조합니다. `leerness test-plan script-probe --stdin --json`은 개별 npm 검사 명령의 존재를 확인하고 검증되지 않은 필터 옵션을 거부합니다. 어느 결과도 서비스 신원이나 실제 테스트 통과를 증명하지는 않습니다. [입력 예시와 제한](docs/test-execution-plan.md)을 확인하세요.

Node 기본 실행기의 검사 한 건을 실제로 실행하려면 `leerness test-run node --stdin --json`에 신뢰하는 검사 파일과 정확한 이름을 명시합니다. 0건·복수건 선택을 통과로 처리하지 않으며, npm 전체 검사 명령이나 최종 자동 검증의 통과 증거로 재사용하지 않습니다. [실행 예시와 제한](docs/test-execution-plan.md)을 확인하세요.

명시한 npm 검사 명령 하나를 실행하려면 `leerness test-run npm-script --stdin --json`에 앞선 `script-probe`의 명령·패키지·스크립트 해시를 함께 전달합니다. 명령이 종료 코드 0으로 끝나도 내부 검사가 정확히 한 건만 실행됐는지 또는 통과했는지는 확인되지 않습니다. [실행 예시와 제한](docs/test-execution-plan.md)을 확인하세요.

검사 묶음에서 대상이 실제 선택 목록에 있는지는 `leerness test-run suite-list --stdin --json`으로 신뢰하는 프로젝트 명령의 `--list` 결과를 관측합니다. 개별 검사 이름이 등록돼 있어도 묶음에서는 제외될 수 있습니다. 이 목록은 검사 실행이나 통과의 근거가 아닙니다. [입력 예시와 제한](docs/test-execution-plan.md)을 확인하세요.

설치 중에는 별도의 "CLI 에이전트 활성화"를 묻지 않습니다. Codex·Claude Code 등은 생성된 프로젝트 지침과 어댑터를 각 프로그램에서 읽습니다. 기존에 Leerness의 별도 에이전트 위임을 설정한 프로젝트의 `LEERNESS_ENABLE_*` 값은 설치·업데이트 과정에서 보존됩니다.

## 링크

- 홈페이지: https://leerness.com
- npm: https://www.npmjs.com/package/leerness
- GitHub: https://github.com/gugu9999gu/leerness
- 변경 이력: [CHANGELOG.md](./CHANGELOG.md)
- 전체 문서 목록(주제별, 영문): [docs/README.md](./docs/README.md)

## 라이선스

MIT
