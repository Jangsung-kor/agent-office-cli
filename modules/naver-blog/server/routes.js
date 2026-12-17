const os = require('os');
const path = require('path');
const { openNaverLoginWindow, saveNaverBlogDraft } = require('./naverBlogDraft');
const { getNaverLockStatus, enqueueNaverChromeTask } = require('./naverDraftLock');

/**
 * naver-blog 모듈 REST 라우트 (/api/modules/naver-blog/*)
 * @author Jangsung
 * @param {Object} req
 * @param {Object} res
 * @param {String} subPath
 * @param {Object} ctx
 * @return {Promise<Boolean>}
 */
async function handleRoutes(req, res, subPath, ctx) {
  const {
    PROJECT_ROOT,
    getWorkspaceRoster,
    readRequestBody,
    sendJson
  } = ctx;

  // 기존 로그인 세션 유지를 위해 .agent-office-naver-profile 경로 그대로 사용
  const profileDir = path.join(PROJECT_ROOT, '.agent-office-naver-profile');

  if (req.method === 'GET' && subPath === '/status') {
    sendJson(res, 200, { ok: true, ...getNaverLockStatus() });
    return true;
  }

  if (req.method === 'POST' && subPath === '/login') {
    try {
      const result = await enqueueNaverChromeTask('네이버 로그인 창', () => openNaverLoginWindow(profileDir));
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && subPath === '/draft') {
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

module.exports = { handleRoutes };
