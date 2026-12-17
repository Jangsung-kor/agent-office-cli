const path = require('path');
const {
  getCampaignState,
  saveBloggerProfile,
  upsertCampaign,
  deleteCampaign
} = require('./campaignStore');
const {
  getCampaignLockStatus,
  enqueueCampaignChromeTask
} = require('./chromeLock');
const {
  openCampaignLoginWindow,
  extractCampaignFromUrl,
  fillCampaignFormInBrowser
} = require('./campaignBrowser');

/**
 * campaign-apply 모듈 REST 라우트 (/api/modules/campaign-apply/*)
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
    readRequestBody,
    sendJson
  } = ctx;

  const profileDir = path.join(PROJECT_ROOT, '.agent-office-campaign-profile');

  if (req.method === 'GET' && subPath === '/state') {
    const state = getCampaignState(PROJECT_ROOT);
    sendJson(res, 200, {
      ok: true,
      ...state,
      lockStatus: getCampaignLockStatus()
    });
    return true;
  }

  if (req.method === 'POST' && subPath === '/profile') {
    try {
      const body = await readRequestBody(req);
      const profile = saveBloggerProfile(PROJECT_ROOT, body || {});
      sendJson(res, 200, { ok: true, profile });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && subPath === '/campaigns') {
    try {
      const body = await readRequestBody(req);
      const result = upsertCampaign(PROJECT_ROOT, body || {});
      sendJson(res, 200, { ok: true, ...result });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  const delMatch = subPath.match(/^\/campaigns\/([a-z0-9_-]+)$/i);
  if (req.method === 'DELETE' && delMatch) {
    try {
      const campaigns = deleteCampaign(PROJECT_ROOT, delMatch[1]);
      sendJson(res, 200, { ok: true, campaigns });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && subPath === '/login') {
    try {
      const body = await readRequestBody(req);
      const loginUrl = (body && body.url) || 'https://nid.naver.com/nidlogin.login';
      const result = await enqueueCampaignChromeTask('체험단 로그인 창', () => openCampaignLoginWindow(profileDir, loginUrl));
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && subPath === '/extract') {
    try {
      const body = await readRequestBody(req);
      const url = (body && body.url) || '';
      const result = await enqueueCampaignChromeTask('체험단 공고 추출', () => extractCampaignFromUrl(url, profileDir));
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && subPath === '/fill-form') {
    try {
      const body = await readRequestBody(req);
      const state = getCampaignState(PROJECT_ROOT);
      const result = await enqueueCampaignChromeTask('체험단 신청 폼 채우기', () => fillCampaignFormInBrowser({
        url: body && body.url,
        pitchText: body && body.pitchText,
        profile: state.profile,
        profileDir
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
