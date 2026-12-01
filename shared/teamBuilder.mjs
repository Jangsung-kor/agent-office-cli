/**
 * 팀 이름 기반 자동 팀원 구성 및 역할 요약 기반 지침/예시 작업 생성 유틸리티
 * 프론트엔드(TeamRosterModal)와 검증 테스트(tests/verify.js)가 동일 ESM 모듈을 공유합니다.
 * @author Jangsung
 */

const ROLE_SLOTS = [
  {
    id: 'apply-mgr',
    name: '신청·당첨 담당',
    pattern: /체험단|신청|당첨|모집|선정|응모|공고|섭외/i,
    role: '모집·신청 내역 정리 및 선정(당첨) 현황 관리'
  },
  {
    id: 'scheduler',
    name: '일정·마감 담당',
    pattern: /일정|마감|스케줄|캘린더|예약|방문|체험단|블로그|유튜브|운영|행사|여행|모임/i,
    role: '예약, 진행 기한 및 마감 캘린더 관리'
  },
  {
    id: 'writer',
    name: '초안·작성 담당',
    pattern: /블로그|리뷰|포스팅|원고|초안|작성|글|뉴스레터|콘텐츠|유튜브|대본|쇼츠|sns|인스타/i,
    role: '가이드라인 기반 본문·초안 작성 및 구성'
  },
  {
    id: 'publisher',
    name: '검수·발행 담당',
    pattern: /업로드|발행|게시|검수|블로그|리뷰|포스팅|유튜브|쇼츠|sns|인스타|뉴스레터|체험단/i,
    role: '발행 전 체크리스트 점검, 태그·링크 확인 및 업로드'
  },
  {
    id: 'order-mgr',
    name: '주문·상품 담당',
    pattern: /쇼핑몰|스토어|주문|배송|상품|재고|판매|마켓|매장/i,
    role: '상품 등록, 주문·배송 및 재고 현황 관리'
  },
  {
    id: 'cs-mgr',
    name: '고객 응대 담당',
    pattern: /고객|cs|문의|응대|클레임|상담|반품|교환|쇼핑몰|스토어/i,
    role: '고객 문의·클레임 응답 초안 및 사후 처리 정리'
  },
  {
    id: 'architect',
    name: '설계·기획 담당',
    pattern: /개발|웹|앱|코딩|서버|프론트|백엔드|api|시스템|소프트웨어|프로그램/i,
    role: '구조 설계, 요구사항 정리 및 명세 작성'
  },
  {
    id: 'frontend',
    name: '화면 구현 담당',
    pattern: /개발|웹|앱|프론트|ui|화면|디자인|사이트/i,
    role: '화면 UI 컴포넌트 및 사용자 인터랙션 구현'
  },
  {
    id: 'backend',
    name: '서버·데이터 담당',
    pattern: /개발|웹|앱|백엔드|서버|api|db|데이터베이스|크롤링|자동화/i,
    role: '서버 로직, API 및 데이터 저장·처리 구현'
  },
  {
    id: 'qa',
    name: '검증·QA 담당',
    pattern: /개발|웹|앱|테스트|qa|검증|배포/i,
    role: '테스트 케이스 작성, 빌드 확인 및 회귀 검증'
  },
  {
    id: 'collector',
    name: '자료 수집 담당',
    pattern: /리서치|조사|자료|수집|논문|공부|학습|스터디|시험|부동산|매물/i,
    role: '핵심 자료 탐색, 출처 수집 및 요약 정리'
  },
  {
    id: 'analyst',
    name: '비교·분석 담당',
    pattern: /분석|비교|리서치|조사|가계부|재무|예산|지출|매출|정산|투자|매물/i,
    role: '기준별 비교표 작성 및 장단점·패턴 분석'
  },
  {
    id: 'editor',
    name: '문서·정리 담당',
    pattern: /문서|보고서|매뉴얼|정리|요약|가이드|스터디|학습|공부|회의록/i,
    role: '최종 요약 보고서 및 가이드 문서 정리'
  },
  {
    id: 'budget-mgr',
    name: '예산·정산 담당',
    pattern: /가계부|재무|예산|지출|수입|정산|회계|세금|매출|여행|행사|결혼|웨딩/i,
    role: '수입·지출 내역 분류 및 예산·정산표 관리'
  },
  {
    id: 'booking-mgr',
    name: '예약·준비 담당',
    pattern: /여행|행사|결혼|웨딩|파티|캠핑|숙소|항공|동선/i,
    role: '장소·교통·준비물 예약 현황 및 체크리스트 관리'
  }
];

