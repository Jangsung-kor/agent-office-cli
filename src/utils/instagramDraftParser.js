/**
 * <instagram-post> 스킬 출력(### 사진 순서 / ### 체크리스트 / ### 캡션 / ### 해시태그)을
 * 인스타 피드 미리보기 카드 및 원클릭 복사용 구조화 데이터로 파싱
 * @author Jangsung
 */

const INSTAGRAM_CAPTION_LIMIT = 2200;

const KNOWN_IG_SECTIONS = [
  '사진 순서',
  '슬라이드 순서',
  '체크리스트',
  '가이드 체크',
  '캡션',
  '해시태그',
  '인스타그램 초안'
];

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
      const isKnownSection = KNOWN_IG_SECTIONS.includes(cleanHeading);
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

function parseSlideLine(rawLine, order, attachments) {
  const cleaned = String(rawLine || '').replace(/^[-*•\d.)\s]+/, '').trim();
  if (!cleaned) return null;

  // 예: "[사진: a.jpg] - 설명" 또는 "a.jpg - 설명" 또는 "`a.jpg`: 설명"
  const bracketMatch = cleaned.match(/^\[사진(?:\s*\d+)?\s*:\s*([^\]]+)\]\s*(?:[-–—:]\s*(.*))?$/);
  let fileName = '';
  let note = '';

  if (bracketMatch) {
    fileName = bracketMatch[1].trim();
    note = (bracketMatch[2] || '').trim();
  } else {
    const splitMatch = cleaned.match(/^`?([^`]+?\.(?:jpe?g|png|webp|gif|heic|bmp))`?\s*(?:[-–—:]\s*(.*))?$/i);
    if (splitMatch) {
      fileName = splitMatch[1].trim();
      note = (splitMatch[2] || '').trim();
    } else {
      const dashIdx = cleaned.search(/\s+[-–—:]\s+/);
      if (dashIdx > 0) {
        fileName = cleaned.slice(0, dashIdx).replace(/^`|`$/g, '').trim();
        note = cleaned.slice(dashIdx).replace(/^\s+[-–—:]\s+/, '').trim();
      } else {
        fileName = cleaned.replace(/^`|`$/g, '').trim();
      }
    }
  }

  const mdLinkMatch = fileName.match(/^\[([^\]]+)\]\([^)]+\)$/);
  if (mdLinkMatch) {
    fileName = mdLinkMatch[1].trim();
  }

  const matched = findMatchingAttachment(fileName, attachments);
  return {
    order,
    isCover: order === 1,
    fileName,
    note,
    path: (matched && matched.path) || '',
    isImage: Boolean(matched && matched.isImage)
  };
}

/**
 * 어시스턴트 응답 텍스트에서 인스타그램 피드 초안 구조 추출
 * @author Jangsung
 * @param {string} markdownText
 * @param {Array} attachments
 * @returns {Object|null}
 */
export function parseInstagramDraft(markdownText, attachments = []) {
  const raw = String(markdownText || '').trim();
  if (!raw) return null;

  const slidesSection = extractSection(raw, ['사진 순서', '슬라이드 순서']);
  const checkSection = extractSection(raw, ['체크리스트', '가이드 체크']);
  const captionSection = extractSection(raw, ['캡션']);
  const hashtagSection = extractSection(raw, ['해시태그']);

  // 네이버 블로그 초안(### 제목 / ### 본문)과 오탐되지 않도록 캡션 또는 사진 순서/해시태그 조합 필수
  if (!captionSection && !(slidesSection && hashtagSection)) return null;

  const slides = slidesSection
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map((line, idx) => parseSlideLine(line, idx + 1, attachments))
    .filter(Boolean)
    .slice(0, 10);

  const checks = checkSection
    .split(/\r?\n/)
    .map(line => line.replace(/^[-*•\s]+/, '').trim())
    .filter(Boolean);

  const rawHashtags = (hashtagSection.match(/#[^\s#]+/g) || [])
    .map(tag => tag.replace(/[.,;]+$/, ''))
    .filter(Boolean);
  const hashtags = Array.from(new Set(rawHashtags));
  const hashtagText = hashtags.join(' ');
  const captionText = captionSection.trim();
  const fullText = [captionText, hashtagText].filter(Boolean).join('\n\n');
  const captionCharCount = fullText.length;

  return {
    slides,
    checks,
    captionText,
    hashtags,
    hashtagText,
    fullText,
    slideCount: slides.length,
    hashtagCount: hashtags.length,
    captionCharCount,
    captionLimit: INSTAGRAM_CAPTION_LIMIT,
    isOverLimit: captionCharCount > INSTAGRAM_CAPTION_LIMIT
  };
}

/**
 * 인스타그램 초안 한 줄 수정 요청 프롬프트 생성
 * @author Jangsung
 * @param {string} feedback
 * @returns {string}
 */
export function buildInstagramRevisionPrompt(feedback) {
  const clean = String(feedback || '').trim();
  if (!clean) return '';
  return [
    '<instagram-post> 직전에 작성한 인스타그램 피드 초안을 아래 수정 요청에 맞춰 다시 작성해줘.',
    '이모지는 배제하고, 확인 질문이나 계획 단계 없이 기존 고정 출력 형식(### 사진 순서 / ### 체크리스트 / ### 캡션 / ### 해시태그) 그대로 수정된 초안 전문만 바로 출력해줘.',
    '',
    `[수정 요청] ${clean}`
  ].join('\n');
}
