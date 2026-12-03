export const BLOG_TONE_OPTIONS = [
  { id: 'friendly', label: '친근한 후기체', desc: '부드러운 구어체(~했어요/~더라고요) 중심' },
  { id: 'clean', label: '담백한 정보체', desc: '과장 없이 핵심 정보와 장단점 위주' },
  { id: 'emotional', label: '감성 리뷰체', desc: '분위기·공간 묘사를 살린 차분한 톤' }
];

export const INSTAGRAM_TONE_OPTIONS = [
  { id: 'casual', label: '친근한 일상체', desc: '자연스러운 구어체(~했어요/~추천해요) 중심' },
  { id: 'clean', label: '담백한 정보체', desc: '군더더기 없이 핵심 포인트와 정보 위주' },
  { id: 'minimal', label: '짧은 감성 컷', desc: '짧은 문장과 여백을 살린 차분한 톤' }
];

export const WORKFLOW_TEMPLATES = [
  {
    id: 'naver-experience-blog',
    label: '네이버 체험단 포스팅',
    maxPhotos: 30,
    tones: BLOG_TONE_OPTIONS,
    guidelineLabel: '가이드라인',
    guidelinePlaceholder: '업체 가이드라인(키워드·글자 수·필수 조건) 붙여넣기',
    photosLabel: '방문 사진',
    memoLabel: '한 줄 메모 (선택)',
    memoPlaceholder: '맛·분위기·주차 등 실제 체험 포인트'
  },
  {
    id: 'instagram-post',
    label: '인스타그램 게시글',
    maxPhotos: 10,
    tones: INSTAGRAM_TONE_OPTIONS,
    guidelineLabel: '주제 · 필수 조건',
    guidelinePlaceholder: '게시글 주제, 필수 해시태그, @계정 태그, 협찬/광고 조건 입력',
    photosLabel: '업로드 사진 (캐러셀)',
    memoLabel: '포인트 메모 (선택)',
    memoPlaceholder: '1번 커버로 쓸 사진, 강조할 분위기·메뉴·위치 메모'
  }
];

/**
 * 템플릿 ID로 메타데이터 조회 (미일치 시 첫 번째 템플릿 반환)
 * @author Jangsung
 * @param {string} templateId
 * @returns {Object}
 */
export function getWorkflowTemplateMeta(templateId) {
  return WORKFLOW_TEMPLATES.find(t => t.id === templateId) || WORKFLOW_TEMPLATES[0];
}

/**
 * 체험단 작업 폼 입력값을 <naver-experience-blog> 스킬 호출 프롬프트로 조립
 * @author Jangsung
 * @param {Object} params
 * @returns {string}
 */
export function buildExperienceBlogPrompt({ guideline = '', tone = 'friendly', memo = '', attachments = [] } = {}) {
  const cleanGuideline = String(guideline || '').trim();
  const cleanMemo = String(memo || '').trim();
  const toneMeta = BLOG_TONE_OPTIONS.find(t => t.id === tone) || BLOG_TONE_OPTIONS[0];
  const list = Array.isArray(attachments) ? attachments : [];

  const lines = [
    '<naver-experience-blog> 아래 입력 정보를 바탕으로 네이버 블로그 체험단 홍보글 초안을 작성해줘.',
    '별도의 계획 보고나 승인 질문 없이, 지금 바로 아래 고정 출력 형식 그대로 초안 전문을 응답으로 출력해줘.',
    '과장이나 이모지는 배제하고, 첨부된 사진 파일을 직접 확인한 뒤 아래 형식에 맞춰 작성해줘.',
    '',
    '[고정 출력 형식]',
    '### 제목',
    '- (필수 키워드를 포함한 제목 1안)',
    '- (대안 제목 2안)',
    '',
    '### 가이드 체크',
    '- 필수 키워드: (반영된 키워드 및 횟수)',
    '- 예상 글자 수: 약 N자 (공백 제외)',
    '- 배치 사진 수: N / 전체 M장',
    '',
    '### 본문',
    '(문단 내용)',
    '',
    '[사진: 원본파일명.jpg]',
    '',
    '(다음 문단 및 해시태그)',
    '',
    `[말투] ${toneMeta.label} (${toneMeta.desc})`
  ];

  if (cleanGuideline) {
    lines.push('', '[업체 가이드라인]', cleanGuideline);
  }

  if (cleanMemo) {
    lines.push('', '[방문 메모]', cleanMemo);
  }

  if (list.length > 0) {
    lines.push('', `[첨부 사진 목록 (${list.length}장)]`);
    list.forEach((item, idx) => {
      const name = (item && item.name) || `photo-${idx + 1}`;
      const rel = (item && (item.relPath || item.path)) || '';
      lines.push(`${idx + 1}. ${name}${rel ? ` (${rel})` : ''}`);
    });
  } else {
    lines.push('', '[첨부 사진 목록]', '첨부된 사진 없음 (사진 배치 위치만 제안)');
  }

  return lines.join('\n');
}

