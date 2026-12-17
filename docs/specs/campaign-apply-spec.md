# 기능 스펙 및 구현 계획: 체험단 반자동 신청 도우미 (`modules/campaign-apply/`)

## 1. 목표 및 설계 원칙
- 여자친구가 체험단 사이트에서 공고를 확인하고 신청할 때 가장 시간이 많이 드는 **공고 정리 · 맞춤 신청 멘트 작성 · 신청 폼 입력 · 당첨/마감 관리**를 반자동(B안)으로 지원합니다.
- 기존 탈부착 모듈 구조(`modules/<id>/`)로 구현해 `모듈` 토글로 ON/OFF하거나 폴더 삭제로 제거할 수 있습니다.
- **계정 안전 및 보안 불변 원칙**:
  - 체험단 사이트 ID·비밀번호는 저장하지 않습니다.
  - 전용 로컬 Chrome 프로필(`.agent-office-campaign-profile/`)에 사용자가 직접 1회 로그인해 세션을 유지합니다.
  - **최종 `[신청하기]` 버튼은 절대 자동 클릭하지 않습니다.** 폼 입력까지만 수행하고 브라우저 창을 유지해 사용자가 직접 검토·클릭합니다.
  - CAPTCHA, 본인인증, 봇 차단 화면은 우회하지 않으며 감지 시 즉시 사용자에게 안내합니다.

---

## 2. 기능 스펙 체크리스트 (구현 완료 후 누락 점검용)

### A. 블로거 프로필 설정
- [x] **`SPEC-01` 블로거 기본 프로필 저장/재사용**: 블로그 URL, 닉네임, 주력 주제/강점, 촬영/리뷰 스타일, 선호 방문 시간대를 로컬 JSON(`office_campaigns.json`, Git 제외)에 1회 저장하고 모든 공고 멘트 생성·폼 채우기에 자동 반영.

### B. 체험단 공고 불러오기
- [x] **`SPEC-02` 공고 URL 자동 추출**: 체험단 공고 URL을 입력하고 `[공고 불러오기]` 클릭 시, 제목·제공 내역·마감일·모집/신청 인원·필수 조건 텍스트를 추출해 작업 폼에 자동 입력.
- [x] **`SPEC-03` 텍스트 붙여넣기 폴백**: 로그인 전용 페이지나 동적 차단 페이지에서 URL 추출이 제한될 경우, 공고 내용을 직접 붙여넣어 동일하게 진행 가능.

### C. 공고별 맞춤 신청 멘트 생성
- [x] **`SPEC-04` 전용 스킬 출력 규격 (`<campaign-apply-pitch>`)**: `modules/campaign-apply/SKILL.md` 기반으로 블로거 프로필 + 공고 조건을 반영한 3개 고정 섹션 출력 (`공고 핵심 요약`, `맞춤 신청 멘트 2안 [담백형 / 적극 어필형]`, `당첨 시 체크포인트`).
- [x] **`SPEC-05` 신청 멘트 미리보기·편집 카드**: 1안/2안 라디오 선택, 카드 내 멘트 직접 수정, 실시간 글자 수 표시, 원클릭 복사, 한 줄 수정 요청 루프.

### D. 로컬 Chrome 반자동 신청 준비 (B안 핵심)
- [x] **`SPEC-06` 전용 Chrome 프로필 & 순차 Lock**: `.agent-office-campaign-profile/` + FIFO 순차 Lock 큐로 동시 충돌 방지, `[체험단 로그인 창 열기]` 버튼으로 사용자가 자주 쓰는 체험단 사이트에 1회 직접 로그인 유지.
- [x] **`SPEC-07` 공고 열기 및 신청 폼 자동 채우기**: `[Chrome 신청 폼 채우기]` 클릭 시 로컬 Chrome으로 공고 URL을 열고, 사이트별 어댑터 + 범용 휴리스틱(신청 한마디 `textarea`, 블로그 URL `input`, 방문 희망 등)으로 입력칸 자동 채움. 폼을 찾지 못하면 선택한 멘트를 클립보드에 자동 준비해 즉시 붙여넣기 안내.
- [x] **`SPEC-08` 반자동 안전 정지 및 인증 안내**: 최종 `[신청하기]` 버튼은 클릭하지 않고 창을 유지. 로그인 필요·본인인증·CAPTCHA 화면 감지 시 우회 시도 없이 상태 메시지로 사용자 직접 처리 안내.

