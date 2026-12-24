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
    physicalDesks,
    selectedAgentId,
    activeTabByAgent,
    workflowFormByAgent,
    workflowPhotosByAgent,
    attachmentsByAgent,
    streamingResponseByAgent,
    rawStreamLogsByAgent,
    submittingByAgent,
    officeAgents,
    promptPrefs,
    activeSessionMessages,
    activeSessionUsage,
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
      try {
        const res = await fetch('/api/tasks/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            defaultTab: (payload && payload.defaultTab) || 'chat'
          })
        });
        const data = await readJsonResponse(res, '새 책상 추가');
        if (!res.ok || !data.ok || !data.desk) {
          lastError.value = (data && data.error) || '새 책상 추가 실패';
          return true;
        }
        const desk = data.desk;
        if (!agents.value[desk.id]) {
          agents.value = {
            ...agents.value,
            [desk.id]: {
              id: desk.id,
              name: desk.name || desk.title,
              role: desk.role || '책상',
              agentSource: 'task-desk',
              isLead: false,
              isTaskDesk: true,
              defaultTab: desk.defaultTab || 'chat',
              workspacePath: desk.workspacePath || '',
              source: 'none',
              convId: null,
              state: 'IDLE',
              bubbleText: '새 책상 대기 중',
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
          [desk.id]: desk.defaultTab || 'chat'
        };
        if (promptPrefs && promptPrefs.value && promptPrefs.value.createNewSession) {
          promptPrefs.value = { ...promptPrefs.value, createNewSession: false };
        }
        if (activeSessionMessages) activeSessionMessages.value = [];
        if (activeSessionUsage) activeSessionUsage.value = null;
        if (payload && payload.newTrackName) {
          dispatchAction({ type: 'FETCH_AGENTS', payload: { refresh: true } });
        }
        await dispatchAction({ type: 'SELECT_AGENT', payload: { agentId: desk.id } });
      } catch (err) {
        lastError.value = (err && err.message) || '새 세션 탭 추가 중 오류 발생';
      }
      return true;
    }

    case 'START_NEW_SESSION_ON_DESK': {
      // 기존 활성 탭을 덮어쓰지 않고 새 빈 세션 탭 추가 (물리 책상과 완전 독립)
      await dispatchAction({
        type: 'CREATE_TASK_DESK',
        payload: {
          title: '',
          defaultTab: (payload && payload.defaultTab) || 'chat'
        }
      });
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
        omitKey(workflowFormByAgent);
        omitKey(workflowPhotosByAgent);
        omitKey(attachmentsByAgent);
        omitKey(streamingResponseByAgent);
        omitKey(rawStreamLogsByAgent);
        omitKey(submittingByAgent);

        if (data.desk && data.desk.wasReset) {
          const resetDesk = data.desk;
          agents.value = {
            ...agents.value,
            [deskId]: {
              id: resetDesk.id,
              name: resetDesk.name || '책상 1',
              role: resetDesk.role || '공유 책상',
              agentSource: 'task-desk',
              isLead: false,
              isTaskDesk: true,
              defaultTab: resetDesk.defaultTab || 'chat',
              shelfId: null,
              shelfName: '',
              rulePath: '',
              handoverPath: '',
              autoInjectContext: true,
              workspacePath: resetDesk.workspacePath || '',
              source: 'none',
              convId: null,
              state: 'IDLE',
              bubbleText: '대기 중',
              currentTask: '-',
              currentTaskSummary: '-',
              currentTaskRaw: '-',
              currentTool: '-',
              fileSizeMB: 0,
              lastStepIndex: 0,
              logs: []
            }
          };
          if (selectedAgentId.value === deskId) {
            if (activeSessionMessages) activeSessionMessages.value = [];
            if (activeSessionUsage) activeSessionUsage.value = null;
          }
          return true;
        }

        omitKey(agents);
        omitKey(activeTabByAgent);

        if (selectedAgentId.value === deskId) {
          const remaining = (officeAgents.value || []).filter(a => a && a.id !== deskId);
          const fallback = remaining[0];
          if (fallback && fallback.id) {
            await dispatchAction({ type: 'SELECT_AGENT', payload: { agentId: fallback.id } });
          }
        }
      } catch (err) {
        lastError.value = (err && err.message) || '업무 책상 치우기 중 오류 발생';
      }
      return true;
    }

    case 'BIND_SHELF_TO_DESK': {
      const shelfId = String((payload && payload.shelfId) || '').trim();
      const createNewDesk = Boolean(payload && payload.createNewDesk);
      const rawSelectedId = String((payload && payload.deskId) || selectedAgentId.value || '').trim();
      const fallbackDeskId = (officeAgents.value && officeAgents.value[0] && officeAgents.value[0].id) || '';
      const resolvedSelectedId = (rawSelectedId && agents.value && agents.value[rawSelectedId])
        ? rawSelectedId
        : fallbackDeskId;
      const targetDeskId = createNewDesk ? '' : resolvedSelectedId;
      if (!shelfId) return true;
      try {
        const res = await fetch('/api/tasks/bind-shelf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deskId: targetDeskId,
            shelfId,
            createNewDesk,
            ...(payload && payload.handoverPath !== undefined ? { handoverPath: payload.handoverPath } : {}),
            ...(payload && payload.newTrackName ? { newTrackName: payload.newTrackName } : {})
          })
        });
        const data = await readJsonResponse(res, '서재 영역 배치');
        if (!res.ok || !data.ok || !data.desk) {
          lastError.value = (data && data.error) || '서재 영역 배치 실패';
          return true;
        }
        const desk = data.desk;
        agents.value = {
          ...agents.value,
          [desk.id]: {
            ...(agents.value[desk.id] || {}),
            id: desk.id,
            name: desk.name || desk.title,
            role: desk.role || '서재 작업',
            agentSource: 'task-desk',
            isLead: false,
            isTaskDesk: true,
            defaultTab: desk.defaultTab || 'chat',
            shelfId: desk.shelfId || null,
            shelfName: desk.shelfName || '',
            rulePath: desk.rulePath || '',
            handoverPath: desk.handoverPath || '',
            autoInjectContext: desk.autoInjectContext !== false,
            domainPath: desk.rulePath || '',
            workspacePath: desk.workspacePath || '',
            convId: null,
            state: 'IDLE',
            bubbleText: '서재 자료 준비 완료',
            currentTask: '-',
            currentTaskSummary: '-',
            currentTaskRaw: '-',
            currentTool: '-',
            logs: []
          }
        };
        if (promptPrefs && promptPrefs.value && promptPrefs.value.createNewSession) {
          promptPrefs.value = { ...promptPrefs.value, createNewSession: false };
        }
        if (activeSessionMessages) activeSessionMessages.value = [];
        if (activeSessionUsage) activeSessionUsage.value = null;
        if (payload && payload.newTrackName) {
          dispatchAction({ type: 'FETCH_AGENTS', payload: { refresh: true } });
        }
        await dispatchAction({ type: 'SELECT_AGENT', payload: { agentId: desk.id } });
        await dispatchAction({ type: 'CLOSE_MODAL' });
      } catch (err) {
        lastError.value = (err && err.message) || '서재 영역 배치 중 오류 발생';
      }
      return true;
    }

    case 'TOGGLE_DESK_AUTO_INJECT': {
      const deskId = String((payload && payload.deskId) || selectedAgentId.value || '').trim();
      const enabled = payload && payload.enabled !== undefined ? Boolean(payload.enabled) : true;
      if (!deskId) return true;
      try {
        const res = await fetch('/api/tasks/auto-inject', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deskId, enabled })
        });
        const data = await readJsonResponse(res, '서재 자동 참조 변경');
        if (!res.ok || !data.ok) {
          lastError.value = (data && data.error) || '서재 자동 참조 변경 실패';
          return true;
        }
        if (agents.value[deskId]) {
          agents.value = {
            ...agents.value,
            [deskId]: {
              ...agents.value[deskId],
              autoInjectContext: enabled
            }
          };
        }
      } catch (err) {
        lastError.value = (err && err.message) || '서재 자동 참조 변경 중 오류 발생';
      }
      return true;
    }

    case 'RENAME_TASK_DESK': {
      const deskId = String((payload && (payload.deskId || payload.id)) || selectedAgentId.value || '').trim();
      const title = typeof (payload && payload.title) === 'string' ? payload.title.trim() : '';
      if (!deskId || !title) return true;
      try {
        const res = await fetch('/api/tasks/rename', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deskId, title })
        });
        const data = await readJsonResponse(res, '책상 이름 변경');
        if (!res.ok || !data.ok || !data.desk) {
          lastError.value = (data && data.error) || '책상 이름 변경 실패';
          return true;
        }
        if (agents.value[deskId]) {
          const prev = agents.value[deskId];
          const nextDeskName = data.desk.title || title;
          const hasSessionOrShelf = Boolean(prev.sessionAlias || prev.shelfId || prev.convId);
          agents.value = {
            ...agents.value,
            [deskId]: {
              ...prev,
              deskName: nextDeskName,
              name: hasSessionOrShelf ? prev.name : nextDeskName
            }
          };
        }
      } catch (err) {
        lastError.value = (err && err.message) || '책상 이름 변경 중 오류 발생';
      }
      return true;
    }

    case 'CREATE_PHYSICAL_DESK': {
      const name = typeof (payload && payload.name) === 'string' ? payload.name.trim() : '';
      try {
        const res = await fetch('/api/desks/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name })
        });
        const data = await readJsonResponse(res, '물리 책상 추가');
        if (!res.ok || !data.ok || !data.desk) {
          lastError.value = (data && data.error) || '물리 책상 추가 실패';
          return true;
        }
        if (physicalDesks && Array.isArray(physicalDesks.value)) {
          const exists = physicalDesks.value.some(d => d && d.id === data.desk.id);
          if (!exists) {
            physicalDesks.value = [...physicalDesks.value, data.desk];
          }
        }
      } catch (err) {
        lastError.value = (err && err.message) || '물리 책상 추가 중 오류 발생';
      }
      return true;
    }

    case 'RENAME_PHYSICAL_DESK': {
      const deskId = String((payload && (payload.deskId || payload.id)) || '').trim();
      const name = typeof (payload && (payload.name !== undefined ? payload.name : payload.title)) === 'string'
        ? String(payload.name !== undefined ? payload.name : payload.title).trim()
        : '';
      if (!deskId || !name) return true;
      try {
        const res = await fetch('/api/desks/rename', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deskId, name })
        });
        const data = await readJsonResponse(res, '책상 이름 변경');
        if (!res.ok || !data.ok || !data.desk) {
          lastError.value = (data && data.error) || '책상 이름 변경 실패';
          return true;
        }
        if (physicalDesks && Array.isArray(physicalDesks.value)) {
          physicalDesks.value = physicalDesks.value.map(d => (d && d.id === deskId ? { ...d, name: data.desk.name } : d));
        }
      } catch (err) {
        lastError.value = (err && err.message) || '책상 이름 변경 중 오류 발생';
      }
      return true;
    }

    case 'REMOVE_PHYSICAL_DESK': {
      const deskId = String((payload && (payload.deskId || payload.id)) || '').trim();
      if (!deskId) return true;
      try {
        const res = await fetch('/api/desks/remove', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deskId })
        });
        const data = await readJsonResponse(res, '책상 제거');
        if (!res.ok || !data.ok) {
          lastError.value = (data && data.error) || '책상 제거 실패';
          return true;
        }
        if (physicalDesks && Array.isArray(physicalDesks.value)) {
          physicalDesks.value = physicalDesks.value.filter(d => d && d.id !== deskId);
        }
      } catch (err) {
        lastError.value = (err && err.message) || '책상 제거 중 오류 발생';
      }
      return true;
    }

    default:
      return false;
  }
}
