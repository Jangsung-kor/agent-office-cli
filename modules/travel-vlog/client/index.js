import PhotoToolbar from './PhotoToolbar.vue';
import PreviewCard from './PreviewCard.vue';
import { parseTravelStoryboard } from './parser';

const TRAVEL_TONE_OPTIONS = [
  { id: 'emotional', label: '감성 기록체', desc: '차분하고 여운 있는 여행 에세이 톤' },
  { id: 'clean', label: '담백한 다큐체', desc: '과장 없이 장소·시간 흐름 중심의 간결한 기록' },
  { id: 'casual', label: '경쾌한 브이로그체', desc: '자연스러운 구어체와 리듬감 있는 짧은 자막' }
];

const template = {
  id: 'travel-vlog-storyboard',
  label: '여행 브이로그 기획 (사진)',
  maxPhotos: 30,
  tones: TRAVEL_TONE_OPTIONS,
  guidelineLabel: '여행 테마 · 동선 메모',
  guidelinePlaceholder: '예: 경주 1박 2일 커플 여행 (황리단길, 대릉원, 동궁과 월지, 불국사). 3분 내외 유튜브 브이로그 구성.',
  photosLabel: '여행 사진 (시간순)',
  memoLabel: '강조 포인트 (선택)',
  memoPlaceholder: '꼭 넣고 싶은 추억, 인트로로 쓰고 싶은 장면, 원하는 BGM 분위기'
};

function buildPrompt({ guideline = '', tone = 'emotional', memo = '', attachments = [] } = {}) {
  const cleanGuideline = String(guideline || '').trim();
  const cleanMemo = String(memo || '').trim();
  const toneMeta = TRAVEL_TONE_OPTIONS.find(t => t.id === tone) || TRAVEL_TONE_OPTIONS[0];
  const list = Array.isArray(attachments) ? attachments.slice(0, 30) : [];

  const lines = [
    '<travel-vlog-storyboard> 아래 여행 사진 타임라인을 바탕으로 유튜브 브이로그 컷별 스토리보드 초안을 작성해줘.',
    '별도의 계획 보고나 승인 질문 없이, 지금 바로 아래 4개 고정 섹션 형식으로 초안 전문을 출력해줘.',
    '과장이나 이모지는 배제하고, 각 컷의 자막은 영상 화면 하단에 들어가기 좋게 28자 이내로 간결하게 작성해줘.',
    '',
    '[고정 출력 형식]',
    '### 영상 제목 후보',
    '- (제목 1안)',
    '- (제목 2안)',
    '',
    '### 전체 구성 요약',
    '- 예상 러닝타임: 약 N분 N초',
    '- 추천 BGM 분위기: (분위기 설명)',
    '- 일차별 흐름: (요약)',
    '',
    '### 컷별 스토리보드',
    '- [컷 1 | 3초 | 원본파일명.jpg] 화면 자막 문구 | 연출 메모',
    '- [컷 2 | 4초 | 원본파일명2.jpg] 화면 자막 문구 | 연출 메모',
    '',
    '### 유튜브 설명 및 태그',
    '(2~3문장 요약 설명)',
    '',
    '#태그1 #태그2 #태그3',
    '',
    `[말투] ${toneMeta.label} (${toneMeta.desc})`
  ];

  if (cleanGuideline) {
    lines.push('', '[여행 테마 및 동선]', cleanGuideline);
  }
  if (cleanMemo) {
    lines.push('', '[강조 포인트]', cleanMemo);
  }
  if (list.length > 0) {
    lines.push('', `[여행 사진 타임라인 — 총 ${list.length}장]`);
    list.forEach((f, idx) => {
      const dayPart = f.dayIndex ? `Day ${f.dayIndex}` : '';
      const timePart = f.timeLabel ? ` ${f.timeLabel}` : '';
      const slotPart = f.timeSlot ? `(${f.timeSlot})` : '';
      const metaLabel = (dayPart || timePart) ? `[${dayPart}${timePart}${slotPart}] ` : '';
      lines.push(`${idx + 1}. ${metaLabel}${f.name} — ${f.path}`);
    });
  }

  return lines.join('\n');
}

export default {
  id: 'travel-vlog',
  template,
  buildPrompt,
  parseDraft: parseTravelStoryboard,
  PhotoToolbar,
  PreviewCard
};
