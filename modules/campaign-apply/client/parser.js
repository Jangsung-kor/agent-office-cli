/**
 * <campaign-apply-pitch> 3개 고정 섹션 응답 파서 (SPEC-04, SPEC-05)
 * @author Jangsung
 */

/**
 * AI 응답 텍스트에서 공고 핵심 요약 · 맞춤 신청 멘트 2안 · 당첨 시 체크포인트 추출
 * @author Jangsung
 * @param {String} rawText
 * @return {Object|null}
 */
export function parseCampaignPitchDraft(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const sections = { summary: [], pitch: [], checkpoints: [] };
  let curKey = null;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const heading = trimmed.replace(/^#{1,4}\s*/, '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
    const isHeader = /^#{1,4}\s+/.test(trimmed) || /^\*\*[^*]+\*\*$/.test(trimmed);

    if (isHeader) {
      if (/공고\s*핵심\s*요약|핵심\s*요약/.test(heading)) {
        curKey = 'summary';
        continue;
      }
      if (/맞춤\s*신청\s*멘트|신청\s*멘트/.test(heading)) {
        curKey = 'pitch';
        continue;
      }
      if (/당첨\s*시\s*체크포인트|체크포인트/.test(heading)) {
        curKey = 'checkpoints';
        continue;
      }
    }

    if (curKey) {
      sections[curKey].push(lines[i]);
    }
  }

  if (sections.pitch.length === 0) return null;

  const pitches = [];
  let curPitch = null;
  for (let i = 0; i < sections.pitch.length; i++) {
    const line = sections.pitch[i];
    const trimmed = line.trim();
    const labelMatch = trimmed.match(/^(?:\[|\*\*|#{1,4}\s*)?(\d안[^\]\*\n]*?)(?:\]|\*\*)?[:：]?$/);
    if (labelMatch) {
      if (curPitch && curPitch.text.trim()) {
        pitches.push({ label: curPitch.label, text: curPitch.text.trim() });
      }
      curPitch = { label: labelMatch[1].trim(), text: '' };
      continue;
    }
    if (!curPitch && trimmed) {
      curPitch = { label: '1안', text: trimmed };
    } else if (curPitch) {
      curPitch.text += (curPitch.text ? '\n' : '') + line;
    }
  }
  if (curPitch && curPitch.text.trim()) {
    pitches.push({ label: curPitch.label, text: curPitch.text.trim() });
  }

  if (pitches.length === 0) return null;

  const summary = sections.summary
    .map(l => l.trim().replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);

  const checkpoints = sections.checkpoints
    .map(l => l.trim().replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);

  return {
    summary,
    pitches,
    checkpoints,
    rawText
  };
}

/**
 * 신청 멘트 한 줄 수정 요청 프롬프트 생성
 * @author Jangsung
 * @param {String} requestText
 * @return {String}
 */
export function buildCampaignRevisionPrompt(requestText) {
  const clean = String(requestText || '').trim();
  if (!clean) return '';
  return [
    '<campaign-apply-pitch> 방금 작성한 체험단 신청 멘트를 아래 수정 요청에 맞춰 다시 작성해줘.',
    '별도 질문 없이 기존 3개 고정 섹션(### 공고 핵심 요약 / ### 맞춤 신청 멘트 / ### 당첨 시 체크포인트) 형식으로 바로 출력해줘.',
    '',
    `[수정 요청] ${clean}`
  ].join('\n');
}
