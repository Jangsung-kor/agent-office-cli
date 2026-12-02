---
name: ux-copy
description: Audit and tighten Korean/English UI microcopy in Vue components, HTML, or screenshots to eliminate verbose instructions, duplicate labels, and non-interactive clutter (AGENTS.md rule 6). Explicit trigger only - "<ux-copy>". Do not auto-trigger on general requests.
---

# UX Copy & Minimal Text Audit

UI 컴포넌트(`.vue`, HTML) 또는 화면 스크린샷에서 **불필요하게 긴 설명, 중복 안내 문구, 장황한 버튼/라벨**을 찾아 최소한의 핵심 단어로 압축합니다.

---

## 1. 점검 기준 (5대 원칙)

1. **버튼 · 액션 라벨 압축 (2~8자 권장)**:
   - 핵심 동작(명사 또는 동사+목적어)만 남깁니다. (예: `"클릭하여 새로고침하기"` -> `"새로고침"`, `"입력창으로 보내기"` -> `"입력창 채우기"`)
   - `"~하기"`, `"~을/를 진행합니다"` 등 불필요한 서술형 어미를 제거합니다.
2. **중복 안내 제거 (Single Source of Truth)**:
   - 라벨, `placeholder`, `title` 툴팁, 하단 부연 설명이 동일한 내용을 2곳 이상에서 반복하면 1곳만 남기고 나머지는 제거합니다.
   - UI 구조만 봐도 알 수 있는 자명한 설명 문단(`<p class="desc">`, `.preview-note`)은 삭제합니다.
3. **빈 상태 · 로딩 · 오류 문구 간결화**:
   - **빈 상태**: `현재 상태 1줄` (+ 필요 시 행동 1개)만 표시합니다.
   - **오류 문구**: `무엇이 실패했는지 + 다음 조치` 1~2줄로 제한하고, 장황한 사과/수식어를 배제합니다.
4. **비기능 상태 배지 정리**:
   - 클릭 동작이 없고 인접 영역(탭 점, 캔버스, 버튼 카운트)에서 이미 보이는 중복 상태 배지는 제거 후보로 분류합니다.
5. **실무 어조 유지 (No AI-Flavor / No Emoji)**:
   - 과장 표현(`완벽한`, `혁신적`, `최적의`), 감정성 이모지, 불필요한 존댓말 장문을 UI 마이크로카피에서 제거합니다.

---

## 2. 실행 절차

### Step 1. 대상 수집
- 스크린샷이 첨부된 경우 시각적 밀도와 반복 텍스트를 먼저 파악합니다.
- 코드 점검 시 대상 `.vue` 파일의 `<template>` 내 버튼, 라벨, `placeholder`, 안내 문구, 배지를 우선 스캔합니다.

### Step 2. 감사 리포트 작성 (수정 전 보고)
발견된 항목을 **최대 10건** 이내의 우선순위 표로 정리합니다.

| 우선순위 | 위치 (파일:줄) | 현재 문구 (Before) | 개선안 (After) | 사유 |
| --- | --- | --- | --- | --- |
| 높음 | `Component.vue:42` | 긴 안내 문구 | 핵심 단어 또는 삭제 | placeholder와 중복 |

### Step 3. 적용 및 검증 (사용자 요청 시)
- 사용자가 개선안 적용을 승인하면 해당 컴포넌트의 텍스트를 수정합니다.
- 수정 후 `npm.cmd run test` 및 `npm.cmd run build`로 깨짐 여부를 검증합니다.