const DETAIL_RULES = [
  {
    pattern: /조율|총괄|분배|매니저|pm|리드/i,
    instructions: [
      '- 전체 진행 현황과 우선순위를 파악해 각 담당자 업무를 조율합니다.',
      '- 요청이 모호하면 어떤 담당자에게 어떤 순서로 맡길지 먼저 정리해 안내합니다.'
    ],
    quickPrompts: [
      '이번 주 전체 진행 현황과 우선순위를 정리해줘',
      '지금 해야 할 일을 담당자별로 나눠서 정리해줘',
      '오늘 처리해야 할 긴급 업무가 있는지 확인해줘'
    ]
  },
  {
    pattern: /당첨|선정|신청|모집|섭외|응모|공고/i,
    instructions: [
      '- 모집 공고·신청 내역·발표일과 선정(당첨) 결과를 표 형식으로 정리합니다.',
      '- 선정된 건은 후속 일정 담당자가 이어받을 수 있도록 조건과 기한을 함께 기록합니다.'
    ],
    quickPrompts: [
      '현재 신청 중인 항목과 결과 발표 일정을 정리해줘',
      '최근 선정(당첨)된 건의 필수 조건과 제공 내역을 요약해줘',
      '이번 주에 신청하거나 섭외할 후보 리스트를 정리해줘'
    ]
  },
  {
    pattern: /일정|마감|캘린더|예약|스케줄|방문|동선/i,
    instructions: [
      '- 예약일, 진행 기한, 최종 마감일을 날짜순으로 관리합니다.',
      '- 마감이 3일 이내로 임박한 항목을 우선 강조해 누락을 방지합니다.'
    ],
    quickPrompts: [
      '오늘과 이번 주 안에 마감되는 일정을 날짜순으로 보여줘',
      '마감이 3일 이내로 임박한 항목만 추려줘',
      '다음 주 예정된 예약·작업 일정을 캘린더 형식으로 정리해줘'
    ]
  },
  {
    pattern: /초안|작성|원고|대본|리뷰|포스팅|글|문서|보고서/i,
    instructions: [
      '- 전달받은 자료와 가이드라인을 반영해 읽기 쉬운 구조의 초안을 작성합니다.',
      '- 과장 표현을 줄이고 핵심 정보와 사실 중심으로 문맥을 다듬습니다.'
    ],
    quickPrompts: [
      '전달한 자료와 조건을 기준으로 초안을 작성해줘',
      '작성한 내용의 문맥과 가독성을 다듬어줘',
      '핵심 내용이 잘 드러나도록 소제목과 구성을 짜줘'
    ]
  },
  {
    pattern: /검수|발행|업로드|게시|체크|점검|qa|테스트|검증/i,
    instructions: [
      '- 발행·완료 전 필수 조건, 링크, 태그, 오탈자 및 예외 사항을 체크리스트로 점검합니다.',
      '- 누락되거나 수정이 필요한 항목이 있으면 구체적으로 짚어줍니다.'
    ],
    quickPrompts: [
      '작성된 결과를 기준 조건과 대조해 최종 검수해줘',
      '완료·발행 전 확인해야 할 체크리스트를 점검해줘',
      '제목·태그·최종 확인 사항을 정리해줘'
    ]
  },
  {
    pattern: /고객|문의|응대|상담|cs|클레임|반품|교환/i,
    instructions: [
      '- 고객 문의 유형과 상황별로 정중하고 명확한 답변 초안을 작성합니다.',
      '- 교환·반품·보상 등 추가 확인이 필요한 건은 처리 기준과 함께 정리합니다.'
    ],
    quickPrompts: [
      '전달한 고객 문의 내용에 맞는 정중한 답변 초안을 작성해줘',
      '긴급 처리나 확인이 필요한 문의 건을 우선순위로 정리해줘',
      '자주 묻는 질문과 표준 응대 문구를 정리해줘'
    ]
  },
  {
    pattern: /주문|배송|상품|재고|판매/i,
    instructions: [
      '- 상품 목록, 주문·배송 상태 및 재고 변동 내역을 일목요연하게 정리합니다.',
      '- 지연이나 품절 위험이 있는 항목을 조기에 표시합니다.'
    ],
    quickPrompts: [
      '오늘 처리해야 할 주문·배송 현황을 정리해줘',
      '재고가 부족하거나 확인이 필요한 상품 목록을 뽑아줘',
      '최근 판매 및 주문 처리 결과를 요약해줘'
    ]
  },
  {
    pattern: /예산|정산|가계부|지출|수입|재무|매출|회계|세금/i,
    instructions: [
      '- 수입·지출·정산 내역을 항목별로 분류하고 합계를 명확히 검증합니다.',
      '- 예산 초과 항목이나 절감 가능한 지출 패턴을 함께 짚어줍니다.'
    ],
    quickPrompts: [
      '전달한 내역을 항목별로 분류해 수입·지출 정산표를 만들어줘',
      '예산 대비 초과 지출이 발생한 항목을 분석해줘',
      '이번 기간 요약 리포트와 절감 포인트를 정리해줘'
    ]
  },
  {
    pattern: /수집|조사|탐색|자료|리서치/i,
    instructions: [
      '- 관련 파일과 참고 자료에서 핵심 사실, 수치, 출처를 빠짐없이 수집합니다.',
      '- 확인된 사실과 추정을 구분해 정리합니다.'
    ],
    quickPrompts: [
      '관련 자료에서 핵심 사실과 출처를 모아 정리해줘',
      '서로 중복되거나 충돌하는 내용이 있는지 찾아줘',
      '참고 자료 목록과 핵심 요약 표를 만들어줘'
    ]
  },
  {
    pattern: /분석|비교|평가|패턴/i,
    instructions: [
      '- 수집된 데이터를 기준별 비교표로 정리하고 장단점과 리스크를 도출합니다.',
      '- 바로 의사결정할 수 있는 추천안과 근거를 제시합니다.'
    ],
    quickPrompts: [
      '후보 항목들을 기준별 비교표로 정리해줘',
      '각 선택지의 장단점과 주의할 점을 분석해줘',
      '가장 현실적인 추천안과 그 근거를 요약해줘'
    ]
  },
  {
    pattern: /설계|기획|구조|아키텍처|구현|개발|서버|화면|api/i,
    instructions: [
      '- 담당 범위의 구조와 예외 케이스를 먼저 정리한 뒤 변경 사항을 구현합니다.',
      '- 기존 코드 스타일과 호환성을 유지하고 검증 결과를 함께 보고합니다.'
    ],
    quickPrompts: [
      '요구사항에 맞는 구현 구조와 변경 범위를 설계해줘',
      '요청한 기능을 구현하고 예외 케이스를 점검해줘',
      '현재 코드에서 개선할 부분과 리스크를 정리해줘'
    ]
  }
];

