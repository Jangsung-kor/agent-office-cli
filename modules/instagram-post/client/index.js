import PreviewCard from './PreviewCard.vue';
import { parseInstagramDraft } from './parser';

const INSTAGRAM_TONE_OPTIONS = [
  { id: 'casual', label: '친근한 일상체', desc: '자연스러운 구어체(~했어요/~추천해요) 중심' },
  { id: 'clean', label: '담백한 정보체', desc: '군더더기 없이 핵심 포인트와 정보 위주' },
  { id: 'minimal', label: '짧은 감성 컷', desc: '짧은 문장과 여백을 살린 차분한 톤' }
];

const template = {
  id: 'instagram-post',
  label: '인스타그램 게시글',
  maxPhotos: 10,
  tones: INSTAGRAM_TONE_OPTIONS,
  guidelineLabel: '주제 · 필수 조건',
  guidelinePlaceholder: '게시글 주제, 필수 해시태그, @계정 태그, 협찬/광고 조건 입력',
  photosLabel: '업로드 사진 (캐러셀)',
  memoLabel: '포인트 메모 (선택)',
  memoPlaceholder: '1번 커버로 쓸 사진, 강조할 분위기·메뉴·위치 메모'
};

function buildPrompt({ guideline = '', tone = 'casual', memo = '', attachments = [] } = {}) {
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

export default {
  id: 'instagram-post',
  template,
  buildPrompt,
  parseDraft: parseInstagramDraft,
  PreviewCard
};
