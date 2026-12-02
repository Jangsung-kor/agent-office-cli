import { readJsonResponse } from '@/utils/http';

/**
 * 동적 업무 책상(모델 C) 생성·정리·폼 상태 관련 스토어 액션 처리
 * @author Jangsung
 * @param {String} type
 * @param {Object} payload
 * @param {Object} ctx
 * @return {Promise<boolean>} 액션을 처리했으면 true
 */
export async function handleTaskDeskAction(type, payload, ctx) {
  const {
    agents,
    selectedAgentId,
    activeTabByAgent,
    workflowFormByAgent,
    workflowPhotosByAgent,
    attachmentsByAgent,
    streamingResponseByAgent,
    rawStreamLogsByAgent,
    submittingByAgent,
    naverDraftStateByAgent,
    officeAgents,
    lastError,
    dispatchAction
  } = ctx;

  switch (type) {
    case 'SET_AGENT_TAB': {
      const targetId = (payload && payload.agentId) || selectedAgentId.value;
      const tab = payload && payload.tab;
      if (!targetId || (tab !== 'chat' && tab !== 'raw' && tab !== 'workflow')) return true;
      activeTabByAgent.value = {
        ...activeTabByAgent.value,
        [targetId]: tab
      };
      return true;
    }

    case 'UPDATE_WORKFLOW_FORM': {
      const targetId = (payload && payload.agentId) || selectedAgentId.value;
      const patch = payload && payload.patch;
      if (!targetId || !patch || typeof patch !== 'object') return true;
      const prev = workflowFormByAgent.value[targetId] || {};
      workflowFormByAgent.value = {
        ...workflowFormByAgent.value,
        [targetId]: {
          ...prev,
          ...patch
        }
      };
      return true;
    }

    case 'CREATE_TASK_DESK': {
      const title = typeof (payload && payload.title) === 'string' ? payload.title.trim() : '';
      if (!title) {
        lastError.value = '새 업무 이름을 입력해 주세요.';
        return true;
      }
      try {
        const res = await fetch('/api/tasks/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            defaultTab: (payload && payload.defaultTab) || 'workflow'
          })
        });
        const data = await readJsonResponse(res, '새 업무 책상 생성');
        if (!res.ok || !data.ok || !data.desk) {
          lastError.value = (data && data.error) || '새 업무 책상 생성 실패';
          return true;
        }
        const desk = data.desk;
        if (!agents.value[desk.id]) {
          agents.value = {
            ...agents.value,
            [desk.id]: {
              id: desk.id,
              name: desk.name || desk.title,
              role: desk.role || '업무 책상',
              agentSource: 'task-desk',
              isLead: false,
              isTaskDesk: true,
              defaultTab: desk.defaultTab || 'workflow',
              workspacePath: desk.workspacePath || '',
              source: 'none',
              convId: null,
              state: 'IDLE',
              bubbleText: '새 업무 대기 중',
              currentTask: '-',
              currentTaskSummary: '-',
              currentTaskRaw: '-',
              currentTool: '-',
              fileSizeMB: 0,
              lastStepIndex: 0,
              logs: []
            }
          };
        }
        activeTabByAgent.value = {
          ...activeTabByAgent.value,
          [desk.id]: desk.defaultTab || 'workflow'
        };
        await dispatchAction({ type: 'SELECT_AGENT', payload: { agentId: desk.id } });
      } catch (err) {
        lastError.value = (err && err.message) || '새 업무 책상 생성 중 오류 발생';
      }
      return true;
    }

    case 'CLEAR_TASK_DESK': {
      const deskId = String((payload && (payload.deskId || payload.id)) || selectedAgentId.value || '').trim();
      if (!deskId) return true;
      try {
        const res = await fetch('/api/tasks/clear', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deskId,
            archiveSession: payload && payload.archiveSession !== undefined ? Boolean(payload.archiveSession) : true
          })
        });
        const data = await readJsonResponse(res, '업무 책상 치우기');
        if (!res.ok || !data.ok) {
          lastError.value = (data && data.error) || '업무 책상 치우기 실패';
          return true;
        }

        const omitKey = (mapRef) => {
          if (!mapRef || !mapRef.value || !(deskId in mapRef.value)) return;
          const next = { ...mapRef.value };
          delete next[deskId];
          mapRef.value = next;
        };
        omitKey(agents);
        omitKey(activeTabByAgent);
        omitKey(workflowFormByAgent);
        omitKey(workflowPhotosByAgent);
        omitKey(attachmentsByAgent);
        omitKey(streamingResponseByAgent);
        omitKey(rawStreamLogsByAgent);
        omitKey(submittingByAgent);
        omitKey(naverDraftStateByAgent);

        if (selectedAgentId.value === deskId) {
          const remaining = (officeAgents.value || []).filter(a => a && a.id !== deskId);
          const fallback = remaining.find(a => a.id === 'Master') || remaining[0];
          if (fallback && fallback.id) {
            await dispatchAction({ type: 'SELECT_AGENT', payload: { agentId: fallback.id } });
          }
        }
      } catch (err) {
        lastError.value = (err && err.message) || '업무 책상 치우기 중 오류 발생';
      }
      return true;
    }

    default:
      return false;
  }
}
