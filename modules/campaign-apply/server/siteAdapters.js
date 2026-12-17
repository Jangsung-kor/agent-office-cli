/**
 * 네이버 체험단 우선 어댑터 + 일반 체험단 사이트 범용 휴리스틱 정의
 * @author Jangsung
 */

const COMMON_PITCH_HINTS = [
  '신청', '한마디', '지원', '동기', '사유', '어필', '각오', '포부',
  '댓글', '남겨', '메모', '내용', 'comment', 'memo', 'reason', 'message', 'apply'
];

const COMMON_BLOG_URL_HINTS = [
  '블로그', 'blog', 'url', '주소', 'sns', '링크', '홈페이지', '인스타'
];

const COMMON_NICKNAME_HINTS = [
  '닉네임', '필명', '이름', '성함', '작성자', 'nick', 'name'
];

const COMMON_VISIT_HINTS = [
  '방문', '희망', '요일', '시간', '일정', '날짜', 'visit', 'schedule'
];

const SITE_ADAPTERS = [
  {
    id: 'naver-shopping',
    siteName: '네이버 쇼핑·스토어 체험단',
    hostPatterns: ['smartstore.naver.com', 'brand.naver.com', 'shopping.naver.com', 'm.shopping.naver.com'],
    loginUrl: 'https://nid.naver.com/nidlogin.login',
    frameSelectors: [],
    pitchSelectors: [
      'textarea[placeholder*="신청"]',
      'textarea[placeholder*="내용"]',
      'textarea[placeholder*="댓글"]',
      'textarea'
    ]
  },
  {
    id: 'naver-cafe',
    siteName: '네이버 카페 체험단',
    hostPatterns: ['cafe.naver.com', 'm.cafe.naver.com'],
    loginUrl: 'https://nid.naver.com/nidlogin.login',
    frameSelectors: ['iframe[name="cafe_main"]', 'iframe#cafe_main'],
    pitchSelectors: [
      'textarea.comment_inbox_text',
      'textarea[placeholder*="댓글"]',
      'textarea'
    ]
  },
  {
    id: 'naver-blog',
    siteName: '네이버 블로그 체험단',
    hostPatterns: ['blog.naver.com', 'm.blog.naver.com'],
    loginUrl: 'https://nid.naver.com/nidlogin.login',
    frameSelectors: ['iframe#mainFrame', 'iframe[name="mainFrame"]'],
    pitchSelectors: [
      'textarea.u_cbox_text',
      'div.u_cbox_text[contenteditable="true"]',
      'textarea[placeholder*="댓글"]',
      'textarea'
    ]
  },
  {
    id: 'naver-form',
    siteName: '네이버 폼 체험단',
    hostPatterns: ['form.office.naver.com', 'naver.me'],
    loginUrl: 'https://nid.naver.com/nidlogin.login',
    frameSelectors: [],
    pitchSelectors: [
      'textarea',
      'input[type="text"]'
    ]
  }
];

/**
 * URL 호스트 기준으로 적합한 체험단 어댑터 반환
 * @author Jangsung
 * @param {String} rawUrl
 * @return {Object}
 */
function resolveSiteAdapter(rawUrl) {
  let host = '';
  try {
    const u = new URL(String(rawUrl || '').trim());
    host = (u.hostname || '').toLowerCase();
  } catch (_) {
    host = '';
  }

  for (let i = 0; i < SITE_ADAPTERS.length; i++) {
    const adapter = SITE_ADAPTERS[i];
    if (adapter.hostPatterns.some(p => host === p || host.endsWith('.' + p))) {
      return {
        ...adapter,
        pitchHints: COMMON_PITCH_HINTS,
        blogUrlHints: COMMON_BLOG_URL_HINTS,
        nicknameHints: COMMON_NICKNAME_HINTS,
        visitHints: COMMON_VISIT_HINTS
      };
    }
  }

  return {
    id: 'generic',
    siteName: host || '체험단 사이트',
    hostPatterns: [],
    loginUrl: 'https://nid.naver.com/nidlogin.login',
    frameSelectors: [],
    pitchSelectors: [
      'textarea[placeholder*="신청"]',
      'textarea[placeholder*="한마디"]',
      'textarea[placeholder*="지원"]',
      'textarea[placeholder*="댓글"]',
      'textarea'
    ],
    pitchHints: COMMON_PITCH_HINTS,
    blogUrlHints: COMMON_BLOG_URL_HINTS,
    nicknameHints: COMMON_NICKNAME_HINTS,
    visitHints: COMMON_VISIT_HINTS
  };
}

module.exports = {
  SITE_ADAPTERS,
  resolveSiteAdapter
};
