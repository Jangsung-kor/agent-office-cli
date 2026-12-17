import PreviewCard from './PreviewCard.vue';
import { parseBlogDraft } from './parser';

const BLOG_TONE_OPTIONS = [
  { id: 'friendly', label: '친근한 후기체', desc: '부드러운 구어체(~했어요/~더라고요) 중심' },
  { id: 'clean', label: '담백한 정보체', desc: '과장 없이 핵심 정보와 장단점 위주' },
  { id: 'emotional', label: '감성 리뷰체', desc: '분위기·공간 묘사를 살린 차분한 톤' }
];

const template = {
  id: 'naver-experience-blog',
  label: '네이버 체험단 포스팅',
  maxPhotos: 30,
  tones: BLOG_TONE_OPTIONS,
  guidelineLabel: '가이드라인',
  guidelinePlaceholder: '업체 가이드라인(키워드·글자 수·필수 조건) 붙여넣기',
  photosLabel: '방문 사진',
  memoLabel: '한 줄 메모 (선택)',
  memoPlaceholder: '맛·분위기·주차 등 실제 체험 포인트'
};

function buildPrompt({ guideline = '', tone = 'friendly', memo = '', attachments = [] } = {}) {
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

export default {
  id: 'naver-blog',
  template,
  buildPrompt,
  parseDraft: parseBlogDraft,
  PreviewCard
};