/**
 * 역할 요약 문자열을 자연스러운 문구로 다듬어 반환
 * @author Jangsung
 * @param {String} roleText
 * @return {String}
 */
function cleanRoleTopic(roleText) {
  const clean = String(roleText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '담당 업무';
  return clean.replace(/(?:을|를|의)?\s*(?:담당함?|수행함?|관리함?|처리함?)\.?$/, '').trim() || clean;
}

/**
 * 역할 요약 텍스트를 분석해 핵심 업무 지침과 자주 쓰는 작업 예시를 자동 생성
 * @author Jangsung
 * @param {String} roleText
 * @param {String} agentName
 * @return {{ instructions: Array<String>, quickPrompts: Array<String> }}
 */
export function buildDetailsFromRole(roleText, agentName = '') {
  const cleanRole = String(roleText || '').replace(/\s+/g, ' ').trim();
  const display = String(agentName || '').trim();

  if (!cleanRole) {
    return {
      instructions: [
        `- ${display || '담당자'} 역할 범위의 요청을 정리하고 실행 결과를 보고합니다.`,
        '- 확인되지 않은 사실이나 파일 내용은 추측하지 않습니다.'
      ],
      quickPrompts: [
        '현재 담당 범위에서 바로 처리할 작업을 정리해줘',
        '전달한 내용을 바탕으로 초안과 체크리스트를 작성해줘'
      ]
    };
  }

  for (let i = 0; i < DETAIL_RULES.length; i++) {
    const rule = DETAIL_RULES[i];
    if (rule.pattern.test(cleanRole)) {
      return {
        instructions: [
          `- ${cleanRole} 업무를 전담합니다.`,
          ...rule.instructions
        ],
        quickPrompts: [...rule.quickPrompts]
      };
    }
  }

  const topic = cleanRoleTopic(cleanRole);
  return {
    instructions: [
      `- ${cleanRole} 업무를 전담해 요청된 자료를 구조화하고 실행 결과를 정리합니다.`,
      '- 누락된 조건이나 추가 확인이 필요한 항목이 있으면 결과와 함께 명확히 안내합니다.'
    ],
    quickPrompts: [
      `${topic} 기준에 맞춰 오늘 처리할 내용을 정리해줘`,
      `전달한 자료를 바탕으로 ${topic} 작업을 진행해줘`,
      `${topic} 결과에서 빠진 항목이나 보완할 점을 점검해줘`
    ]
  };
}

/**
 * 사용자가 입력한 팀 이름(목적)에 맞춰 필요한 담당자와 초기 설명을 자동 구성
 * @author Jangsung
 * @param {String} rawTitle
 * @return {Array<Object>}
 */
export function buildTeamFromTitle(rawTitle) {
  const teamTitle = String(rawTitle || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!teamTitle) return [];

  const masterRole = `${teamTitle} 전체 일정·업무 조율 및 분배`;
  const masterDetails = buildDetailsFromRole(masterRole, '총괄 매니저');
  const members = [
    {
      id: 'Master',
      name: '총괄 매니저',
      role: masterRole,
      instructions: masterDetails.instructions,
      quickPrompts: masterDetails.quickPrompts
    }
  ];

  const matched = [];
  const usedIds = new Set(['Master']);
  for (let i = 0; i < ROLE_SLOTS.length; i++) {
    const slot = ROLE_SLOTS[i];
    if (slot.pattern.test(teamTitle) && !usedIds.has(slot.id)) {
      usedIds.add(slot.id);
      const details = buildDetailsFromRole(slot.role, slot.name);
      matched.push({
        id: slot.id,
        name: slot.name,
        role: slot.role,
        instructions: details.instructions,
        quickPrompts: details.quickPrompts
      });
      if (matched.length >= 4) break;
    }
  }

  // 키워드 매칭 결과가 적을 때는 입력한 팀 이름을 반영한 범용 실무 슬롯을 보충해 항상 완결된 팀 구성
  if (matched.length < 3) {
    const shortTeam = teamTitle.replace(/(?:운영팀|관리팀|제작팀|팀)$/, '').trim() || teamTitle;
    const fallbacks = [
      {
        id: 'planner',
        name: '기획·준비 담당',
        role: `${shortTeam} 계획 수립 및 준비 사항 관리`
      },
      {
        id: 'operator',
        name: '진행·일정 담당',
        role: `${shortTeam} 진행 일정 및 일상 업무 정리`
      },
      {
        id: 'reviewer',
        name: '점검·정리 담당',
        role: `${shortTeam} 결과 검수 및 최종 요약 정리`
      }
    ];
    for (let i = 0; i < fallbacks.length && matched.length < 3; i++) {
      const fb = fallbacks[i];
      if (usedIds.has(fb.id)) continue;
      usedIds.add(fb.id);
      const details = buildDetailsFromRole(fb.role, fb.name);
      matched.push({
        id: fb.id,
        name: fb.name,
        role: fb.role,
        instructions: details.instructions,
        quickPrompts: details.quickPrompts
      });
    }
  }

  return members.concat(matched);
}

const ROUTING_STOPWORDS = new Set([
  '작업', '업무', '내용', '자료', '정리', '확인', '요청', '진행', '결과', '전체',
  '오늘', '내일', '어제', '이번', '다음', '관련', '대한', '기준', '담당', '담당자',
  '해줘', '해주세요', '하세요', '하자', '부탁', '부탁해', '만들어줘', '알려줘'
]);

/**
 * 프롬프트 문자열에서 라우팅 비교용 키워드 토큰 추출 (한국어 조사 제거 포함)
 * @author Jangsung
 * @param {String} text
 * @return {Array<String>}
 */
function extractRoutingTokens(text) {
  const rawTokens = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s·_-]/gu, ' ')
    .split(/[\s·_-]+/)
    .filter(Boolean);

  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawTokens.length; i++) {
    const t = rawTokens[i];
    const stem = t.replace(/(?:은|는|이|가|을|를|에|에서|으로|로|와|과|의|도|만|까지|부터)$/, '');
    const candidates = stem && stem.length >= 2 && stem !== t ? [stem, t] : [t];
    for (const c of candidates) {
      if (c.length < 2 || ROUTING_STOPWORDS.has(c) || seen.has(c)) continue;
      seen.add(c);
      out.push(c);
    }
  }
  return out;
}

