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
    viewport: null
  });

  context.on('close', () => {
    if (activeContext === context) {
      activeContext = null;
    }
  });

  activeContext = context;
  return context;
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

async function isLoginOrChallengePage(page) {
  const url = page.url();
  if (/\/accounts\/login|\/challenge|\/checkpoint|\/two_factor/i.test(url)) {
    return true;
  }
  try {
    const loginInput = page.locator('input[name="username"]').first();
    if (await loginInput.isVisible({ timeout: 1200 })) {
      return true;
    }
  } catch (_) {}
  return false;
}

/**
 * 최초 1회 사용자 직접 로그인용 인스타그램 브라우저 창 열기
 * @author Jangsung
 * @param {String} profileDir
 * @return {Promise<Object>}
 */
async function openInstagramLoginWindow(profileDir) {
  const context = await getOrLaunchPersistentContext(profileDir);
  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();
  await page.goto('https://www.instagram.com/accounts/login/', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  await page.bringToFront();
  return {
    ok: true,
    message: 'Chrome 창에서 인스타그램 로그인을 완료한 뒤 [인스타 업로드 준비]를 다시 눌러 주세요.'
  };
}

/**
 * 인스타그램 피드 초안(사진 최대 10장 + 캡션/해시태그)을 instagram.com 게시물 작성 창에 입력
 * 자동 발행(공유)은 수행하지 않으며, 사용자가 최종 확인 후 직접 공유할 수 있도록 브라우저 창을 유지함
 * @author Jangsung
 * @param {Object} params
 * @return {Promise<Object>}
 */
async function prepareInstagramPostDraft({ caption = '', photoPaths = [], profileDir, allowedRoots = [] }) {
  const cleanCaption = String(caption || '').trim();
  const rawPaths = Array.isArray(photoPaths) ? photoPaths : [];
  const validPhotos = [];
  const skippedPhotos = [];

  for (let i = 0; i < rawPaths.length && validPhotos.length < 10; i++) {
    const absPath = String(rawPaths[i] || '').trim();
    if (!absPath || !isUnderAllowedRoots(absPath, allowedRoots) || !fs.existsSync(absPath)) {
      skippedPhotos.push(absPath ? path.basename(absPath) : `photo-${i + 1}`);
      continue;
    }
    validPhotos.push(path.resolve(absPath));
  }

  if (validPhotos.length === 0) {
    throw new Error('인스타그램 업로드에 사용할 유효한 사진 파일이 없습니다. 작업 폼에 사진을 1장 이상 첨부해 주세요.');
  }

  const context = await getOrLaunchPersistentContext(profileDir);
  const page = await context.newPage();
  await page.bringToFront();

  await page.goto('https://www.instagram.com/', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  await page.waitForTimeout(2000);

  if (await isLoginOrChallengePage(page)) {
    return {
      ok: false,
      needsLogin: true,
      error: '인스타그램 로그인 또는 보안 확인이 필요합니다. 열린 Chrome 창에서 직접 로그인을 완료한 뒤 다시 시도해 주세요.'
    };
  }

  // 알림 설정 등 안내 팝업이 있으면 닫기
  await tryClickFirst(page, [
    'button:has-text("나중에 하기")',
    'button:has-text("Not Now")'
  ], 1800);

  // 1. 좌측 사이드바 [+ 만들기] 열기
  const createOpened = await tryClickFirst(page, [
    'a:has-text("만들기")',
    'span:has-text("만들기")',
    '[aria-label="새로운 게시물"]',
    '[aria-label="New post"]',
    'a:has-text("Create")',
    'span:has-text("Create")'
  ], 4000);

  if (!createOpened) {
    return {
      ok: false,
      needsLogin: false,
      error: '인스타그램 [만들기] 버튼을 찾지 못했습니다. 열린 Chrome 창에서 로그인 상태와 화면을 확인해 주세요.'
    };
  }
  await page.waitForTimeout(900);

  // 하위 메뉴(게시물 / Post)가 표시되는 UI인 경우 한 번 더 클릭
  await tryClickFirst(page, [
    'span:has-text("게시물")',
    'a:has-text("게시물")',
    'span:has-text("Post")',
    'a:has-text("Post")'
  ], 1500);
  await page.waitForTimeout(900);

  // 2. 사진 일괄 업로드 (최대 10장, 순서 유지)
  let photosUploaded = false;
  try {
    const fileInput = page.locator('div[role="dialog"] input[type="file"], input[type="file"]').first();
    if (await fileInput.count() > 0) {
      await fileInput.setInputFiles(validPhotos);
      photosUploaded = true;
    }
  } catch (_) {}

  if (!photosUploaded) {
    const selectBtnSelectors = [
      'div[role="dialog"] button:has-text("컴퓨터에서 선택")',
      'button:has-text("컴퓨터에서 선택")',
      'div[role="dialog"] button:has-text("Select from computer")',
      'button:has-text("Select from computer")'
    ];
    for (let i = 0; i < selectBtnSelectors.length; i++) {
      const btn = page.locator(selectBtnSelectors[i]).first();
      try {
        if (await btn.isVisible({ timeout: 2000 })) {
          const [fileChooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: 6000 }),
            btn.click()
          ]);
          await fileChooser.setFiles(validPhotos);
          photosUploaded = true;
          break;
        }
      } catch (_) {}
    }
  }

  if (!photosUploaded) {
    return {
      ok: false,
      needsLogin: false,
      error: '사진 업로드 입력창을 찾지 못했습니다. 열린 Chrome 창에서 [컴퓨터에서 선택]으로 직접 첨부해 주세요.'
    };
  }
  await page.waitForTimeout(2000);

  // 3. 자르기 -> 편집 단계 [다음] 2회 클릭
  const nextSelectors = [
    'div[role="dialog"] button:has-text("다음")',
    'div[role="dialog"] div[role="button"]:has-text("다음")',
    'div[role="dialog"] button:has-text("Next")',
    'div[role="dialog"] div[role="button"]:has-text("Next")'
  ];
  await tryClickFirst(page, nextSelectors, 4000);
  await page.waitForTimeout(1200);
  await tryClickFirst(page, nextSelectors, 4000);
  await page.waitForTimeout(1200);

  // 4. 캡션 및 해시태그 입력 (공유하기 버튼은 절대 자동 클릭하지 않음)
  let captionInserted = false;
  if (cleanCaption) {
    const captionFocused = await tryClickFirst(page, [
      'div[role="dialog"] div[aria-label*="문구"]',
      'div[role="dialog"] div[aria-label*="caption" i]',
      'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
      'div[role="dialog"] textarea'
    ], 4000);

    if (captionFocused) {
      const lines = cleanCaption.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) {
          await page.keyboard.insertText(lines[i]);
        }
        if (i < lines.length - 1) {
          await page.keyboard.press('Enter');
        }
      }
      captionInserted = true;
    }
  }

  return {
    ok: true,
    uploadedPhotos: validPhotos.length,
    skippedPhotos,
    captionInserted,
    message: captionInserted
      ? `인스타그램 업로드 준비 완료 (사진 ${validPhotos.length}장 · 캡션 입력됨). 열린 Chrome 창에서 최종 확인 후 [공유하기]를 눌러 주세요.`
      : `사진 ${validPhotos.length}장 업로드 완료. 열린 Chrome 창에서 캡션을 붙여넣고 [공유하기]를 직접 눌러 주세요.`
  };
}

module.exports = {
  openInstagramLoginWindow,
  prepareInstagramPostDraft
};
