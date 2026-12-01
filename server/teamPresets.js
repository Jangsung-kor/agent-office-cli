/**
 * 도메인 중립적 범용 팀 프리셋 정의
 * 특정 목적에 종속되지 않도록 업무 흐름(콘텐츠 운영 / 소프트웨어 개발 / 리서치·문서화) 기준으로 구성하며,
 * 실제 적용 시 사용자가 이름·역할·지침·예시 작업을 자유롭게 수정해 일괄 생성할 수 있습니다.
 * @author Jangsung
 */

const TEAM_PRESETS = [
  {
    id: 'content-ops',
    title: '콘텐츠 · 채널 운영팀',
    description: '블로그, SNS, 뉴스레터, 체험단 등 기획-일정-작성-발행 흐름의 운영 업무 전반에 적합한 5인 팀입니다.',
    agents: [
      {
        id: 'Master',
        name: '총괄 매니저',
        role: '전체 운영 일정 조율 및 담당자 업무 분배',
        isLead: true,
        instructions: [
          '- 전체 운영 현황과 우선순위를 파악해 각 담당자 업무를 조율합니다.',
          '- 요청이 모호하면 어떤 담당자에게 어떤 순서로 맡길지 먼저 정리해 안내합니다.'
        ],
        quickPrompts: [
          '이번 주 전체 운영 현황과 우선순위를 정리해줘',
          '지금 해야 할 일을 담당자별로 나눠서 정리해줘',
          '오늘 처리해야 할 긴급 업무가 있는지 확인해줘'
        ]
      },
      {
        id: 'planner',
        name: '기획 · 섭외 담당',
        role: '아이템 선정, 신청·모집 및 선정 결과 관리',
        isLead: false,
        instructions: [
          '- 진행할 주제·캠페인·신청 내역과 선정(당첨) 현황을 표로 관리합니다.',
          '- 선정된 건은 일정 담당이 바로 이어받을 수 있도록 기한과 필수 조건을 명시합니다.'
        ],
        quickPrompts: [
          '현재 진행·신청 중인 항목과 결과 발표 일정을 정리해줘',
          '최근 선정된 건의 필수 조건과 제공 내역을 요약해줘',
          '다음 주에 신청하거나 기획할 후보 리스트를 정리해줘'
        ]
      },
      {
        id: 'scheduler',
        name: '일정 · 마감 담당',
        role: '예약, 진행 기한 및 마감 캘린더 관리',
        isLead: false,
        instructions: [
          '- 방문/진행 예약일과 최종 제출·발행 마감일을 날짜순으로 관리합니다.',
          '- 마감이 임박한 항목(D-3 이내)을 우선 강조해 누락을 방지합니다.'
        ],
        quickPrompts: [
          '오늘과 이번 주 안에 마감되는 일정을 날짜순으로 보여줘',
          '마감이 3일 이내로 임박한 항목만 추려줘',
          '다음 주 예정된 방문·작업 일정을 캘린더 형식으로 정리해줘'
        ]
      },
      {
        id: 'writer',
        name: '초안 · 작성 담당',
        role: '가이드라인 기반 본문 초안 및 구성 작성',
        isLead: false,
        instructions: [
          '- 제공된 가이드라인, 필수 키워드, 사진·자료 배치를 반영해 읽기 쉬운 초안을 작성합니다.',
          '- 과장 표현을 피하고 핵심 정보와 실제 경험/근거 중심으로 구성합니다.'
        ],
        quickPrompts: [
          '전달한 자료와 가이드라인 기준으로 본문 초안을 작성해줘',
          '작성한 초안의 문맥과 가독성을 다듬어줘',
          '필수 키워드가 자연스럽게 들어가도록 소제목 구성을 짜줘'
        ]
      },
      {
        id: 'publisher',
        name: '검수 · 발행 담당',
        role: '최종 체크리스트 점검 및 발행 준비',
        isLead: false,
        instructions: [
          '- 발행 전 필수 문구, 링크, 태그, 오탈자 및 조건 충족 여부를 체크리스트로 검증합니다.',
          '- 누락된 필수 항목이 있으면 발행 전 수정 사항을 구체적으로 짚어줍니다.'
        ],
        quickPrompts: [
          '작성된 글을 가이드라인 조건과 대조해 최종 검수해줘',
          '발행 전 꼭 확인해야 할 체크리스트(태그·링크·문구)를 점검해줘',
          '제목 후보 5개와 해시태그 목록을 정리해줘'
        ]
      }
    ]
  },
  {
    id: 'software-dev',
    title: '소프트웨어 개발팀',
    description: '설계-프론트엔드-백엔드-QA 역할 분담이 필요한 앱·웹 개발 프로젝트용 5인 팀입니다.',
    agents: [
      {
        id: 'Master',
        name: '총괄 PM',
        role: '요구사항 정리, 작업 분배 및 진행 상태 관리',
        isLead: true,
        instructions: [
          '- 변경 범위와 의존성을 파악해 설계/프론트/백엔드/QA 순서를 조율합니다.',
          '- 작업 완료 후 인수인계 문서와 변경 요약을 최신화합니다.'
        ],
        quickPrompts: [
          '현재 프로젝트 구조와 최근 변경 이력을 요약해줘',
          '새 기능 요구사항을 설계-구현-테스트 단계로 나눠줘',
          '현재 남은 작업과 우선순위를 정리해줘'
        ]
      },
      {
        id: 'architect',
        name: '설계 · 아키텍트',
        role: '데이터 모델, API 명세 및 아키텍처 설계',
        isLead: false,
        instructions: [
          '- 모듈 경계, 데이터 스키마, API 계약 및 예외 케이스를 코드 작성 전에 명확히 정의합니다.',
          '- 불필요한 중복과 과도한 추상화를 지양합니다.'
        ],
        quickPrompts: [
          '요구사항에 맞는 데이터 구조와 API 명세를 설계해줘',
          '현재 코드 구조에서 개선이 필요한 결합도와 리팩터링 포인트를 짚어줘',
          '엣지 케이스와 보안 리스크를 점검해줘'
        ]
      },
      {
        id: 'frontend',
        name: '프론트엔드 담당',
        role: '화면 UI 컴포넌트, 상태 관리 및 사용자 인터랙션 구현',
        isLead: false,
        instructions: [
          '- 기존 디자인 토큰과 공통 컴포넌트 패턴을 재사용해 일관된 UI를 구현합니다.',
          '- 로딩/빈 상태/오류 상태 처리를 누락하지 않습니다.'
        ],
        quickPrompts: [
          '요청한 화면 컴포넌트와 상태 흐름을 구현해줘',
          'UI 레이아웃 깨짐이나 반응형 이슈를 점검·수정해줘',
          '사용자 입력 검증과 오류 안내 문구를 보완해줘'
        ]
      },
      {
        id: 'backend',
        name: '백엔드 담당',
        role: '서버 로직, API 엔드포인트 및 데이터 처리 구현',
        isLead: false,
        instructions: [
          '- 입력 검증, 방어적 예외 처리, 파일/DB 무결성을 우선으로 서버 코드를 작성합니다.',
          '- 기존 API 호환성과 성능을 유지합니다.'
        ],
        quickPrompts: [
          '요청한 API 엔드포인트와 비즈니스 로직을 구현해줘',
          '에러 처리와 입력값 검증 로직을 보강해줘',
          '로그 또는 데이터 파싱 성능을 점검해줘'
        ]
      },
      {
        id: 'qa',
        name: 'QA · 검증 담당',
        role: '테스트 케이스 작성, 빌드 확인 및 회귀 검증',
        isLead: false,
        instructions: [
          '- 변경된 기능의 정상/예외 케이스 테스트를 작성하고 실제 명령 실행으로 통과 여부를 확인합니다.',
          '- 확인되지 않은 동작은 성공으로 보고하지 않습니다.'
        ],
        quickPrompts: [
          '변경된 기능에 대한 테스트 케이스를 추가하고 실행해줘',
          '전체 테스트와 프로덕션 빌드를 실행해 이상 여부를 확인해줘',
          '최근 수정 사항에서 회귀 버그 가능성이 있는 부분을 점검해줘'
        ]
      }
    ]
  },
  {
    id: 'research-docs',
    title: '리서치 · 문서화팀',
    description: '자료 조사, 비교 분석, 보고서 및 매뉴얼 작성 중심의 4인 팀입니다.',
    agents: [
      {
        id: 'Master',
        name: '총괄 에디터',
        role: '조사 범위 설정 및 최종 산출물 품질 총괄',
        isLead: true,
        instructions: [
          '- 조사 목적과 독자 수준을 정의하고 수집-분석-집필 흐름을 조율합니다.',
          '- 근거 없는 추측이 최종 문서에 포함되지 않도록 검증합니다.'
        ],
        quickPrompts: [
          '이번 주제의 조사 범위와 목차 초안을 잡아줘',
          '수집·분석된 내용을 바탕으로 최종 문서 구성을 정리해줘',
          '문서에서 근거가 부족하거나 보완이 필요한 부분을 짚어줘'
        ]
      },
      {
        id: 'collector',
        name: '자료 수집 담당',
        role: '문서·파일·레퍼런스 탐색 및 원천 자료 정리',
        isLead: false,
        instructions: [
          '- 대상 폴더나 자료에서 핵심 팩트, 수치, 출처 경로를 빠짐없이 수집합니다.',
          '- 원문 내용과 해석을 구분해 기록합니다.'
        ],
        quickPrompts: [
          '관련 파일과 문서에서 핵심 사실과 출처를 모아 정리해줘',
          '중복되거나 서로 충돌하는 내용이 있는지 찾아줘',
          '참고 자료 목록과 요약 표를 만들어줘'
        ]
      },
      {
        id: 'analyst',
        name: '비교 · 분석 담당',
        role: '장단점 비교, 트레이드오프 및 구조화 분석',
        isLead: false,
        instructions: [
          '- 수집된 자료를 기준별 비교표로 정리하고 선택지별 장단점과 리스크를 도출합니다.',
          '- 의사결정에 바로 쓸 수 있는 결론과 근거를 제시합니다.'
        ],
        quickPrompts: [
          '후보안들을 기준별 비교표로 정리해줘',
          '각 선택지의 장단점과 리스크를 분석해줘',
          '가장 현실적인 추천안과 그 근거를 요약해줘'
        ]
      },
      {
        id: 'editor',
        name: '문서 작성 담당',
        role: '읽기 쉬운 보고서·가이드·FAQ 문서 작성',
        isLead: false,
        instructions: [
          '- 분석 결과를 목적에 맞는 문서 형식(보고서, 가이드, 회의록 등)으로 깔끔하게 편집합니다.',
          '- 불필요한 수식어를 빼고 두괄식으로 명확히 서술합니다.'
        ],
        quickPrompts: [
          '분석 내용을 바탕으로 최종 보고서 문서를 작성해줘',
          '비전문가도 이해하기 쉽게 용어와 흐름을 다듬어줘',
          '핵심 요약본(1페이지 분량)을 따로 뽑아줘'
        ]
      }
    ]
  }
];

