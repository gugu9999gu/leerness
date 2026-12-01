# Windows 검증 환경과 CLI 동작

| 항목 | 동작 |
|---|---|
| Windows Node 22 | 로컬 회귀 검사의 패치 버전은 저장소 루트의 `.nvmrc`와 hosted CI에 명시한 22.23.4이다. Node 22.11.0의 Windows 빌드에서는 시스템 코드 페이지로 표현할 수 없는 경로에서 Node 자식 프로세스가 비정상 종료된 사례가 있다. 다음 22.x 패치로 올릴 때 `node scripts/windows-locator-unicode-probe.js`에서 비ASCII 경로, 표준출력과 자식 종료 상태를 확인한다. 패키지의 지원 하한은 Node 18이다. |
| 공유 잠금 | Windows에서 등록된 저장소의 잠금 폴더 또는 해제 중인 잠금 폴더의 상태를 읽을 때 공유 오류가 발생하면 최대 3회, 25ms 범위에서 재조회한다. 항목이 사라졌으면 기존 레이아웃 검사로 진행한다. 지속 오류는 쓰기를 차단하며 진단에는 시스템 호출, 상대 경로, OS 오류 및 시도 횟수가 들어간다. |
| 요청과 메모 | `task update T-0001 --request "새 요청"`은 요청 열을 수정한다. 기존 `--note`도 같은 동작을 한다. `--memo "검수 결과"`는 작업 ID와 시간을 붙여 작업 로그에 추가한다. |
| 삭제와 복원 | `plan remove`와 `memory restore`의 기본 선택자는 정확한 ID 또는 유일한 전체 제목이다. 후보는 `plan list`와 `memory archive list --query`로 찾는다. 이전 형식의 그룹 복원은 `memory restore <surface> <보관 당시 선택자 또는 날짜> --archive-group`으로 명시한다. 이 옵션은 기록된 선택자나 날짜가 정확히 일치하는 모든 블록을 함께 복원한다. 이미 발급한 마일스톤 ID는 과거 보관 기록과 계획의 최대 발급 번호에 반영된다. |
| 선택 도구 | `verify-code`는 선택 실행 파일이 PATH에 없을 때 이유를 SKIP으로 기록한다. 필수 실행 파일 부재와 실행된 명령의 127을 포함한 실패는 검증 실패다. 실제로 성공한 명령이 있어야 성공 증거로 인정한다. |
| 역할 출처 | 새 수동 설정에는 `user`, 제안 자동 적용에는 `auto-applied`를 저장한다. 출처 없는 과거 기록은 조회 시 `unknown`이다. 제안 자동 적용은 신규 역할과 이전 자동 설정만 갱신한다. |
| 가이드 | 기존 `guide --json`은 문자열 섹션을 반환한다. `guide --json-version 2`는 `schemaVersion: 2`와 구조화한 영향 범위, 재사용 후보, UI 발견 사항, 과거 교훈을 반환한다. |
| 프롬프트와 이미지 | agy는 표준입력으로 JSON 한 줄을 전달하고 결과 이벤트에서 응답을 읽는다. 해당 CLI에는 `--input-format stream-json --output-format stream-json` 지원이 필요하다. robotjs 캡처 파일은 행 간격을 반영해 RGB PNG로 인코딩한다. |
| 탐지 예외 | `scan secrets --json`의 `findingId`는 코드에서 비밀값이 될 수 없는 것으로 판별한 항목에만 제공한다. 현재 적용 범위는 독립된 PEM 시작 구분자 상수와 부울 또는 null 상수를 참조하는 단순 선언이다. 개별 검토 후 `--acknowledge <findingId> --reason "사유" --approved-by "검토자" --expires YYYY-MM-DD`로 기록한다. 만료는 해당 날짜 00:00 UTC이다. 규칙, 파일 경로와 내용, 발생 위치가 모두 일치해야 적용된다. 기존 일괄 베이스라인은 재검토가 필요하다. |

agy의 입력과 결과 메시지 형식은 [Antigravity CLI 표준입력 문서](https://antigravity.google/docs/cli/headless/)를 따른다.