/**
 * 인스타그램 작업 폼 입력값을 <instagram-post> 스킬 호출 프롬프트로 조립
 * @author Jangsung
 * @param {Object} params
 * @returns {string}
 */
export function buildInstagramPostPrompt({ guideline = '', tone = 'casual', memo = '', attachments = [] } = {}) {
  const cleanGuideline = String(guideline || '').trim();
  const cleanMemo = String(memo || '').trim();
  const toneMeta = INSTAGRAM_TONE_OPTIONS.find(t => t.id === tone) || INSTAGRAM_TONE_OPTIONS[0];
  const list = Array.isArray(attachments) ? attachments.slice(0, 10) : [];

  const lines = [
    '<instagram-post> 아래 입력 정보를 바탕으로 인스타그램 피드(캐러셀) 게시글 초안을 작성해줘.',
    '별도의 계획 보고나 승인 질문 없이, 지금 바로 아래 고정 출력 형식 그대로 초안 전문을 응답으로 출력해줘.',
    '이모지와 과장은 전면 배제하고, 첨부된 사진 파일을 직접 확인한 뒤 최대 10장 순서와 캡션·해시태그를 아래 형식에 맞춰 작성해줘.',
    '',
    '[고정 출력 형식]',
    '### 사진 순서',
    '1. 원본파일명1.jpg - (대표 커버 선정 이유 / 1줄 설명)',
    '2. 원본파일명2.jpg - (1줄 설명)',
    '',
    '### 체크리스트',
    '- 예상 글자 수: 약 N자 (최대 2,200자 기준)',
    '- 해시태그 수: N개',
    '- 배치 사진 수: N / 전체 M장 (최대 10장)',
    '- 확인 필요 항목: (없으면 없음)',
    '',
    '### 캡션',
    '(더 보기 전 노출되는 첫 줄 훅)',
    '',
    '(본문 문단)',
    '',
    '### 해시태그',
    '#해시태그1 #해시태그2 #해시태그3',
    '',
    `[말투] ${toneMeta.label} (${toneMeta.desc})`
  ];

  if (cleanGuideline) {
    lines.push('', '[주제 및 필수 조건]', cleanGuideline);
  }

  if (cleanMemo) {
    lines.push('', '[포인트 메모]', cleanMemo);
  }

  if (list.length > 0) {
    lines.push('', `[첨부 사진 목록 (${list.length}장 / 최대 10장)]`);
    list.forEach((item, idx) => {
      const name = (item && item.name) || `photo-${idx + 1}`;
      const rel = (item && (item.relPath || item.path)) || '';
      lines.push(`${idx + 1}. ${name}${rel ? ` (${rel})` : ''}`);
    });
  } else {
    lines.push('', '[첨부 사진 목록]', '첨부된 사진 없음 (추천 사진 구성을 제안)');
  }

  return lines.join('\n');
}

/**
 * 선택된 템플릿 ID에 맞춰 작업 폼 프롬프트 조립
 * @author Jangsung
 * @param {string} templateId
 * @param {Object} params
 * @returns {string}
 */
export function buildWorkflowPrompt(templateId, params = {}) {
  if (templateId === 'instagram-post') {
    return buildInstagramPostPrompt(params);
  }
  return buildExperienceBlogPrompt(params);
}