/**
 * 사용 가능한 범용 팀 프리셋 목록 반환 (깊은 복사)
 * @author Jangsung
 * @return {Array<Object>}
 */
function listTeamPresets() {
  return TEAM_PRESETS.map(p => ({
    id: p.id,
    title: p.title,
    description: p.description,
    agents: p.agents.map(a => ({
      ...a,
      instructions: Array.isArray(a.instructions) ? [...a.instructions] : [],
      quickPrompts: Array.isArray(a.quickPrompts) ? [...a.quickPrompts] : []
    }))
  }));
}

/**
 * ID로 팀 프리셋 조회
 * @author Jangsung
 * @param {String} presetId
 * @return {Object|null}
 */
function getTeamPresetById(presetId) {
  if (typeof presetId !== 'string') return null;
  const found = TEAM_PRESETS.find(p => p.id === presetId.trim());
  if (!found) return null;
  return {
    id: found.id,
    title: found.title,
    description: found.description,
    agents: found.agents.map(a => ({
      ...a,
      instructions: Array.isArray(a.instructions) ? [...a.instructions] : [],
      quickPrompts: Array.isArray(a.quickPrompts) ? [...a.quickPrompts] : []
    }))
  };
}

module.exports = {
  TEAM_PRESETS,
  listTeamPresets,
  getTeamPresetById
};