/**
 * 단일 에이전트의 이름·역할·예시 작업과 입력 토큰 간 적합도 점수 계산
 * @author Jangsung
 * @param {Array<String>} tokens
 * @param {Object} agent
 * @return {{ score: Number, matchedKeywords: Array<String> }}
 */
function scoreAgentMatch(tokens, agent) {
  if (!agent || !Array.isArray(tokens) || tokens.length === 0) {
    return { score: 0, matchedKeywords: [] };
  }
  const nameText = String(agent.name || agent.id || '').toLowerCase();
  const roleText = String(agent.role || '').toLowerCase();
  const quickText = Array.isArray(agent.quickPrompts)
    ? agent.quickPrompts.join(' ').toLowerCase()
    : '';

  let score = 0;
  const matchedKeywords = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    let hit = false;
    if (nameText.includes(tok)) {
      score += 4;
      hit = true;
    }
    if (roleText.includes(tok)) {
      score += 3;
      hit = true;
    }
    if (quickText.includes(tok)) {
      score += 2;
      hit = true;
    }
    if (hit && matchedKeywords.length < 3) {
      matchedKeywords.push(tok);
    }
  }
  return { score, matchedKeywords };
}

/**
 * 입력된 자연어 지시문과 가장 잘 맞는 담당 에이전트 추천
 * @author Jangsung
 * @param {String} promptText
 * @param {Array<Object>} agents
 * @param {String} currentAgentId
 * @return {{ agent: Object, score: Number, matchedKeywords: Array<String> }|null}
 */
