const {
  updateWorkspaceRulesDir,
  saveWorkspaceRoster,
  createWorkspaceAgent,
  removeWorkspaceAgent,
  exportTeamConfig,
  applyTeamBatch
} = require('../agentRegistry');
const { listTeamPresets } = require('../teamPresets');

/**
 * 에이전트 로스터·프리셋·모델 조회 REST 라우트 처리
 * @returns {Promise<boolean>} 요청을 처리했으면 true
 */
async function handleAgentRoutes(req, res, urlPath, parsedUrl, ctx) {
  const {
    CONFIG_FILE,
    getTargetWorkspace,
    getRosterOpts,
    getActiveProvider,
    refreshWorkspaceRoster,
    setWorkspaceRoster,
    broadcastSnapshot,
    readRequestBody,
    sendJson
  } = ctx;

  // 4-1. 전체 에이전트 카탈로그 및 활성 팀원 조회
  if (req.method === 'GET' && urlPath === '/api/agents') {
    try {
      const refresh = parsedUrl.searchParams.get('refresh') === '1';
      const data = await refreshWorkspaceRoster(refresh);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, ...data });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4-1b. 단일 프로젝트 규칙 하위 경로 변경 및 즉시 재스캔
  if (req.method === 'POST' && urlPath === '/api/agents/scan') {
    try {
      const body = await readRequestBody(req);
      const ws = getTargetWorkspace();
      const nextRoster = await updateWorkspaceRulesDir(CONFIG_FILE, ws, body.rulesDir, getRosterOpts());
      setWorkspaceRoster(nextRoster);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, ...nextRoster });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4-2. 현재 프로젝트에서 함께 일할 팀원(로스터) 저장
  if (req.method === 'POST' && urlPath === '/api/agents/roster') {
    try {
      const body = await readRequestBody(req);
      const ws = getTargetWorkspace();
      const nextRoster = await saveWorkspaceRoster(CONFIG_FILE, ws, {
        activeAgentIds: body.activeAgentIds,
        rulesDir: body.rulesDir
      }, getRosterOpts());
      setWorkspaceRoster(nextRoster);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, ...nextRoster });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4-3. 새 에이전트 생성 또는 프로젝트 연결
  if (req.method === 'POST' && urlPath === '/api/agents/create') {
    try {
      const body = await readRequestBody(req);
      const ws = getTargetWorkspace();
      const nextRoster = await createWorkspaceAgent(CONFIG_FILE, ws, body, getRosterOpts());
      setWorkspaceRoster(nextRoster);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, ...nextRoster });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4-4. CUSTOM 에이전트 등록 해제 (실제 파일/폴더는 삭제하지 않음)
  if (req.method === 'POST' && urlPath === '/api/agents/remove') {
    try {
      const body = await readRequestBody(req);
      const ws = getTargetWorkspace();
      const nextRoster = await removeWorkspaceAgent(CONFIG_FILE, ws, body.agentId || body.id, getRosterOpts());
      setWorkspaceRoster(nextRoster);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, ...nextRoster });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4-5. 범용 팀 프리셋 목록 및 현재 팀 구성(Export) 조회
  if (req.method === 'GET' && urlPath === '/api/agents/presets') {
    try {
      const ws = getTargetWorkspace();
      sendJson(res, 200, {
        ok: true,
        presets: listTeamPresets(),
        currentTeam: exportTeamConfig(CONFIG_FILE, ws, getRosterOpts())
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4-6. 프리셋/JSON 기반 다수 에이전트 일괄 생성 및 팀 편성
  if (req.method === 'POST' && urlPath === '/api/agents/apply-batch') {
    try {
      const body = await readRequestBody(req);
      const ws = getTargetWorkspace();
      const nextRoster = await applyTeamBatch(CONFIG_FILE, ws, body, getRosterOpts());
      setWorkspaceRoster(nextRoster);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, ...nextRoster });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 5. 사용 가능한 모델 목록 조회
  if (req.method === 'GET' && urlPath === '/api/models') {
    const refresh = parsedUrl.searchParams.get('refresh') === '1';
    const provider = getActiveProvider();
    const models = await provider.getModels(refresh);
    sendJson(res, 200, { ok: true, providerId: provider.id, models });
    return true;
  }

  return false;
}

module.exports = { handleAgentRoutes };
