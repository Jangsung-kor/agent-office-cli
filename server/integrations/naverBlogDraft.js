const fs = require('fs');
const path = require('path');

let activeContext = null;

function resolveBrowserExecutable() {
  if (process.env.OFFICE_CHROME_PATH && fs.existsSync(process.env.OFFICE_CHROME_PATH)) {
    return process.env.OFFICE_CHROME_PATH;
  }
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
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

function isUnderAllowedRoots(targetPath, allowedRoots) {
  if (!targetPath || !Array.isArray(allowedRoots) || allowedRoots.length === 0) return false;
  const resolved = path.resolve(targetPath);
  const cmpTarget = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  return allowedRoots.some(root => {
    const cmpRoot = process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root);
    return cmpTarget === cmpRoot || cmpTarget.startsWith(cmpRoot + path.sep);
  });
}

async function getOrLaunchPersistentContext(profileDir) {
  if (activeContext) {
    try {
      // 살아있는 컨텍스트인지 확인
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
 * 최초 1회 사용자 직접 로그인용 네이버 브라우저 창 열기
 */
async function openNaverLoginWindow(profileDir) {
  const context = await getOrLaunchPersistentContext(profileDir);
  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();
  await page.goto('https://nid.naver.com/nidlogin.login?url=https%3A%2F%2Fblog.naver.com', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  await page.bringToFront();
  return {
    ok: true,
    message: 'Chrome 창에서 네이버 로그인을 완료한 뒤 [네이버 임시저장]을 다시 눌러 주세요.'
  };
}

async function tryClickFirst(scope, selectors, timeout = 2500) {
  for (let i = 0; i < selectors.length; i++) {
    const loc = scope.locator(selectors[i]).first();
    try {
      if (await loc.isVisible({ timeout })) {
        await loc.click({ timeout });
        return true;
      }
    } catch (_) {}
  }
  return false;
}

async function getEditorFrame(page) {
  try {
    await page.waitForSelector('iframe#mainFrame', { timeout: 10000 });
    const frameHandle = await page.$('iframe#mainFrame');
    if (frameHandle) {
      const frame = await frameHandle.contentFrame();
      if (frame) return frame;
    }
  } catch (_) {}
  return page;
}

/**
 * 체험단 초안(제목 + 문단/사진 블록)을 네이버 블로그 스마트에디터에 입력하고 임시저장
 * 자동 발행은 수행하지 않으며, 사용자가 최종 확인 후 발행할 수 있도록 브라우저 창을 유지함
 */
async function saveNaverBlogDraft({ title = '', blocks = [], profileDir, allowedRoots = [] }) {
  const cleanTitle = String(title || '').trim();
  const list = Array.isArray(blocks) ? blocks : [];
  if (!cleanTitle && list.length === 0) {
    throw new Error('임시저장할 제목 또는 본문 내용이 비어 있습니다.');
  }

  const context = await getOrLaunchPersistentContext(profileDir);
  const page = await context.newPage();
  await page.bringToFront();

  await page.goto('https://blog.naver.com/GoBlogWrite.naver', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  await page.waitForTimeout(1800);

  const currentUrl = page.url();
  if (/nid\.naver\.com|nidlogin/i.test(currentUrl)) {
    return {
      ok: false,
      needsLogin: true,
      error: '네이버 로그인이 필요합니다. 열린 Chrome 창에서 로그인 완료 후 다시 시도해 주세요.'
    };
  }

  const editor = await getEditorFrame(page);

  // 이전 작성 중 글 복구 팝업·도움말 패널이 있으면 닫기
  await tryClickFirst(editor, [
    '.se-popup-button-cancel',
    'button:has-text("취소")'
  ], 1800);
  await tryClickFirst(editor, [
    '.se-help-panel-close-button',
    'button.se-help-panel-close-button'
  ], 1200);

  // 1. 제목 입력
  if (cleanTitle) {
    const titleClicked = await tryClickFirst(editor, [
      '.se-documentTitle .se-text-paragraph',
      '.se-section-documentTitle .se-text-paragraph',
      '.se-documentTitle'
    ], 5000);
    if (titleClicked) {
      await page.keyboard.insertText(cleanTitle);
      await page.waitForTimeout(250);
    }
  }

  // 2. 본문 영역 포커스
  await tryClickFirst(editor, [
    '.se-component.se-text .se-text-paragraph',
    '.se-section-text .se-text-paragraph',
    '.se-main-container .se-text-paragraph'
  ], 5000);
  await page.waitForTimeout(250);

  // 3. 문단 및 사진 블록 순차 입력
  let uploadedPhotos = 0;
  const skippedPhotos = [];

  for (let i = 0; i < list.length; i++) {
    const blk = list[i];
    if (!blk) continue;

    if (blk.type === 'text') {
      const lines = String(blk.content || '').split(/\r?\n/);
      for (let j = 0; j < lines.length; j++) {
        if (lines[j]) {
          await page.keyboard.insertText(lines[j]);
        }
        await page.keyboard.press('Enter');
      }
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      continue;
    }

    if (blk.type === 'photo') {
      const absPath = String(blk.path || '').trim();
      if (!absPath || !isUnderAllowedRoots(absPath, allowedRoots) || !fs.existsSync(absPath)) {
        skippedPhotos.push(blk.fileName || absPath || `photo-${i + 1}`);
        continue;
      }

      const photoBtnSelectors = [
        'button.se-image-toolbar-button',
        'button[data-name="image"]',
        'button[data-log="dot.img"]'
      ];
      let uploaded = false;
      for (let s = 0; s < photoBtnSelectors.length; s++) {
        const btn = editor.locator(photoBtnSelectors[s]).first();
        try {
          if (await btn.isVisible({ timeout: 1500 })) {
            const [fileChooser] = await Promise.all([
              page.waitForEvent('filechooser', { timeout: 6000 }),
              btn.click()
            ]);
            await fileChooser.setFiles(absPath);
            await page.waitForTimeout(1600);
            await page.keyboard.press('Enter');
            uploaded = true;
            uploadedPhotos += 1;
            break;
          }
        } catch (_) {}
      }

      if (!uploaded) {
        skippedPhotos.push(blk.fileName || path.basename(absPath));
      }
    }
  }

  // 4. 임시저장 버튼 클릭 (발행 버튼은 클릭하지 않음)
  const saved = await tryClickFirst(editor, [
    'button.save_btn__bzc5B',
    'button[data-click-area="tpb.save"]',
    'button:has-text("저장")'
  ], 3500);
  await page.waitForTimeout(1000);

  return {
    ok: true,
    saved,
    uploadedPhotos,
    skippedPhotos,
    message: saved
      ? `네이버 블로그 임시저장 완료 (사진 ${uploadedPhotos}장 배치). 열린 Chrome 창에서 최종 확인 후 발행해 주세요.`
      : `본문 입력 완료 (사진 ${uploadedPhotos}장 배치). 열린 Chrome 창에서 상단 [저장] 또는 [발행]을 직접 눌러 주세요.`
  };
}

module.exports = {
  openNaverLoginWindow,
  saveNaverBlogDraft
};
