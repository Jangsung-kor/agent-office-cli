# agent-office-cli 작업 인수인계서 (HANDOVER)

- **최종 갱신일**: 2026-12-29
- **최신 반영**: 공용 `office_sessions_meta*.json` 원자적 쓰기·병합 보호 · 대화창 스크롤·이전 대화 청크 로딩 수정 · 다중 창 토큰 모달 정합성
- **프로젝트**: `agent-office-cli` (Vue 3 + Vite 4 + Node.js HTTP/SSE Bridge)
- **관련 문서**: [AGENTS.md](./AGENTS.md) · [SPEC.md](./SPEC.md) · [GUIDE.md](./GUIDE.md) · [docs/roadmap/README.md](./docs/roadmap/README.md)

---

## 1. 확정된 설계 원칙 및 제약 조건

1. **세션 중단(`STOP_PROMPT`) 최우선 원칙** ([AGENTS.md](./AGENTS.md#L7-L14))
   - 어떠한 매핑·캐시·외부 상태(`office_state*.json`)가 존재하더라도 중단 요청은 즉시 OS 프로세스를 강제 종료하고, 중단된 세션의 `RUNNING` 잔재를 `abortedSessions` + `fin.aborted`로 덮어써야 합니다.
   - 매핑 변경 버그 해결 시 `finishedJobs` / `fin.aborted`의 중단 보호 우선순위를 약화하거나 삭제하는 방식은 **폐기**하고, 중단 보호를 **세션(`convId`) 단위 `abortedSessions` 맵으로 보존**하는 구조를 유지합니다.
2. **실행 환경 제약**: 로컬 Node.js `v16.20.2` 호환 문법 유지 (`vite@^4.5`, `@vitejs/plugin-vue@^4.6`).
3. **Codex 토큰 일자별(`byDate`) 증분 합산 원칙**
   - Codex `token_count` 이벤트의 `total_token_usage`는 세션 누적값이므로, 일자별 버킷(`byDate`) 집계 시 반드시 직전 이벤트 대비 증가분(delta)만 누적해 중복 합산을 방지합니다([server/providers/codexProvider.js](./server/providers/codexProvider.js)).
4. **로컬 런타임 산출물 Git 제외**
   - `office_config.json`, `office_state*.json`, `office_mapping*.json`, `office_sessions_meta*.json`, `office_tasks*.json`, `office_campaigns*.json`, `.office-profiles/`, `HANDOVER.draft.md`, `handovers/`, `.agent-office-uploads/`, `.agent-office-naver-profile/`, `.agent-office-instagram-profile/`, `.agent-office-campaign-profile/`는 로컬 전용 산출물로 [.gitignore](./.gitignore)에서 제외합니다.

---

## 2. 최근 구현 및 해결 이력

### 2026-12-28 ~ 2026-12-29: 대화창 스크롤·이전 대화 청크 로딩 수정 · 다중 창 토큰 모달 정합성
- **대화창 스크롤 하단 복귀 및 `이전 대화 N개 더 보기` 버그 수정**:
  - [AgentChatPanel.vue](./src/components/AgentChatPanel.vue), [AgentRawLogTab.vue](./src/components/AgentRawLogTab.vue): 상향 `wheel`/`touchmove` 시 즉시 하단 고정 해제, 바닥 판정 임계값 축소(`36px` -> `8px`), `AgentRawLogTab.vue` 하단 고정 가드 추가 및 `.terminal-scroll` `overflow-anchor: none` 적용.
  - [AgentChatPanel.vue](./src/components/AgentChatPanel.vue): `watch(() => [a, b])`가 1초 SSE 스냅샷마다 새 배열 참조로 재실행되어 `visibleChatLimit`를 12로 되돌리던 원인을 `watch([() => a, () => b])` getter 배열로 수정하고 실제 에이전트·세션 전환 시에만 초기화하도록 이동.
  - [server/transcript.js](./server/transcript.js), [server/providers/codexProvider.js](./server/providers/codexProvider.js), [officeStore.js](./src/stores/officeStore.js), [src/App.vue](./src/App.vue): `readSessionMessages()`를 도구 스텝이 아닌 실제 표시 대화 메시지 기준 역방향 집계(`totalChatCount`, `hasMore`)로 개선하고 `LOAD_MORE_MESSAGES` 서버 추가 조회(+60 / 전체 최대 5000) 연동.
- **다중 창 토큰 모달 세션 별칭·에이전트명 공유 및 동시 쓰기 충돌 방지**:
  - [server/bridge.js](./server/bridge.js), [server/routes/taskDeskRoutes.js](./server/routes/taskDeskRoutes.js): `office_sessions_meta*.json`을 프로젝트 루트 공용 경로로 통일하고, 다중 창 동시 폴링 시 `fs.writeFileSync` truncate 충돌로 세션 별칭이 초기화되는 문제를 해결하기 위해 `readJsonStrict()`, `writeJsonAtomic()`(임시 파일 기록 후 `renameSync`), `updateSessionMetaSafe()`(쓰기 직전 최신 파일 재조회 병합·파싱 실패 시 덮어쓰기 차단) 적용. `resolveLocalDeskAgentLabel()`은 임시 탭 제목 대신 실제 서재명(`shelfName`/로스터)만 허용하고 구 `.office-profiles/*` 메타 자동 흡수 코드 제거.
  - [server/transcript.js](./server/transcript.js), [server/providers/codexProvider.js](./server/providers/codexProvider.js): `detectAgentRole()` 전 `resolvedWorkspacePath`를 선행 계산해 타 워크스페이스 세션이 현재 창 에이전트 키워드로 오매칭되지 않도록 차단.
  - [src/App.vue](./src/App.vue), [TokenUsageModal.vue](./src/components/TokenUsageModal.vue): `tokenModalData`에 `targetWorkspace` 전달 및 `현재 경로만` 체크박스 필터 추가.

### 2026-12-23 ~ 2026-12-24: 다중 트랙 인수인계 · 다중 독립 웹 창(`3110~3119`) · 경로 격리 · 청크 로딩
- **모달 배경 클릭 닫힘 방지**:
  - [BaseModal.vue](./src/components/BaseModal.vue): `.modal-backdrop`의 `@click.self="onClose"` 제거해 `닫기` 버튼으로만 종료.
- **에이전트 1개 아래 복수 `HANDOVER_*.md` 트랙 & 에이전트별 세션 그룹핑**:
  - 미사용 벤처 컨셉 레거시(`Master` 위임·증원 카드, `HIRE_AND_DISPATCH_AGENT`, `teamPresets`, `server/teamPresets.js`, `shared/teamBuilder.mjs`) 정리.
  - [server/agentRegistry.js](./server/agentRegistry.js), [server/routes/taskDeskRoutes.js](./server/routes/taskDeskRoutes.js), [server/transcript.js](./server/transcript.js), [server/providers/codexProvider.js](./server/providers/codexProvider.js), [TeamRosterModal.vue](./src/components/TeamRosterModal.vue), [HandoverModal.vue](./src/components/HandoverModal.vue): 기존 `HANDOVER.md` 하위 호환 유지, `HANDOVER_*.md` 다중 트랙 스캔·선택·신규 생성 및 트랙별 `*.draft.md` 안전 반납.
  - [src/App.vue](./src/App.vue), [SessionManagerModal.vue](./src/components/SessionManagerModal.vue): 상단 세션 탭 에이전트별 인접 정렬·배지 표시, `에이전트별 보기` / `시간순 보기` 전환 및 접기/펼치기(`미분류 / 기타` 포함).
- **독립 웹 창 다중 실행 & 타 경로 세션/서재 혼입 차단**:
  - [server/bridge.js](./server/bridge.js), [server/routes/taskDeskRoutes.js](./server/routes/taskDeskRoutes.js), [scripts/launch-office.cmd](./scripts/launch-office.cmd), [OfficeHudHeader.vue](./src/components/OfficeHudHeader.vue), [officeStore.js](./src/stores/officeStore.js): `3110~3119` 빈 포트 자동 할당(앞 슬롯 재사용) 및 `.office-profiles/<프로필>/` 런타임 상태 격리.
  - [server/agentRegistry.js](./server/agentRegistry.js), [TeamRosterModal.vue](./src/components/TeamRosterModal.vue): `isPathWithinWorkspace` 검증으로 전역 CLI 및 타 경로 서재 차단.
  - [src/constants/officeLayout.js](./src/constants/officeLayout.js), [officeStore.js](./src/stores/officeStore.js), [src/App.vue](./src/App.vue): `resolveDynamicWorkers`에 `targetWorkspace` 일치 필터 적용해 타 포트 작업 세션(`CLI-xxxx`) 혼입 차단 및 임시 워커 탭 `×` 숨김.
- **대화창 청크 분할 로딩**:
  - [AgentChatPanel.vue](./src/components/AgentChatPanel.vue): 초기 최근 12개 렌더링, `이전 대화 12개 더 보기`/`전체 보기` 및 `scrollHeight` 보정 스크롤 위치 유지.

### 2026-12-17: 기존 워크플로우 모듈화 이관 · `campaign-apply` 모듈 · 토큰 팝업 에이전트 표시명 수정
- **기존 네이버 블로그·인스타그램 워크플로우 독립 모듈 이관**:
  - [modules/naver-blog/](./modules/naver-blog/manifest.json), [modules/instagram-post/](./modules/instagram-post/manifest.json) 신설(`/api/modules/naver-blog/*`, `/api/modules/instagram-post/*`, 기존 `.agent-office-naver-profile/`·`.agent-office-instagram-profile/` 로그인 프로필 경로 유지).
  - [server/bridge.js](./server/bridge.js), [officeStore.js](./src/stores/officeStore.js), [mediaAndPreviewActions.js](./src/stores/actions/mediaAndPreviewActions.js), [taskDeskActions.js](./src/stores/actions/taskDeskActions.js), [App.vue](./src/App.vue), [AgentChatPanel.vue](./src/components/AgentChatPanel.vue), [AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue)에서 플랫폼별 하드코딩을 제거해 100% 동적 모듈 렌더링으로 통합하고, 이관 완료된 구 파일 10개(`server/routes/integrationRoutes.js`, `server/integrations/*`, `AgentBlogPreviewCard.vue`, `AgentInstagramPreviewCard.vue`, 구 파서/빌더) 삭제.
- **체험단 반자동 신청 도우미 `modules/campaign-apply/` 구현 ([docs/specs/campaign-apply-spec.md](./docs/specs/campaign-apply-spec.md) `SPEC-01`~`SPEC-12` 완료)**:
  - [manifest.json](./modules/campaign-apply/manifest.json), [SKILL.md](./modules/campaign-apply/SKILL.md)(`<campaign-apply-pitch>`), [campaignStore.js](./modules/campaign-apply/server/campaignStore.js), [chromeLock.js](./modules/campaign-apply/server/chromeLock.js), [siteAdapters.js](./modules/campaign-apply/server/siteAdapters.js), [campaignBrowser.js](./modules/campaign-apply/server/campaignBrowser.js), [routes.js](./modules/campaign-apply/server/routes.js).
  - [parser.js](./modules/campaign-apply/client/parser.js), [TopToolbar.vue](./modules/campaign-apply/client/TopToolbar.vue), [PreviewCard.vue](./modules/campaign-apply/client/PreviewCard.vue), [index.js](./modules/campaign-apply/client/index.js): 블로거 프로필 로컬 저장, 네이버(쇼핑/스토어·카페·블로그 iframe·네이버 폼) 및 범용 공고 URL 추출, 맞춤 신청 멘트 2안 편집·복사, 전용 Chrome 프로필(`.agent-office-campaign-profile/`) 반자동 폼 채우기(최종 제출 버튼 미클릭·인증/CAPTCHA 우회 금지), 신청·당첨·마감 D-day 트래커 및 당첨 공고 -> `naver-blog` 작업 폼 전달.
- **토큰 팝업 내부 탭 ID(`task_mx...`) 노출 수정**:
  - [server/bridge.js](./server/bridge.js), [src/components/TokenUsageModal.vue](./src/components/TokenUsageModal.vue): 활성·보관 탭(`office_tasks*.json`)과 로스터를 조회해 `session.roleLabel`을 산출하고 `resolveAgentDisplayName()`으로 사람용 에이전트 이름만 표시.

### 2026-12-15: 탈부착 모듈 아키텍처 · `travel-vlog` 모듈 (사진 타임라인 · 스토리보드 · 브라우저 내장 동영상 렌더링)
- **코어 탈부착 모듈 로더 및 UI 슬롯 (1회성 훅)**:
  - [server/moduleLoader.js](./server/moduleLoader.js), [server/bridge.js](./server/bridge.js), [server/routes/utilityRoutes.js](./server/routes/utilityRoutes.js): `modules/<id>/manifest.json` 동적 탐색, `office_config.json` `disabledModules` 기반 런타임 ON/OFF(`GET /api/modules`, `POST /api/modules/toggle`), 비활성 모듈 라우트 `404` 차단, 모듈 내장 `SKILL.md` 수동 설치 지원, 로컬 사진 폴더 썸네일 허용 루트 등록(`registerModuleImageRoot`).
  - [src/modules/registry.js](./src/modules/registry.js), [src/stores/officeStore.js](./src/stores/officeStore.js), [src/stores/actions/mediaAndPreviewActions.js](./src/stores/actions/mediaAndPreviewActions.js), [src/App.vue](./src/App.vue), [src/components/AgentChatPanel.vue](./src/components/AgentChatPanel.vue), [src/components/AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue): `import.meta.glob` 자동 탐색(`modules/<id>/` 삭제 시 코어 수정 없이 자동 제외), `모듈 (N/M)` ON/OFF 팝오버, `PhotoToolbar`/`PreviewCard` 동적 슬롯 및 `SET_WORKFLOW_PHOTOS`/`TOGGLE_MODULE` 액션 연결.
- **첫 독립 모듈 `modules/travel-vlog/` (외부 실행 파일·추가 npm 패키지 0개)**:
  - [modules/travel-vlog/manifest.json](./modules/travel-vlog/manifest.json), [modules/travel-vlog/SKILL.md](./modules/travel-vlog/SKILL.md): `<travel-vlog-storyboard>` 4개 고정 섹션 출력 규격.
  - [modules/travel-vlog/server/exifReader.js](./modules/travel-vlog/server/exifReader.js), [modules/travel-vlog/server/routes.js](./modules/travel-vlog/server/routes.js): 순수 Node.js JPEG EXIF(`DateTimeOriginal`, GPS) + `mtimeMs` 폴백 파서 및 `POST /api/modules/travel-vlog/scan-photos` (로컬 폴더 스캔·시간순 정렬·일차/시간대 부여).
  - [modules/travel-vlog/client/index.js](./modules/travel-vlog/client/index.js), [PhotoToolbar.vue](./modules/travel-vlog/client/PhotoToolbar.vue), [parser.js](./modules/travel-vlog/client/parser.js), [videoRenderer.js](./modules/travel-vlog/client/videoRenderer.js), [PreviewCard.vue](./modules/travel-vlog/client/PreviewCard.vue): 폴더 스캔·시각순 정렬 툴바, 컷별 초수·자막 인라인 수정, `.srt` 다운로드, 브라우저 내장 `Canvas + MediaRecorder + Web Audio` 동영상 생성(`16:9`/`9:16`, 블러 배경 사전 캐싱, 줌인, 페이드 전환, 한글 자막 번인, 선택 BGM 페이드아웃, 인앱 `<video>` 미리보기·다운로드·중단).

### 2026-12-09 ~ 2026-12-15: 실행 중단 프롬프트 복원 · 책상 삭제 UI · 바로가기 표준화
- **실행 중단 시 직전 프롬프트 유실 방지**:
  - [src/stores/officeStore.js](./src/stores/officeStore.js), [src/components/PromptConsole.vue](./src/components/PromptConsole.vue): `lastSentPromptByAgent`·`abortedTurnByAgent` 추가, `STOP_PROMPT`/`TERMINATE_SESSION` 시 입력창이 비어 있을 때만 직전 프롬프트를 자동 복원(`onlyIfEmpty: true`).
  - [src/App.vue](./src/App.vue), [src/components/AgentChatPanel.vue](./src/components/AgentChatPanel.vue): CLI 초기화 전 중단 시 `[중단됨]` 턴 보존 및 모든 `USER` 메시지에 `복사`·`수정`(입력창 채우기) 버튼 추가.
- **물리 책상 삭제 UI 및 명칭 통일**:
  - [src/components/OfficeCanvas.vue](./src/components/OfficeCanvas.vue): 책상 더블클릭 팝오버에 `삭제` 버튼 추가(2개 이상일 때만 표시, `REMOVE_PHYSICAL_DESK` 연결).
  - [src/App.vue](./src/App.vue), [src/components/HandoverModal.vue](./src/components/HandoverModal.vue): 우측 상단 `책상 치우기` 버튼·모달 제목을 `세션 정리`로 통일.
- **바탕화면 바로가기 · 아이콘 생성 표준 문서화**:
  - [HANDOVER.md](./HANDOVER.md) 3절에 [scripts/setup-helper.ps1](./scripts/setup-helper.ps1) 기반 표준 생성 명령 및 `WorkingDirectory` 일치 원칙 명시.

### 2026-12-08: 세션 오전송 방지 · 다크 링크 가독성 · `/plan` 접두사 정리
- **잘못된 세션 전송 방지 (버그 수정 + UX 개선)**:
  - [src/stores/officeStore.js](./src/stores/officeStore.js), [src/stores/actions/taskDeskActions.js](./src/stores/actions/taskDeskActions.js): 탭 전환(`SELECT_AGENT`), 세션 연결(`UPDATE_MAPPING`), 새 탭 생성(`CREATE_TASK_DESK`), 서재 배치(`BIND_SHELF_TO_DESK`) 시 전역 `createNewSession` 플래그가 남아 기존 세션의 `convId`를 덮어쓰던 누수 버그 수정.
  - [src/App.vue](./src/App.vue): 세션 드롭다운 선택 즉시(`@change`) 자동 연결되도록 변경하고 별도 `연결` 버튼 제거.
  - [src/components/PromptConsole.vue](./src/components/PromptConsole.vue): 하단 액션 바에 실제 전송 대상 배지(`대상: [세션명] · convId` / `대상: 새 세션 시작`) 상시 표시.
- **가독성 및 표시 정제**:
  - [src/styles/tokens.scss](./src/styles/tokens.scss), [src/styles/markdown.scss](./src/styles/markdown.scss): 다크 네이비 배경용 저채도 링크 토큰(`$link-color`, `$link-hover`, `$link-visited`) 추가 및 `.markdown-body a` 전역 적용.
  - [server/transcript.js](./server/transcript.js), [src/components/AgentChatPanel.vue](./src/components/AgentChatPanel.vue): `agy --mode plan`이 `USER_INPUT`에 자동 기록하는 선두 `/plan ` 및 `[서재 영역: ...]` 주입 프리픽스 제거.

### 2026-12-07: 아이폰 QR 직통 사진 업로드 (보안 격리 온디맨드 임시 서버)
- **온디맨드 모바일 업로드 서버 & 제어 API**:
  - [server/mobileUploadServer.js](./server/mobileUploadServer.js) 신설 (`qrcode@1.5.4` 추가): 기존 브리지(`127.0.0.1:3110`)는 로컬 전용으로 유지하고, QR 모달이 열린 동안만 `0.0.0.0:3115`(충돌 시 가용 포트)에 24바이트 1회용 토큰(`timingSafeEqual`, 15분 만료) 전용 임시 서버를 실행.
  - 가상 네트워크 어댑터를 후순위로 두고 실제 Wi-Fi/LAN IPv4를 자동 탐지하며, iOS Safari에서 1장씩 순차 `<canvas>` -> JPEG(최대 2048px) 변환 후 `.agent-office-uploads/`에 저장.
  - [server/routes/utilityRoutes.js](./server/routes/utilityRoutes.js), [server/bridge.js](./server/bridge.js): `POST /api/mobile-upload/start`, `POST /api/mobile-upload/stop`, `GET /api/mobile-upload/status` 및 SSE `workflow_photos_added` 브로드캐스트 연결.
- **프론트엔드 QR 모달 & 작업 폼 실시간 자동 첨부**:
  - [src/components/MobileUploadQrModal.vue](./src/components/MobileUploadQrModal.vue), [AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue), [officeStore.js](./src/stores/officeStore.js), [mediaAndPreviewActions.js](./src/stores/actions/mediaAndPreviewActions.js), [App.vue](./src/App.vue): `작업 폼`에 `폰에서 올리기 (QR)` 버튼과 실시간 수신 카운트·다중 IP 선택 모달 추가, 모달 닫기 시 임시 서버 즉시 종료.

### 2026-12-04: 물리 책상과 세션 탭 완전 분리(A안) · 캔버스 `서재` 구역 · 세션 목록 구분
- **물리 책상(`physicalDesks`)과 열린 세션 탭(`sessionTabs`) 분리**:
  - [server/taskDeskStore.js](./server/taskDeskStore.js), [server/routes/taskDeskRoutes.js](./server/routes/taskDeskRoutes.js), [server/bridge.js](./server/bridge.js): `office_tasks*.json`에 `physicalDesks` 배열을 분리 저장하고 `POST /api/desks/create`, `POST /api/desks/rename`, `POST /api/desks/remove` 및 스냅샷 `desks` 필드 추가(`STOP_PROMPT`·스트림·작업 폼 `agentId` 격리 구조 유지).
  - [src/stores/officeStore.js](./src/stores/officeStore.js), [src/stores/actions/taskDeskActions.js](./src/stores/actions/taskDeskActions.js), [src/App.vue](./src/App.vue), [TeamRosterModal.vue](./src/components/TeamRosterModal.vue): `+ 새 세션` 클릭 시 활성 탭 교체 대신 새 빈 세션 탭 추가, 2개 이상 탭일 때 `×` 닫기 지원, 서재 모달 버튼 `현재 탭에 배치`/`새 탭으로 열기`로 정리.
- **2D 캔버스 3구역(`휴게실` · `서재` · `사무실`) 및 인라인 책상 이름 변경**:
  - [src/constants/officeLayout.js](./src/constants/officeLayout.js), [src/components/OfficeCanvas.vue](./src/components/OfficeCanvas.vue): 가로형(`wide`)·세로형(`tall`) 모두 상단 좌측 `휴게실` + 상단 우측 `서재`(2단 책장·보관 영역 태그·클릭 시 서재 모달 오픈) + 하단 `사무실`로 개편.
  - 물리 책상 개수만큼만 사무실 책상을 렌더링하고, 작업 중(`WORKING`/`BLOCKED`) 세션 캐릭터가 빈 물리 책상에 동적 착석. 책상 더블클릭 시 해당 책상 좌표 위 인라인 팝오버로 물리 책상 이름만 변경.
- **세션 목록 이름 유무 구분**:
  - [src/App.vue](./src/App.vue): `formatSessionOptionLabel`에서 사용자 지정 이름(`alias`)이 있는 세션은 `[이름]` 대괄호로 구분 표시.

### 2026-12-03: 인스타그램 피드 게시글 작업 폼(1~3단계) · 멀티 템플릿 확장
- **내장 스킬 및 멀티 템플릿 빌더 (1단계)**:
  - [.agents/skills/instagram-post/SKILL.md](./.agents/skills/instagram-post/SKILL.md) 신설(`<instagram-post>` 명시 호출, 사진 1~10장 캐러셀, 이모지 배제 원칙, 4개 고정 섹션 출력).
  - [src/utils/workflowPromptBuilder.js](./src/utils/workflowPromptBuilder.js)에 `INSTAGRAM_TONE_OPTIONS`, `getWorkflowTemplateMeta`, `buildInstagramPostPrompt`, `buildWorkflowPrompt` 추가 및 `WORKFLOW_TEMPLATES` 멀티 템플릿 메타(블로그 30장 / 인스타 10장) 일반화.
- **인스타 전용 파서 & 미리보기 카드 (2단계)**:
  - [src/utils/instagramDraftParser.js](./src/utils/instagramDraftParser.js), [src/components/AgentInstagramPreviewCard.vue](./src/components/AgentInstagramPreviewCard.vue) 신설 (캐러셀 슬라이드 순서 썸네일 스트립·1번 커버 배지·2,200자 글자 수 체크·`캡션 복사`/`태그 복사`/`전체 복사`·한 줄 수정 루프).
  - [AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue), [AgentChatPanel.vue](./src/components/AgentChatPanel.vue)에 템플릿별 동적 폼(라벨/말투/사진 상한/초과 안내) 및 미리보기 카드 분기 연결.
- **로컬 Chrome 반자동 업로드 준비 & 순차 Lock (3단계)**:
  - [server/integrations/instagramDraftLock.js](./server/integrations/instagramDraftLock.js), [server/integrations/instagramPostDraft.js](./server/integrations/instagramPostDraft.js), [server/routes/integrationRoutes.js](./server/routes/integrationRoutes.js)에 `.agent-office-instagram-profile/` 기반 FIFO 순차 Lock 및 `GET /api/integrations/instagram/status`, `POST /api/integrations/instagram/login`, `POST /api/integrations/instagram/prepare` 추가 (사진 최대 10장·캡션 입력까지만 자동화, 최종 `[공유하기]`는 사용자 직접 클릭, 로그인/2FA/보안 확인 시 자동 우회 없이 사용자 안내).
  - [officeStore.js](./src/stores/officeStore.js), [mediaAndPreviewActions.js](./src/stores/actions/mediaAndPreviewActions.js), [taskDeskActions.js](./src/stores/actions/taskDeskActions.js), [App.vue](./src/App.vue), [AgentInstagramPreviewCard.vue](./src/components/AgentInstagramPreviewCard.vue)에 책상별 `instagramDraftStateByAgent` 및 `[인스타 로그인 창 열기]`/`[인스타 업로드 준비]` 버튼 연결.

### 2026-12-03: 서재 - 책상 - 세션 아키텍처 전환 · 단일 대표 이름 · UX 정비
- **서재(영속 지식) - 책상(공유 작업대) - 세션(실행 작업자) 3계층 전환**:
  - [server/agentRegistry.js](./server/agentRegistry.js): 기존 CLI 표준 경로(`.agents/rules/`, `Rules/Personal/`, 루트 `AGENTS.md`)를 그대로 서재로 취급하며, 각 서재 영역의 `rulePath`·`handoverPath`·`hasRule`·`hasHandover` 자동 탐색 추가.
  - [server/taskDeskStore.js](./server/taskDeskStore.js), [server/routes/taskDeskRoutes.js](./server/routes/taskDeskRoutes.js): 기본 공유 책상 1개 보장(`ensureDefaultTaskDesk`), 서재 배치(`POST /api/tasks/bind-shelf`), 첫 턴 자동 주입 토글(`POST /api/tasks/auto-inject`), 마지막 책상 치우기 시 빈 `책상 1` 초기화 구현.
  - [server/bridge.js](./server/bridge.js): `buildSnapshot()`을 공유 책상 중심으로 단순화하고, 새 세션 첫 턴(`!targetConvId`) 시 배치된 서재 영역의 `rulePath`·`handoverPath`를 `execPrompt`에 자동 주입하도록 연결.
  - [OfficeHudHeader.vue](./src/components/OfficeHudHeader.vue), [TeamRosterModal.vue](./src/components/TeamRosterModal.vue): 우측 상단 `서재` 버튼 및 서재 모달 전환(규칙·인수인계서 미리보기, `현재 책상에 배치`/`새 책상에 배치`, `+ 새 영역 만들기`, `자동 인식 기준 ?` 도움말).
  - [PromptConsole.vue](./src/components/PromptConsole.vue), [HandoverModal.vue](./src/components/HandoverModal.vue): 새 세션 첫 턴 `서재 자동 참조` 배지 추가, 구형 `agent-guide-bar`/`route-recommend-bar` 제거, `인수인계`+`치우기`를 `책상 치우기`(`인수인계서 생성`/`세션 보관`)로 통합.
- **단일 대표 이름 원칙 및 주요 UX·버그 수정**:
  - [server/bridge.js](./server/bridge.js), [src/App.vue](./src/App.vue), [OfficeCanvas.vue](./src/components/OfficeCanvas.vue): `서재 영역 이름 > 세션 이름(alias/첫 질문 요약) > 책상 N` 단일 대표 이름으로 캔버스·상단 탭·타이틀·드롭다운 통일, 세션 드롭다운 내부 ID(`task_mx...`) 제거, `+ 책상 추가` 1클릭 단순화 및 빈 책상 클릭/명판 지원.
  - [src/styles/markdown.scss](./src/styles/markdown.scss), [src/main.js](./src/main.js), [AgentChatPanel.vue](./src/components/AgentChatPanel.vue): `.markdown-body` 전역 공용화로 `.md` 미리보기 모달 스타일 깨짐 해결 및 대화창/실행로그/작업 폼 `전체보기`/`축소` 토글 추가.
  - [AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue), [server/routes/utilityRoutes.js](./server/routes/utilityRoutes.js), [blogDraftParser.js](./src/utils/blogDraftParser.js), [workflowPromptBuilder.js](./src/utils/workflowPromptBuilder.js), [officeStore.js](./src/stores/officeStore.js): 작업 폴더 수동 스킬 설치(`POST /api/skills/install`), 미리보기 카드 파서 완화, `preferDirectExecution`, Pinia HMR(`acceptHMRUpdate`) 적용.
  - [SessionManagerModal.vue](./src/components/SessionManagerModal.vue): 삭제 확인 바 `position: sticky` 고정으로 스크롤 시 삭제 무반응 수정 및 구형 할당/미할당 셀렉트 박스 제거.

### 2026-12-02: 모델 C(고정 비서석 + 동적 병렬 업무 책상) · 네이버 Chrome Lock
- **백엔드 동적 업무 책상 & 스냅샷 통합**:
  - [server/taskDeskStore.js](./server/taskDeskStore.js), [server/routes/taskDeskRoutes.js](./server/routes/taskDeskRoutes.js) 신설 (`POST /api/tasks/create`, `POST /api/tasks/clear`). 작업 중인 책상을 치울 때도 `provider.stopJob` + `syncAbortedExplicitState` 최우선 중단 절차를 먼저 수행한 뒤 정리(`archived: true`)합니다.
  - [server/bridge.js](./server/bridge.js) `buildSnapshot()`에 고정 로스터와 활성 `taskDesks`를 병합하고, 업무 책상에서 첫 CLI 실행 시 생성된 `convId`를 `office_tasks*.json`에 자동 바인딩합니다(`isTaskDesk: true` 책상은 지침/위임 프리픽스 미주입).
- **네이버 Chrome 순차 Lock 큐**:
  - [server/integrations/naverDraftLock.js](./server/integrations/naverDraftLock.js) 및 [server/routes/integrationRoutes.js](./server/routes/integrationRoutes.js)에 FIFO Promise 큐(`enqueueNaverChromeTask`)와 `GET /api/integrations/naver-blog/status`를 추가해 단일 Chrome 프로필 충돌을 방지합니다.
- **프론트엔드 `[+ 새 업무]` · `작업 폼` 자동 오픈 · 책상별 상태 격리 · `[치우기]`**:
  - [src/stores/actions/taskDeskActions.js](./src/stores/actions/taskDeskActions.js), [mediaAndPreviewActions.js](./src/stores/actions/mediaAndPreviewActions.js), [officeStore.js](./src/stores/officeStore.js), [src/App.vue](./src/App.vue), [AgentChatPanel.vue](./src/components/AgentChatPanel.vue), [AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue) 반영.
  - `.agent-tabs`의 `[+ 새 업무]`에서 이름만 입력하면 즉시 빈 책상이 추가·선택되고 `작업 폼` 탭이 열리며, 책상별 탭(`activeTabByAgent`)·입력값(`workflowFormByAgent`)·사진·임시저장 상태(`naverDraftStateByAgent`)가 독립 유지됩니다. 완료 후 상단 `[치우기]` 버튼으로 수동 정리합니다.

### 2026-12-02: 스킬 호출 체계 · UX Copy 정리 · 코어 리팩토링 · 체험단 작업 폼(1~3단계)
- **명시적 스킬 호출 규칙 및 UI 선택기**:
  - [AGENTS.md](./AGENTS.md) 4절에 `<스킬명> {프롬프트}` 명시 호출 원칙 추가, [.agents/skills/ux-copy/SKILL.md](./.agents/skills/ux-copy/SKILL.md) 및 [.agents/skills/naver-experience-blog/SKILL.md](./.agents/skills/naver-experience-blog/SKILL.md) 생성, [design-review/SKILL.md](./.agents/skills/design-review/SKILL.md) 규칙 통일.
  - [server/agentRegistry.js](./server/agentRegistry.js) `scanWorkspaceSkills()`와 [src/components/PromptConsole.vue](./src/components/PromptConsole.vue) `스킬` 팝오버 선택기 연동.
- **UX Copy 10건 정리 및 코어 리팩토링 (핵심 3파일 합계 -907줄)**:
  - [AgentChatPanel.vue](./src/components/AgentChatPanel.vue)에서 [AgentSessionTokenBar.vue](./src/components/AgentSessionTokenBar.vue), [AgentRawLogTab.vue](./src/components/AgentRawLogTab.vue), [AgentFilePreviewModal.vue](./src/components/AgentFilePreviewModal.vue) 분리 및 하드코딩 hex 색상 8건 -> 0건([tokens.scss](./src/styles/tokens.scss) 토큰화).
  - [server/bridge.js](./server/bridge.js) 외곽 REST 라우트 12개를 [server/routes/agentRoutes.js](./server/routes/agentRoutes.js), [server/routes/utilityRoutes.js](./server/routes/utilityRoutes.js)로 분리(`STOP_PROMPT`·스냅샷 코어 미변경).
  - [src/stores/officeStore.js](./src/stores/officeStore.js)에서 [officeStorePrefs.js](./src/stores/officeStorePrefs.js), [src/stores/actions/teamActions.js](./src/stores/actions/teamActions.js), [src/stores/actions/mediaAndPreviewActions.js](./src/stores/actions/mediaAndPreviewActions.js) 분리.
- **체험단 블로그 `작업 폼` 1~3단계 구현 및 실사용 검증**:
  - **1단계**: [AgentWorkflowFormTab.vue](./src/components/AgentWorkflowFormTab.vue) 및 [workflowPromptBuilder.js](./src/utils/workflowPromptBuilder.js) 추가 (가이드라인·사진 최대 30장·메모·말투 입력 -> `<naver-experience-blog>` 자동 조립). 일반 채팅 첨부(`attachmentsByAgent`)와 작업 폼 사진(`workflowPhotosByAgent`) 상태 분리.
  - **2단계**: `GET /api/file/raw` 허용 경로 이미지 안전 서빙 추가, [blogDraftParser.js](./src/utils/blogDraftParser.js) 및 [AgentBlogPreviewCard.vue](./src/components/AgentBlogPreviewCard.vue) 구현 (제목 선택·복사·가이드 체크·사진 썸네일 미리보기·한 줄 수정 루프).
  - **3단계**: Node `v16.20.2` 호환 `playwright-core@1.41.2` 기반 로컬 Chrome 임시저장 연동([server/integrations/naverBlogDraft.js](./server/integrations/naverBlogDraft.js), [server/routes/integrationRoutes.js](./server/routes/integrationRoutes.js)). 계정 정보 미저장, 최초 1회 사용자 직접 로그인, 자동 발행 없이 임시저장 후 브라우저 유지.

### 2026-12-01: 범용 팀 구성 · 중앙 `Master` 오케스트레이션(1~3단계) · UX 개선
- **1단계 (팀 프리셋 · 한글 표시명 · 예시 칩 · 빈 폴더 `AGENTS.md` 초기화)**:
  - [server/teamPresets.js](./server/teamPresets.js), [shared/teamBuilder.mjs](./shared/teamBuilder.mjs), [server/agentRegistry.js](./server/agentRegistry.js), [src/components/TeamRosterModal.vue](./src/components/TeamRosterModal.vue)에 `빠른 구성`(콘텐츠·소프트웨어·리서치·JSON 팀 불러오기 4버튼) 및 `고급 구성`(`사용자 정의` Enter/버튼 확정 생성 + 역할 요약 연동 자동 지침·예시 채우기) 구현.
  - 빈 폴더 일괄 생성 시 루트 `AGENTS.md` 자동 생성(기존 파일 미덮어쓰기), [server/bridge.js](./server/bridge.js) 및 [server/transcript.js](./server/transcript.js)에서 Antigravity·Codex 공용 새 세션 역할 지침 프리픽스 주입·정리, [src/components/PromptConsole.vue](./src/components/PromptConsole.vue) 원클릭 예시 칩(`방식 1`) 추가.
- **2·3단계 (실시간 담당자 추천 · `Master` 원클릭 위임/증원 카드)**:
  - [shared/teamBuilder.mjs](./shared/teamBuilder.mjs), [src/stores/officeStore.js](./src/stores/officeStore.js), [src/components/PromptConsole.vue](./src/components/PromptConsole.vue), [src/components/AgentChatPanel.vue](./src/components/AgentChatPanel.vue)에 입력 문구 기반 담당자 추천 배너, `[위임: ...]` 원클릭 실행 카드, `[에이전트 추가: ...]` 증원 제안 카드(`HIRE_AND_DISPATCH_AGENT` + `AGENTS.md` 표 동기화) 구현.
- **세션·선택·복사·헤더 UX 개선**:
  - [src/stores/officeStore.js](./src/stores/officeStore.js) 워크스페이스별 `selectedAgentId` 영속화 및 스냅샷 무단 덮어쓰기 방지.
  - [src/App.vue](./src/App.vue), [server/transcript.js](./server/transcript.js), [server/providers/codexProvider.js](./server/providers/codexProvider.js) 경로별 세션 `<optgroup>` 분리 및 `transcript.jsonl`/Codex 헤더 보조 경로 파싱.
  - [src/components/AgentChatPanel.vue](./src/components/AgentChatPanel.vue) `[RESPONSE]` 마크다운+HTML 동시 `복사` 버튼 추가, [src/components/OfficeHudHeader.vue](./src/components/OfficeHudHeader.vue) 미동작 계정 배지 제거, [AGENTS.md](./AGENTS.md) UI 텍스트 최소화 원칙 추가.

### 2026-11-26: 멀티 프로바이더 · 토큰 기간 집계 · 세션 관리 (`45d14ff`)
- **멀티 프로바이더(`Antigravity` / `Codex`) 어댑터**
  - [server/providers/index.js](./server/providers/index.js), [antigravityProvider.js](./server/providers/antigravityProvider.js), [codexProvider.js](./server/providers/codexProvider.js), [ProviderSelectScreen.vue](./src/components/ProviderSelectScreen.vue)로 첫 화면 프로바이더 선택 및 프로바이더별 세션·매핑·실행 상태 격리.
- **토큰 사용량 · 기간 · 일자별(`byDate`) 집계**
  - [server/transcript.js](./server/transcript.js), [codexProvider.js](./server/providers/codexProvider.js), [bridge.js](./server/bridge.js)에서 세션 시작/종료(`startedAtIso`, `lastActiveIso`, `durationMs`)와 일자별 `byDate`, 전체 `tokenSummary` (`todayTokens`, `last7dTokens`, `last30dTokens`, `periodStartIso`, `periodEndIso`) 집계.
  - [src/utils/formatters.js](./src/utils/formatters.js), [OfficeHudHeader.vue](./src/components/OfficeHudHeader.vue), [AgentChatPanel.vue](./src/components/AgentChatPanel.vue), [TokenUsageModal.vue](./src/components/TokenUsageModal.vue)에 `전체 스캔 / 오늘 / 최근 7일 / 최근 30일` 기간 탭 및 사용 기간 표시 구현.
- **세션 관리 · 작업 종료 · 보관/삭제**
  - [SessionManagerModal.vue](./src/components/SessionManagerModal.vue) 및 `POST /api/sessions/meta`(별칭·보관), `POST /api/sessions/terminate`(강제 중단 및 `BLOCKED` 전환), `DELETE /api/sessions/:convId`(경로 검증 포함 삭제) 추가.

### 2026-11-25: 수동 세션 매핑 전환 시 이전 중단 상태 간섭 수정
- **원인**: `runtime.finishedJobs`의 `agentId` 단위 잔존, `buildSnapshot()`의 자동 매칭 우선순위, `sessionCache`의 `manualRole` 미비교로 수동 매핑 변경이 덮어써지던 문제.
- **해결**: [server/bridge.js](./server/bridge.js), [server/agyRunner.js](./server/agyRunner.js), [server/providers/codexProvider.js](./server/providers/codexProvider.js), [server/transcript.js](./server/transcript.js), [src/components/PromptConsole.vue](./src/components/PromptConsole.vue), [src/stores/officeStore.js](./src/stores/officeStore.js)에서 `abortedSessions` 세션 격리, 수동 매핑 `convId` 우선 선택, `sessionCache` `manualRole` 캐시 키 비교, `STOP_PROMPT` 시 `convId` 동반 전달 적용.

---

## 3. 배포 · 업데이트 스크립트 및 운영 유의사항

- **원클릭 실행/설치/배포 스크립트**:
  - [scripts/launch-office.cmd](./scripts/launch-office.cmd): `3110` 포트 브리지 서버(`node server/bridge.js`) 실행 및 `http://127.0.0.1:3110` 브라우저 오픈.
  - [scripts/install-and-update.cmd](./scripts/install-and-update.cmd): 최초 설치·업데이트·바탕화면 바로가기(`Agent Office CLI`, `Agent Office 업데이트`) 생성. `.git`이 없는 `.zip` 배포본에서도 Git 설치 시 `origin/main` 자동 연결 후 `git pull`, Git 미설치 시 공개 저장소 `main.zip`을 내려받아 `office_*.json` 로컬 설정을 보존한 채 패치합니다.
  - [scripts/pack-release.ps1](./scripts/pack-release.ps1): 프로덕션 빌드(`dist/`) 포함 배포용 `release/agent-office-cli-bundle.zip` 생성(`.gitignore` 제외).
- **바탕화면 바로가기 · 아이콘 생성 표준** ([scripts/setup-helper.ps1](./scripts/setup-helper.ps1#L44-L62)):
  - 다른 PC나 새 경로에서 아이콘 생성 요청 시 임의 스크립트를 새로 짜지 않고 아래 공용 명령을 사용합니다.
    - `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup-helper.ps1 -Action shortcuts -RootDir "<실제_설치경로>"`
  - 생성 규격 (`WScript.Shell` COM 객체, 바탕화면 경로 `[Environment]::GetFolderPath('Desktop')`):
    1. `Agent Office CLI.lnk`: 대상 `<RootDir>\scripts\launch-office.cmd`, 작업 폴더 `<RootDir>`, 아이콘 `C:\Windows\System32\shell32.dll,21`
    2. `Agent Office 업데이트.lnk`: 대상 `<RootDir>\scripts\install-and-update.cmd`, 작업 폴더 `<RootDir>`, 아이콘 `C:\Windows\System32\shell32.dll,238`
  - **주의**: `office_*.json`(세션 별칭·책상·설정)은 실행 폴더(`PROJECT_ROOT`)에 저장되므로, 바로가기의 `WorkingDirectory`와 대상 경로는 반드시 실제 사용하는 저장소/설치 폴더와 일치시켜야 합니다.
- 백엔드(`server/`) 변경 사항을 실제 서비스 포트(`3110`)에 반영하려면 기존 `yarn.cmd dev` 또는 `yarn.cmd bridge` 프로세스를 재시작해야 합니다.
- 정적 서빙 모드(`yarn.cmd bridge`) 사용 시 최신 프론트엔드 번들(`dist/`) 생성을 위해 `npm.cmd run build` 또는 `yarn.cmd build`를 실행하세요.

---

## 4. 결정 완료 사항 및 후속 과제

- **제품 구조 확정**: **서재(CLI 표준 규칙·인수인계서 영속 보관) - 책상(기본 1개 공유 좌석 + 1클릭 증설) - 세션(실행 작업자)** 3계층 구조, 단일 대표 이름 원칙, `[네이버 임시저장]` 브리지 서버 FIFO 순차 Lock 적용 완료.
- **참고 (기존 테스트 정합성)**: `08df3f6`의 모달 분리(`AgentFilePreviewModal.vue`) 이후 기존 [tests/verify.js](./tests/verify.js) 72행이 `AgentChatPanel.vue` 내 `<BaseModal>` 직접 포함 여부를 검사해 실패하므로, 필요 시 테스트 타깃을 분리된 모달 컴포넌트로 맞추는 정리가 필요합니다.
