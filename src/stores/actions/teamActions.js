import { readJsonResponse } from '@/utils/http';

/**
 * 팀 구성·프리셋·에이전트 로스터 관련 스토어 액션 처리
 * @returns {Promise<boolean>} 액션을 처리했으면 true
 */
export async function handleTeamAction(type, payload, ctx) {
  const {
    activeModal,
    teamPresets,
    currentTeamExport,
    presetApplying,
    rosterLoading,
    lastError,
    activeAgentIds,
    applyRosterPayload,
    dispatchAction
  } = ctx;

  switch (type) {
    case 'OPEN_TEAM_MODAL': {
      activeModal.value = 'teamRoster';
      await Promise.all([
        dispatchAction({ type: 'FETCH_AGENTS', payload: { refresh: false } }),
        dispatchAction({ type: 'FETCH_TEAM_PRESETS' })
      ]);
      return true;
    }
    case 'FETCH_TEAM_PRESETS': {
      try {
        const res = await fetch('/api/agents/presets');
        const data = await readJsonResponse(res, '팀 프리셋 조회');
        if (res.ok && data.ok) {
          teamPresets.value = Array.isArray(data.presets) ? data.presets : [];
          currentTeamExport.value = data.currentTeam || null;
        }
      } catch (_) {}
      return true;
    }
    case 'APPLY_TEAM_BATCH': {
      presetApplying.value = true;
      try {
        const res = await fetch('/api/agents/apply-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload || {})
        });
        const data = await readJsonResponse(res, '팀 일괄 생성');
        if (!res.ok || !data.ok) {
          lastError.value = data.error || '팀 일괄 생성 실패';
        } else {
          lastError.value = '';
          applyRosterPayload(data);
          await dispatchAction({ type: 'FETCH_TEAM_PRESETS' });
        }
      } finally {
        presetApplying.value = false;
      }
      return true;
    }
    case 'FETCH_AGENTS': {
      rosterLoading.value = true;
      try {
        const refreshFlag = payload && payload.refresh ? '?refresh=1' : '';
        const res = await fetch(`/api/agents${refreshFlag}`);
        const data = await readJsonResponse(res, '에이전트 목록 조회');
        if (res.ok && data.ok) {
          applyRosterPayload(data);
        } else {
          lastError.value = data.error || '에이전트 목록 조회 실패';
        }
      } finally {
        rosterLoading.value = false;
      }
      return true;
    }
    case 'SCAN_RULES_DIR': {
      rosterLoading.value = true;
      try {
        const res = await fetch('/api/agents/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rulesDir: payload && payload.rulesDir !== undefined ? payload.rulesDir : ''
          })
        });
        const data = await readJsonResponse(res, '규칙 경로 재스캔');
        if (!res.ok || !data.ok) {
          lastError.value = data.error || '규칙 경로 재스캔 실패';
        } else {
          applyRosterPayload(data);
        }
      } finally {
        rosterLoading.value = false;
      }
      return true;
    }
    case 'SAVE_ROSTER': {
      rosterLoading.value = true;
      try {
        const res = await fetch('/api/agents/roster', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activeAgentIds: payload && payload.activeAgentIds,
            rulesDir: payload && payload.rulesDir
          })
        });
        const data = await readJsonResponse(res, '팀원 저장');
        if (!res.ok || !data.ok) {
          lastError.value = data.error || '팀원 저장 실패';
        } else {
          applyRosterPayload(data);
          activeModal.value = null;
        }
      } finally {
        rosterLoading.value = false;
      }
      return true;
    }
    case 'CREATE_AGENT': {
      rosterLoading.value = true;
      const beforeIds = new Set(Array.isArray(activeAgentIds && activeAgentIds.value) ? activeAgentIds.value : []);
      try {
        const res = await fetch('/api/agents/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload || {})
        });
        const data = await readJsonResponse(res, '에이전트 생성');
        if (!res.ok || !data.ok) {
          lastError.value = data.error || '에이전트 생성 실패';
        } else {
          lastError.value = '';
          applyRosterPayload(data);
          if (payload && payload.selectAfterCreate) {
            const afterIds = Array.isArray(data.activeAgentIds) ? data.activeAgentIds : [];
            const createdId = (payload.id && afterIds.includes(payload.id) && payload.id)
              || afterIds.find(x => !beforeIds.has(x))
              || afterIds[afterIds.length - 1];
            if (createdId) {
              await dispatchAction({ type: 'SELECT_AGENT', payload: { agentId: createdId } });
            }
          }
        }
      } finally {
        rosterLoading.value = false;
      }
      return true;
    }
    case 'REMOVE_AGENT': {
      rosterLoading.value = true;
      try {
        const res = await fetch('/api/agents/remove', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentId: payload && payload.agentId })
        });
        const data = await readJsonResponse(res, '에이전트 제거');
        if (!res.ok || !data.ok) {
          lastError.value = data.error || '에이전트 제거 실패';
        } else {
          lastError.value = '';
          applyRosterPayload(data);
        }
      } finally {
        rosterLoading.value = false;
      }
      return true;
    }
    default:
      return false;
  }
}
