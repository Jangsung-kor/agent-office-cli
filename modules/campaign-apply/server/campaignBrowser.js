const fs = require('fs');
const { resolveSiteAdapter } = require('./siteAdapters');

let activeContext = null;

function resolveBrowserExecutable() {
  if (process.env.OFFICE_CHROME_PATH && fs.existsSync(process.env.OFFICE_CHROME_PATH)) {
    return process.env.OFFICE_CHROME_PATH;
  }
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    ]
    : process.platform === 'darwin'
      ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
      ]
      : [
        '/usr/bin/google-chrome',
        '/usr/bin/chromium-browser',
        '/usr/bin/chromium'
      ];

  return candidates.find(p => fs.existsSync(p)) || '';
}

function assertValidHttpUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(clean);
  } catch (_) {
    throw new Error('유효한 http/https 공고 URL을 입력해 주세요.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('http 또는 https URL만 지원합니다.');
  }
  return parsed.toString();
}

async function getOrLaunchCampaignContext(profileDir) {
  if (activeContext) {
    try {
      activeContext.pages();
      return activeContext;
    } catch (_) {
      activeContext = null;
    }
  }

  let chromium;
  try {
    ({ chromium } = require('playwright-core'));
  } catch (_) {
    throw new Error('playwright-core 패키지가 설치되어 있지 않습니다. yarn.cmd install을 실행해 주세요.');
  }

  const executablePath = resolveBrowserExecutable();
  if (!executablePath) {
    throw new Error('로컬 Chrome 또는 Edge 브라우저를 찾을 수 없습니다.');
  }

  fs.mkdirSync(profileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath,
    headless: false,
    viewport: null,
    args: ['--disable-blink-features=AutomationControlled']
  });

  context.on('close', () => {
    if (activeContext === context) {
      activeContext = null;
    }
  });

  activeContext = context;
  return context;
}

/**
 * 로그인 리다이렉트·보안문자(CAPTCHA)·본인인증 화면 감지 (우회 시도 금지, 즉시 사용자 안내)
 * @author Jangsung
 * @param {Object} page
 * @return {Promise<{ needsLogin: Boolean, hasChallenge: Boolean, reason: String }>}
 */
async function detectAuthOrChallenge(page) {
  const url = String(page.url() || '').toLowerCase();
  if (url.includes('nid.naver.com') || url.includes('/login')) {
    return {
      needsLogin: true,
      hasChallenge: false,
      reason: '로그인이 필요합니다. 열린 Chrome 창에서 직접 로그인한 뒤 다시 시도해 주세요.'
    };
  }

  try {
    const bodySnippet = await page.evaluate(() => {
      const txt = (document.body && document.body.innerText) || '';
      return txt.slice(0, 2000).toLowerCase();
    });
    if (
      bodySnippet.includes('자동입력 방지') ||
      bodySnippet.includes('보안문자') ||
      bodySnippet.includes('captcha') ||
      bodySnippet.includes('verify you are human') ||
      bodySnippet.includes('cloudflare')
    ) {
      return {
        needsLogin: false,
        hasChallenge: true,
        reason: '보안문자(CAPTCHA) 또는 봇 확인 화면이 감지되었습니다. Chrome 창에서 직접 통과한 뒤 다시 진행해 주세요.'
      };
    }
    if (bodySnippet.includes('2단계 인증') || bodySnippet.includes('본인인증이 필요')) {
      return {
        needsLogin: true,
        hasChallenge: true,
        reason: '본인인증 또는 2단계 인증이 필요합니다. Chrome 창에서 직접 완료해 주세요.'
      };
    }
  } catch (_) {}

  return { needsLogin: false, hasChallenge: false, reason: '' };
}

/**
 * 전용 Chrome 프로필로 체험단 로그인 창 열기 (SPEC-06)
 * @author Jangsung
 * @param {String} profileDir
 * @param {String} [loginUrl]
 * @return {Promise<Object>}
 */
async function openCampaignLoginWindow(profileDir, loginUrl = 'https://nid.naver.com/nidlogin.login') {
  const safeUrl = assertValidHttpUrl(loginUrl);
  const context = await getOrLaunchCampaignContext(profileDir);
  const page = context.pages()[0] || await context.newPage();
  await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.bringToFront();
  return {
    ok: true,
    message: 'Chrome 창에서 네이버(또는 체험단 사이트) 로그인을 완료한 뒤 창을 닫지 말고 진행해 주세요.'
  };
}

/**
 * 체험단 공고 URL에서 제목·제공 내역·마감일·본문 조건 추출 (SPEC-02)
 * @author Jangsung
 * @param {String} rawUrl
 * @param {String} profileDir
 * @return {Promise<Object>}
 */
async function extractCampaignFromUrl(rawUrl, profileDir) {
  const safeUrl = assertValidHttpUrl(rawUrl);
  const adapter = resolveSiteAdapter(safeUrl);
  const context = await getOrLaunchCampaignContext(profileDir);
  const page = await context.newPage();

  try {
    await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1200);

    const authCheck = await detectAuthOrChallenge(page);
    if (authCheck.needsLogin || authCheck.hasChallenge) {
      await page.bringToFront();
      return {
        ok: false,
        needsLogin: authCheck.needsLogin,
        hasChallenge: authCheck.hasChallenge,
        error: authCheck.reason
      };
    }

    // iframe 기반 네이버 카페/블로그는 내부 프레임 우선 추출
    let targetFrame = page.mainFrame();
    for (let i = 0; i < adapter.frameSelectors.length; i++) {
      const el = await page.$(adapter.frameSelectors[i]);
      if (el) {
        const fr = await el.contentFrame();
        if (fr) {
          targetFrame = fr;
          break;
        }
      }
    }

    const extracted = await targetFrame.evaluate(() => {
      const ogTitle = document.querySelector('meta[property="og:title"]');
      const h1 = document.querySelector('h1, h2, .title_text, .se-title-text, ._22kNQuEXmb');
      const title = (
        (ogTitle && ogTitle.getAttribute('content')) ||
        (h1 && h1.textContent) ||
        document.title ||
        ''
      ).replace(/\s+/g, ' ').trim();

      const rawText = ((document.body && document.body.innerText) || '')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      return {
        title: title.slice(0, 200),
        bodyText: rawText.slice(0, 2800)
      };
    });

    const dateMatch = extracted.bodyText.match(/(20\d{2})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
    const detectedDate = dateMatch
      ? `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, '0')}-${String(dateMatch[3]).padStart(2, '0')}`
      : '';

    const benefitLine = extracted.bodyText
      .split('\n')
      .map(l => l.trim())
      .find(l => /제공\s*내역|체험\s*상품|혜택|제공\s*혜택/.test(l)) || '';

    return {
      ok: true,
      campaign: {
        url: safeUrl,
        siteName: adapter.siteName,
        title: extracted.title || '공고 제목 미확인',
        benefit: benefitLine.slice(0, 240),
        detectedDate,
        guidelineText: extracted.bodyText
      }
    };
  } finally {
    try { await page.close(); } catch (_) {}
  }
}

/**
 * 로컬 Chrome에서 공고 URL을 열고 신청 폼 자동 채우기 (최종 신청 버튼 절대 클릭 금지, SPEC-07·08)
 * @author Jangsung
 * @param {Object} params
 * @return {Promise<Object>}
 */
