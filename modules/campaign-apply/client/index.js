import TopToolbar from './TopToolbar.vue';
import PreviewCard from './PreviewCard.vue';
import { parseCampaignPitchDraft } from './parser';

const CAMPAIGN_TONE_OPTIONS = [
  { id: 'balanced', label: '담백 + 어필 균형', desc: '과장 없이 신뢰감 있게 방문·리뷰 계획 전달' },
  { id: 'sincere', label: '차분한 진정성', desc: '솔직하고 성실한 블로거 느낌 강조' },
  { id: 'active', label: '적극 콘텐츠 기획', desc: '사진·클립·구성 기획안을 구체적으로 어필' }
];

const template = {
  id: 'campaign-apply-pitch',
  label: '체험단 신청 도우미 (네이버)',
  maxPhotos: 0,
  hidePhotos: true,
  tones: CAMPAIGN_TONE_OPTIONS,
  guidelineLabel: '공고 내용 · 조건 (URL 자동 추출 또는 직접 붙여넣기)',
  guidelinePlaceholder: '위에서 네이버 체험단 공고 URL을 불러오거나, 공고 본문(제공 내역·필수 조건·마감일)을 붙여넣으세요.',
  photosLabel: '첨부 없음',
  memoLabel: '추가 어필 메모 (선택)',
  memoPlaceholder: '예: 이번 주 토요일 점심 방문 가능, 미러리스 카메라로 메뉴 촬영 예정'
};

function buildPrompt({ guideline = '', tone = 'balanced', memo = '', formDraft = {} } = {}) {
  const cleanGuideline = String(guideline || '').trim();
  const cleanMemo = String(memo || '').trim();
  const toneMeta = CAMPAIGN_TONE_OPTIONS.find(t => t.id === tone) || CAMPAIGN_TONE_OPTIONS[0];
  const profile = (formDraft && formDraft.bloggerProfile) || {};
  const campaignTitle = String((formDraft && formDraft.campaignTitle) || '').trim();
  const campaignUrl = String((formDraft && formDraft.campaignUrl) || '').trim();

  const lines = [
    '<campaign-apply-pitch> 아래 체험단 공고 정보와 블로거 프로필을 바탕으로 공고별 맞춤 신청 멘트 2안을 작성해줘.',
    '별도 확인 질문이나 계획 단계 없이, 지금 바로 아래 3개 고정 섹션 형식으로 출력해줘.',
    '이모지와 과장된 표현은 배제하고, 각 멘트는 체험단 신청칸에 바로 붙여넣기 좋게 120~280자 내외로 작성해줘.',
    '',
    '[고정 출력 형식]',
    '### 공고 핵심 요약',
    '- 대상/제공 내역: ...',
    '- 필수 조건: ...',
    '- 마감/경쟁 포인트: ...',
    '',
    '### 맞춤 신청 멘트',
    '[1안: 담백형]',
    '(멘트 1안)',
    '',
    '[2안: 적극 어필형]',
    '(멘트 2안)',
    '',
    '### 당첨 시 체크포인트',
    '- ...',
    '',
    `[말투] ${toneMeta.label} (${toneMeta.desc})`
  ];

  const profileLines = [];
  if (profile.nickname) profileLines.push(`- 닉네임: ${profile.nickname}`);
  if (profile.blogUrl) profileLines.push(`- 블로그 URL: ${profile.blogUrl}`);
  if (profile.categories) profileLines.push(`- 주력 카테고리: ${profile.categories}`);
  if (profile.strengths) profileLines.push(`- 강점/촬영 스타일: ${profile.strengths}`);
  if (profile.visitTimes) profileLines.push(`- 선호 방문 시간: ${profile.visitTimes}`);
  if (profileLines.length > 0) {
    lines.push('', '[블로거 프로필]', ...profileLines);
  }

  if (campaignTitle || campaignUrl) {
    lines.push('', '[공고 메타]');
    if (campaignTitle) lines.push(`- 공고명: ${campaignTitle}`);
    if (campaignUrl) lines.push(`- URL: ${campaignUrl}`);
  }

  if (cleanGuideline) {
    lines.push('', '[공고 내용 및 조건]', cleanGuideline);
  }
  if (cleanMemo) {
    lines.push('', '[추가 어필 메모]', cleanMemo);
  }

  return lines.join('\n');
}

export default {
  id: 'campaign-apply',
  template,
  buildPrompt,
  parseDraft: parseCampaignPitchDraft,
  TopToolbar,
  PreviewCard
};
