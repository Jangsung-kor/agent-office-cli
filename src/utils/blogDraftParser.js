/**
 * <naver-experience-blog> 스킬 출력(### 제목 / ### 가이드 체크 / ### 본문)을
 * 미리보기 카드 및 네이버 블로그 임시저장용 구조화 데이터로 파싱
 */

const PHOTO_MARKER_RE = /^\[사진(?:\s*\d+)?\s*:\s*([^\]]+)\]$/;

function extractSection(text, headingAliases) {
  const lines = String(text || '').split(/\r?\n/);
  const aliases = (Array.isArray(headingAliases) ? headingAliases : [headingAliases])
    .map(h => String(h || '').trim());
  const collected = [];
  let inSection = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const mdMatch = trimmed.match(/^#{2,3}\s+(.+?)\s*$/);
    const boldMatch = !mdMatch ? trimmed.match(/^\*\*(.+?)\*\*$/) : null;
    const rawHeading = mdMatch ? mdMatch[1] : (boldMatch ? boldMatch[1] : '');
    if (rawHeading) {
      const cleanHeading = rawHeading.replace(/\s*\([^)]*\)\s*$/, '').trim();
      const isKnownSection = ['제목', '가이드 체크', '가이드라인 검증 결과', '본문', '네이버 블로그 초안'].includes(cleanHeading);
      if (inSection && (mdMatch || isKnownSection)) {
        break;
      }
      if (aliases.includes(cleanHeading)) {
        inSection = true;
        continue;
      }
      if (inSection) {
        collected.push(lines[i]);
      }
      continue;
    }
    if (inSection) {
      collected.push(lines[i]);
    }
  }
  return collected.join('\n').replace(/^\s*---\s*$/gm, '').trim();
}

function findMatchingAttachment(fileName, attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  if (!fileName || list.length === 0) return null;
  const target = String(fileName).trim().toLowerCase();
  const exact = list.find(item => item && String(item.name || '').trim().toLowerCase() === target);
  if (exact) return exact;
  return list.find(item => {
    const name = String((item && item.name) || '').trim().toLowerCase();
    return name && (name.includes(target) || target.includes(name));
  }) || null;
}

/**
 * 어시스턴트 응답 텍스트에서 체험단 블로그 초안 구조 추출
 * @param {string} markdownText
 * @param {Array} attachments
 * @returns {Object|null}
 */
export function parseBlogDraft(markdownText, attachments = []) {
  const raw = String(markdownText || '').trim();
  if (!raw) return null;

  const titleSection = extractSection(raw, ['제목']);
  const checkSection = extractSection(raw, ['가이드 체크', '가이드라인 검증 결과']);
  const bodySection = extractSection(raw, ['본문']);

  if (!bodySection && !titleSection) return null;

  const titles = titleSection
    .split(/\r?\n/)
    .map(line => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean);

  const checks = checkSection
    .split(/\r?\n/)
    .map(line => line.replace(/^[-*•\s]+/, '').trim())
    .filter(Boolean);

  const blocks = [];
  let textBuffer = [];
  const flushText = () => {
    const joined = textBuffer.join('\n').trim();
    if (joined) {
      blocks.push({ type: 'text', content: joined });
    }
    textBuffer = [];
  };

  const bodyLines = bodySection.split(/\r?\n/);
  for (let i = 0; i < bodyLines.length; i++) {
    const trimmed = bodyLines[i].trim();
    const photoMatch = trimmed.match(PHOTO_MARKER_RE);
    if (photoMatch) {
      flushText();
      const rawMarker = photoMatch[1].trim();
      const mdLinkMatch = rawMarker.match(/^\[([^\]]+)\]\([^)]+\)$/);
      const fileName = (mdLinkMatch ? mdLinkMatch[1] : rawMarker).trim();
      const matched = findMatchingAttachment(fileName, attachments);
      blocks.push({
        type: 'photo',
        fileName,
        path: (matched && matched.path) || '',
        isImage: Boolean(matched && matched.isImage)
      });
    } else {
      textBuffer.push(bodyLines[i]);
    }
  }
  flushText();

  const photoCount = blocks.filter(b => b.type === 'photo').length;
  const plainText = blocks
    .filter(b => b.type === 'text')
    .map(b => b.content)
    .join('\n\n');

  return {
    titles,
    checks,
    blocks,
    photoCount,
    charCountNoSpaces: plainText.replace(/\s+/g, '').length,
    plainText
  };
}

/**
 * 한 줄 수정 요청 프롬프트 생성
 * @param {string} feedback
 * @returns {string}
 */
export function buildBlogRevisionPrompt(feedback) {
  const clean = String(feedback || '').trim();
  if (!clean) return '';
  return [
    '<naver-experience-blog> 직전에 작성한 체험단 블로그 초안을 아래 수정 요청에 맞춰 다시 작성해줘.',
    '확인 질문이나 계획 단계 없이, 기존 출력 형식(### 제목 / ### 가이드 체크 / ### 본문 / [사진: 파일명]) 그대로 수정된 초안 전문만 바로 출력해줘.',
    '',
    `[수정 요청] ${clean}`
  ].join('\n');
}