async function fillCampaignFormInBrowser({ url, pitchText = '', profile = {}, profileDir }) {
  const safeUrl = assertValidHttpUrl(url);
  const cleanPitch = String(pitchText || '').trim();
  const adapter = resolveSiteAdapter(safeUrl);
  const context = await getOrLaunchCampaignContext(profileDir);
  const page = await context.newPage();

  await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.bringToFront();

  const authCheck = await detectAuthOrChallenge(page);
  if (authCheck.needsLogin || authCheck.hasChallenge) {
    return {
      ok: false,
      needsLogin: authCheck.needsLogin,
      hasChallenge: authCheck.hasChallenge,
      error: authCheck.reason
    };
  }

  // 대상 프레임 목록 (adapter iframe 우선 + mainFrame)
  const frames = [];
  for (let i = 0; i < adapter.frameSelectors.length; i++) {
    try {
      const el = await page.$(adapter.frameSelectors[i]);
      if (el) {
        const fr = await el.contentFrame();
        if (fr) frames.push(fr);
      }
    } catch (_) {}
  }
  frames.push(page.mainFrame());

  const filledFields = [];

  for (let fIdx = 0; fIdx < frames.length; fIdx++) {
    const frame = frames[fIdx];

    // 1. 신청 멘트 / 댓글 입력칸 탐색 및 채우기
    if (cleanPitch && !filledFields.includes('신청 멘트')) {
      for (let sIdx = 0; sIdx < adapter.pitchSelectors.length; sIdx++) {
        const sel = adapter.pitchSelectors[sIdx];
        try {
          const loc = frame.locator(sel).first();
          if (await loc.count() > 0 && await loc.isVisible()) {
            const isEditableDiv = sel.includes('contenteditable');
            await loc.scrollIntoViewIfNeeded();
            await loc.click();
            if (isEditableDiv) {
              await page.keyboard.insertText(cleanPitch);
            } else {
              await loc.fill(cleanPitch);
            }
            filledFields.push('신청 멘트');
            break;
          }
        } catch (_) {}
      }
    }

    // 2. 블로그 URL / 닉네임 / 방문 희망 시간 input 휴리스틱 매칭
    const fieldSpecs = [
      { label: '블로그 URL', value: String(profile.blogUrl || '').trim(), hints: adapter.blogUrlHints },
      { label: '닉네임', value: String(profile.nickname || '').trim(), hints: adapter.nicknameHints },
      { label: '선호 방문 시간', value: String(profile.visitTimes || '').trim(), hints: adapter.visitHints }
    ];

    for (let k = 0; k < fieldSpecs.length; k++) {
      const spec = fieldSpecs[k];
      if (!spec.value || filledFields.includes(spec.label)) continue;
      try {
        const matchedIndex = await frame.evaluate((hints) => {
          const inputs = Array.from(document.querySelectorAll('input[type="text"], input[type="url"], input:not([type])'));
          for (let i = 0; i < inputs.length; i++) {
            const inp = inputs[i];
            const rect = inp.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0 || inp.disabled || inp.readOnly) continue;
            const aria = (inp.getAttribute('aria-label') || '') + ' ' + (inp.placeholder || '') + ' ' + (inp.name || '') + ' ' + (inp.id || '');
            const labelEl = inp.id ? document.querySelector(`label[for="${CSS.escape(inp.id)}"]`) : inp.closest('label');
            const nearby = (labelEl && labelEl.textContent) || (inp.parentElement && inp.parentElement.innerText) || '';
            const combined = (aria + ' ' + nearby).toLowerCase();
            if (hints.some(h => combined.includes(h.toLowerCase()))) {
              return i;
            }
          }
          return -1;
        }, spec.hints);

        if (matchedIndex >= 0) {
          const inpLoc = frame.locator('input[type="text"], input[type="url"], input:not([type])').nth(matchedIndex);
          await inpLoc.scrollIntoViewIfNeeded();
          await inpLoc.fill(spec.value);
          filledFields.push(spec.label);
        }
      } catch (_) {}
    }

    if (filledFields.length > 0) break;
  }

  // 최종 제출 버튼은 절대 클릭하지 않고 브라우저 창 유지
  if (filledFields.length === 0) {
    return {
      ok: true,
      siteName: adapter.siteName,
      filledFields: [],
      fallbackClipboard: true,
      message: `${adapter.siteName} 페이지를 열었습니다. 자동 입력 가능한 신청칸을 찾지 못해 멘트를 클립보드에 복사했습니다. 신청 버튼을 눌러 입력칸에 붙여넣고 직접 제출해 주세요.`
    };
  }

  return {
    ok: true,
    siteName: adapter.siteName,
    filledFields,
    fallbackClipboard: false,
    message: `${adapter.siteName} 입력 완료 (${filledFields.join(', ')}). Chrome 창에서 내용을 확인한 뒤 최종 [신청/등록] 버튼을 직접 눌러주세요.`
  };
}

module.exports = {
  openCampaignLoginWindow,
  extractCampaignFromUrl,
  fillCampaignFormInBrowser
};