### E. 신청·당첨·마감 트래커 & 블로그 글쓰기 연동
- [x] **`SPEC-09` 신청 이력 및 상태 관리**: 공고별 `준비중` / `신청완료` / `당첨` / `리뷰완료` / `미선정` 상태 전환, 발표일·리뷰 마감일 입력 및 D-day 자동 계산 (`office_campaigns.json` 저장).
- [x] **`SPEC-10` 당첨 공고 -> 블로그 작업 폼 연동**: `당첨` 상태 공고에서 `[블로그 글쓰기 폼으로 보내기]` 클릭 시, 공고 제목·제공 내역·조건을 기존 `네이버 체험단 블로그` 작업 폼 가이드라인에 자동 채워 즉시 글 작성으로 전환.
- [x] **`SPEC-11` 필터 및 마감 임박 강조**: 상태별 필터(`전체` / `신청완료` / `당첨`) 및 리뷰 마감 D-3 이내 항목 강조 표시, 개별 삭제 지원.

### F. 모듈 탈부착 및 품질 기준
- [x] **`SPEC-12` 독립 모듈 및 코어 무결성**: `modules/campaign-apply/` 독립 배치, `모듈` 팝오버 OFF 시 UI 숨김 및 라우트 `404` 차단, `tokens.scss` 변수만 사용(하드코딩 색상 0개), Node.js `v16.20.2` 호환, `.gitignore`에 `.agent-office-campaign-profile/`·`office_campaigns.json` 추가.

---

## 3. 변경 예정 파일 구성

### 코어 최소 수정 (2곳)
- `[MODIFY]` `.gitignore`: `.agent-office-campaign-profile/`, `office_campaigns*.json` 추가.
- `[MODIFY]` `src/components/AgentWorkflowFormTab.vue`: `SPEC-10`(당첨 공고 -> 블로그 작업 폼 가이드라인 전달 이벤트 수신) 1개 핸들러 연결.

### 독립 모듈 신설 (`modules/campaign-apply/`)
- `[NEW]` `modules/campaign-apply/manifest.json`
- `[NEW]` `modules/campaign-apply/SKILL.md` (`<campaign-apply-pitch>`)
- `[NEW]` `modules/campaign-apply/server/campaignStore.js` (프로필 + 신청/마감 트래커 JSON 저장소)
- `[NEW]` `modules/campaign-apply/server/chromeLock.js` (FIFO 순차 Lock)
- `[NEW]` `modules/campaign-apply/server/siteAdapters.js` (주요 체험단 사이트별 셀렉터 어댑터 + 범용 휴리스틱)
- `[NEW]` `modules/campaign-apply/server/campaignBrowser.js` (`playwright-core` 기반 공고 추출 · 로그인 창 열기 · 반자동 폼 채우기)
- `[NEW]` `modules/campaign-apply/server/routes.js` (`/api/modules/campaign-apply/*` REST 라우트)
- `[NEW]` `modules/campaign-apply/client/parser.js` (멘트 3개 섹션 파서)
- `[NEW]` `modules/campaign-apply/client/PhotoToolbar.vue` (공고 URL 추출 바 + 블로거 프로필 설정 토글 + 신청 트래커 요약)
- `[NEW]` `modules/campaign-apply/client/PreviewCard.vue` (멘트 1안/2안 선택·수정·복사 + `[로그인 창 열기]` / `[Chrome 신청 폼 채우기]` + 트래커 저장/상태 전환/블로그 폼 전달)
- `[NEW]` `modules/campaign-apply/client/index.js` (모듈 엔트리)

---

## 4. 대상 플랫폼 우선순위 (확정)

- **1순위 — 네이버 체험단 전용 어댑터**:
  - 네이버 쇼핑 / 스마트스토어 / 브랜드스토어 (`smartstore.naver.com`, `brand.naver.com`, `shopping.naver.com`)
  - 네이버 카페 / 블로그 댓글 신청형 (`cafe.naver.com`, `blog.naver.com` — `iframe` 내부 입력칸 포함)
  - 네이버 폼 신청서 (`form.office.naver.com`, `naver.me` — 질문 라벨 기반 입력 매칭)
  - 로그인 창 기본 URL: `https://nid.naver.com/nidlogin.login`
- **2순위 — 일반 체험단 사이트 범용 휴리스틱**:
  - 리뷰노트·레뷰 등 기타 체험단 사이트 URL도 공통 라벨/플레이스홀더 탐색 및 클립보드 폴백으로 지원.

---

## 5. 검증 계획
1. 백엔드 전 파일 `node -c` 구문 검사 (Node.js `v16.20.2` 호환 확인).
2. `PhotoToolbar.vue`, `PreviewCard.vue` 하드코딩 hex 색상 `0건` 검사.
3. `yarn.cmd build` 프로덕션 빌드 통과 확인.
4. 단위 테스트: `campaignStore.js`(프로필/트래커 CRUD·D-day), `parser.js`(3개 섹션 파싱), `siteAdapters.js`(URL 매칭), `moduleLoader.js`(ON/OFF 시 `404` 차단).
5. 완료 후 본 문서의 `SPEC-01` ~ `SPEC-12` 체크리스트를 항목별로 대조 검증.
