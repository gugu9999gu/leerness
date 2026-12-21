# 상호운용성 (Interoperability) — leerness 의 프로토콜 입장

leerness 는 **에이전트도 에디터도 아닌, 에이전트 위의 운영 레이어**다. 이 위치가 각 프로토콜에 대한 입장을 결정한다.

## 지원 표면 (구현됨)

| 표면 | 형태 | 용도 |
|---|---|---|
| **CLI** | 명령줄 | 모든 에이전트/사람의 기본 진입점 |
| **MCP** (`leerness mcp serve`) | stdio JSON-RPC | 연결한 서버의 `tools/list` 응답이 현재 프로필에서 제공하는 도구 목록이다. `adapter <tool>`은 지원 도구의 설정에 Leerness 서버를 등록한다. |
| **`.leerness/` state substrate** | 파일(JSON) | 에이전트 간 인수인계 표준 — Claude Code 가 한 작업을 Codex/Goose 가 이어받음. 오프라인·0-deps |
| **지침 계층** | AGENTS.md / CLAUDE.md / GEMINI.md / 전역 조건부(`adapter codex --global`) | `leerness init .`으로 프로젝트를 초기화하면 Antigravity는 `AGENTS.md`를 직접 읽을 수 있다. 기본 설정의 Gemini CLI는 `GEMINI.md`에서 같은 파일을 불러온다. 지침의 실행 여부는 호스트에 달려 있다. |
| **로컬 커밋 훅** | `leerness enforce install` | 설치한 pre-commit 훅이 최근 24시간 내의 `handoff --record` 기록을 확인한다. |
| **PR 병합 검사** | `leerness ci init` | 생성된 워크플로를 커밋하면 PR에서 `leerness gate`가 실행된다. GitHub 브랜치 보호에서 해당 `gate` 작업을 필수로 지정하면 실패 시 병합이 차단된다. |

기존 프로젝트에서는 `leerness adapter gemini --dry-run`으로 변경할 두 파일을 확인한 뒤 `leerness adapter gemini`를 실행한다. 기존 지침을 보존하고 `GEMINI.md`에 `@./AGENTS.md`를 한 번만 연결한다. `leerness migrate .`로도 연결할 수 있다. Gemini 어댑터는 개인 전역 설정과 MCP 서버 설정을 변경하지 않는다.

서버 실행 옵션에 따라 클라이언트에 보이는 도구가 달라진다.

- `leerness mcp serve`는 기본값인 `full`로 104개 도구를 제공한다.
- `leerness mcp serve --profile core`는 22개 도구를 제공한다.

`leerness doctor --json`의 `mcpTools`는 설치된 전체 도구 목록의 크기다. 클라이언트 연결과 프로필을 확인할 때는 해당 연결에서 `tools/list`를 호출한다.

Cursor 프로젝트에서는 `leerness adapter cursor`가 만든 `.cursor/mcp.json`을 사용한다. Cursor 데스크톱 3.32.10과 Windows Cursor Agent 2026.11.05에서 이 파일을 둔 프로젝트의 서버를 발견했다. 어댑터가 함께 만드는 루트 `.mcp.json`만 둔 대조군에서는 프로젝트 서버가 0개였다. 서버 실행 승인은 Cursor에서 별도로 관리한다. [Cursor MCP 문서](https://cursor.com/docs/mcp)

## ACP — Agent Client Protocol (Zed 계열, 에디터↔에이전트)

**입장: 직접 구현하지 않는다 (고려 후 결정, 2026-07).**

- ACP 의 토폴로지는 에디터(클라이언트) ↔ 코딩 에이전트(서버)다. leerness 는 그 어느 쪽도 아니므로 ACP 서버/클라이언트를 구현할 구조적 자리가 없다.
- MCP를 지원하는 ACP 에이전트는 호스트에 등록된 Leerness 서버에 연결해 해당 프로필의 도구를 사용할 수 있다. 프로젝트 설정 파일과 서버 실행 승인은 호스트에서 관리한다.
- 로컬 훅의 기록 확인과 GitHub의 필수 검사는 에이전트가 사용하는 접속 프로토콜과 독립적으로 설정한다.
- 재검토 트리거: ACP 가 에이전트-측 도구 계층으로 MCP 외 자체 도구 규격을 강제하게 되는 경우.

## ACP — Agent Communication Protocol (BeeAI/Linux Foundation, 에이전트↔에이전트 REST)

**입장: 채택하지 않는다.**

- 서버 상주형 REST 는 leerness 의 오프라인-퍼스트·0-deps·plain-files 원칙과 충돌한다.
- 같은 문제(에이전트 간 인수인계)는 `.leerness/` substrate 가 파일 기반으로 해결한다 — 리포에 남고, 네트워크가 없어도 동작하며, 어떤 에이전트든 읽을 수 있다.

## 요약

새 프로토콜 평가 기준: **(1) leerness 의 역할(운영 레이어)에 자리가 있는가, (2) MCP/파일 substrate 로 이미 닿는가, (3) 오프라인·0-deps 원칙과 정합한가.** ACP 두 종 모두 (2)에서 이미 충족되거나 (3)에서 탈락한다 — 상태 변화 시 이 문서를 갱신한다.

## 쓰기 결과의 다음 페이지

쓰기 도구가 응답에 `nextCursor`를 주면 같은 MCP 연결에서 같은 도구·경로·세션·인자로 `_cursor`에 그 값을 전달한다. `_chunkSize`는 바꿀 수 있다. 같은 커서를 재요청해도 최초 응답의 해당 조각이 그대로 돌아오며 기록은 한 번만 추가된다. 연결이 끝나거나 캐시에서 결과가 밀려나면 커서는 만료된다. 이때 쓰기 명령의 결과는 해당 조회 도구로 확인한다. 커서 없이 쓰기를 다시 호출하면 새 요청으로 처리된다. 일반 읽기 도구는 기존 숫자 오프셋을 지원한다.

## 실행 권한과 런 복구

태스크 제목과 메모는 권한 등급 계산에서 데이터로 취급한다. 강제 정책에서 이미 기기 승인을 받은 완료 검증 명령을 실행하려면 현재 프로젝트도 `shell-write` 등급을 허용해야 한다. 기본 권고 모드에서도 기기 승인 확인은 적용된다. 사용자 정의 provider의 실행 파일과 인자는 해당 프로젝트에서 `leerness provider add <id> --bin <bin> --env-flag <flag> --version-args="<args>"`로 명시해 승인할 수 있다. 실행 정의가 바뀌면 다시 확인한다. 현행 길이 제한을 넘는 구버전 ID는 기존 실행 파일·환경 변수·버전 인자가 모두 일치할 때 승인할 수 있으며 등록 파일의 원문은 보존된다.

`.leerness/runs/run-*.json`이 있는데 `.leerness/state.json`이 누락되면 새 런 시작이 중단된다. 기존 런 파일을 보존하고 해당 백업에서 인덱스를 복구한 뒤 재시도한다. 인덱스의 `runCounter`는 존재하는 런 번호 중 가장 큰 값 이상이어야 한다.