export function recommendAgentForPrompt(promptText, agents, currentAgentId = '') {
  const clean = String(promptText || '').trim();
  if (clean.length < 3 || !Array.isArray(agents) || agents.length <= 1) return null;

  const tokens = extractRoutingTokens(clean);
  if (tokens.length === 0) return null;

  const currentAgent = agents.find(a => a && a.id === currentAgentId) || null;
  const currentScore = currentAgent && !currentAgent.isLead
    ? scoreAgentMatch(tokens, currentAgent).score
    : 0;

  let best = null;
  for (let i = 0; i < agents.length; i++) {
    const ag = agents[i];
    if (!ag || !ag.id || ag.id === currentAgentId || ag.isLead) continue;
    const { score, matchedKeywords } = scoreAgentMatch(tokens, ag);
    if (score < 4) continue;
    if (!best || score > best.score) {
      best = { agent: ag, score, matchedKeywords };
    }
  }

  if (!best) return null;
  if (best.score <= currentScore + 1) return null;
  return best;
}

/**
 * Master 응답 마크다운에서 [위임: <agentId|name> | <지시 내용>] 블록 추출
 * @author Jangsung
 * @param {String} markdownText
 * @param {Array<Object>} agents
 * @return {Array<Object>}
 */
export function parseDelegationBlocks(markdownText, agents) {
  if (typeof markdownText !== 'string' || !markdownText.includes('위임')) return [];
  const agentList = Array.isArray(agents) ? agents : [];
  if (agentList.length === 0) return [];

  const findTargetAgent = rawTarget => {
    const target = String(rawTarget || '').trim();
    if (!target) return null;
    const lower = target.toLowerCase();
    const compact = lower.replace(/[\s·_-]+/g, '');
    return agentList.find(a => a && a.id && a.id.toLowerCase() === lower)
      || agentList.find(a => a && a.name && a.name.toLowerCase() === lower)
      || agentList.find(a => a && a.name && a.name.toLowerCase().replace(/[\s·_-]+/g, '') === compact)
      || null;
  };

  const results = [];
  const seen = new Set();
  const regex = /\[위임\s*:\s*([^|\]]+?)\s*\|\s*([^\]]+?)\]/g;
  let match;
  while ((match = regex.exec(markdownText)) !== null) {
    const targetAgent = findTargetAgent(match[1]);
    const prompt = String(match[2] || '').trim();
    if (!targetAgent || !prompt) continue;
    const dedupeKey = `${targetAgent.id}::${prompt}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    results.push({
      key: `${targetAgent.id}-${results.length}`,
      agentId: targetAgent.id,
      agentName: targetAgent.name || targetAgent.id,
      agentRole: targetAgent.role || '',
      prompt
    });
    if (results.length >= 8) break;
  }
  return results;
}

/**
 * 제안된 에이전트 ID를 영문/숫자/_/- 2~40자 규격으로 안전하게 정규화
 * @author Jangsung
 * @param {String} rawId
 * @param {Number} fallbackIdx
 * @return {String}
 */
function sanitizeSuggestedAgentId(rawId, fallbackIdx = 1) {
  const cleaned = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (/^[a-z0-9_-]{2,40}$/.test(cleaned)) return cleaned;
  return `specialist-${fallbackIdx}`;
}

/**
 * Master 응답 마크다운에서 [에이전트 추가: <id> | <표시이름> | <역할요약> | <첫지시문(선택)>] 블록 추출
 * @author Jangsung
 * @param {String} markdownText
 * @param {Array<Object>} existingAgents
 * @return {Array<Object>}
 */
export function parseAgentAdditionBlocks(markdownText, existingAgents = []) {
  if (typeof markdownText !== 'string' || !markdownText.includes('에이전트')) return [];
  const existingList = Array.isArray(existingAgents) ? existingAgents : [];
  const existingIdSet = new Set(
    existingList.filter(a => a && a.id).map(a => String(a.id).toLowerCase())
  );

  const results = [];
  const seen = new Set();
  const regex = /\[에이전트\s*추가\s*:\s*([^\]]+)\]/g;
  let match;
  while ((match = regex.exec(markdownText)) !== null) {
    const parts = String(match[1] || '').split('|').map(s => s.trim());
    if (parts.length < 2) continue;

    const id = sanitizeSuggestedAgentId(parts[0], results.length + 1);
    const name = (parts[1] || id).slice(0, 40);
    const role = (parts[2] || `${name} 전담`).slice(0, 60);
    const prompt = (parts[3] || '').trim();
    if (!name || seen.has(id)) continue;
    seen.add(id);

    const details = buildDetailsFromRole(role, name);
    results.push({
      key: `hire-${id}-${results.length}`,
      id,
      name,
      role,
      prompt,
      instructions: details.instructions,
      quickPrompts: details.quickPrompts,
      alreadyExists: existingIdSet.has(id.toLowerCase())
    });
    if (results.length >= 6) break;
  }
  return results;
}
