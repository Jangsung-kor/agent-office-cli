const os = require('os');
const path = require('path');
const { openNaverLoginWindow, saveNaverBlogDraft } = require('../integrations/naverBlogDraft');
const { getNaverLockStatus, enqueueNaverChromeTask } = require('../integrations/naverDraftLock');

/**
 * 외부 플랫폼 연동(네이버 블로그 임시저장 등) REST 라우트 처리
 * @returns {Promise<boolean>} 요청을 처리했으면 true
 */
async function handleIntegrationRoutes(req, res, urlPath, ctx) {
  const {
    PROJECT_ROOT,
    getWorkspaceRoster,
    readRequestBody,
    sendJson
  } = ctx;

  const profileDir = path.join(PROJECT_ROOT, '.agent-office-naver-profile');

  if (req.method === 'GET' && urlPath === '/api/integrations/naver-blog/status') {
    sendJson(res, 200, { ok: true, ...getNaverLockStatus() });
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/integrations/naver-blog/login') {
    try {
      const result = await enqueueNaverChromeTask('네이버 로그인 창', () => openNaverLoginWindow(profileDir));
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/integrations/naver-blog/draft') {
    try {
      const body = await readRequestBody(req);
      const workspaceRoster = getWorkspaceRoster();
      const baseWorkspace = path.resolve((workspaceRoster && workspaceRoster.targetWorkspace) || PROJECT_ROOT);
      const allowedRoots = [
        baseWorkspace,
        path.resolve(os.homedir(), '.gemini', 'antigravity-cli', 'brain'),
        path.resolve(os.homedir(), '.gemini', 'antigravity', 'brain')
      ];
      const titlePreview = String(body.title || '').trim().slice(0, 30) || '네이버 임시저장';
      const result = await enqueueNaverChromeTask(titlePreview, () => saveNaverBlogDraft({
        title: body.title,
        blocks: body.blocks,
        profileDir,
        allowedRoots
      }));
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleIntegrationRoutes };
