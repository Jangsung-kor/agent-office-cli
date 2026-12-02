export const BLOG_TONE_OPTIONS = [
  { id: 'friendly', label: '친근한 후기체', desc: '부드러운 구어체(~했어요/~더라고요) 중심' },
  { id: 'clean', label: '담백한 정보체', desc: '과장 없이 핵심 정보와 장단점 위주' },
  { id: 'emotional', label: '감성 리뷰체', desc: '분위기·공간 묘사를 살린 차분한 톤' }
];

export const WORKFLOW_TEMPLATES = [
  { id: 'naver-experience-blog', label: '네이버 체험단 포스팅' }
];

/**
 * 체험단 작업 폼 입력값을 <naver-experience-blog> 스킬 호출 프롬프트로 조립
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
