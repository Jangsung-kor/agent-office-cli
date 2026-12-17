const os = require('os');
const path = require('path');
const { openInstagramLoginWindow, prepareInstagramPostDraft } = require('./instagramPostDraft');
const { getInstagramLockStatus, enqueueInstagramChromeTask } = require('./instagramDraftLock');

/**
 * instagram-post 모듈 REST 라우트 (/api/modules/instagram-post/*)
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

  // 기존 로그인 세션 유지를 위해 .agent-office-instagram-profile 경로 그대로 사용
  const instagramProfileDir = path.join(PROJECT_ROOT, '.agent-office-instagram-profile');

  if (req.method === 'GET' && subPath === '/status') {
    sendJson(res, 200, { ok: true, ...getInstagramLockStatus() });
    return true;
  }

  if (req.method === 'POST' && subPath === '/login') {
    try {
      const result = await enqueueInstagramChromeTask('인스타그램 로그인 창', () => openInstagramLoginWindow(instagramProfileDir));
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && subPath === '/prepare') {
    try {
      const body = await readRequestBody(req);
      const workspaceRoster = getWorkspaceRoster();
      const baseWorkspace = path.resolve((workspaceRoster && workspaceRoster.targetWorkspace) || PROJECT_ROOT);
      const allowedRoots = [
        baseWorkspace,
        path.resolve(os.homedir(), '.gemini', 'antigravity-cli', 'brain'),
        path.resolve(os.homedir(), '.gemini', 'antigravity', 'brain')
      ];
      const labelPreview = String(body.caption || '').replace(/\s+/g, ' ').trim().slice(0, 24) || '인스타 업로드 준비';
      const result = await enqueueInstagramChromeTask(labelPreview, () => prepareInstagramPostDraft({
        caption: body.caption,
        photoPaths: body.photoPaths,
        profileDir: instagramProfileDir,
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
