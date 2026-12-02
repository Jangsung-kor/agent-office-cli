const fs = require('fs');
const { isValidConvId, readJsonSafe } = require('../transcript');
const {
  getTasksFile,
  readTaskDesks,
  createTaskDesk,
  clearTaskDesk
} = require('../taskDeskStore');

/**
 * 동적 업무 책상 생성·정리(치우기) REST 라우트 처리
 * @author Jangsung
 * @returns {Promise<boolean>} 요청을 처리했으면 true
 */
async function handleTaskDeskRoutes(req, res, urlPath, ctx) {
  const {
    PROJECT_ROOT,
    getActiveProvider,
    getRuntime,
    getTargetWorkspace,
    getMappingFile,
    getSessionMetaFile,
    syncAbortedExplicitState,
    broadcastSseEvent,
    broadcastSnapshot,
    readRequestBody,
    sendJson
  } = ctx;

  // 1. 새 동적 업무 책상 추가
  if (req.method === 'POST' && urlPath === '/api/tasks/create') {
    try {
      const body = await readRequestBody(req);
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(PROJECT_ROOT, provider.id);
      const desk = createTaskDesk(tasksFile, {
        title: body.title,
        workspacePath: getTargetWorkspace(),
        defaultTab: body.defaultTab || 'workflow'
      });
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 2. 완료/중단된 업무 책상 치우기 (실행 중이면 STOP_PROMPT 우선 중단 후 치움)
  if (req.method === 'POST' && urlPath === '/api/tasks/clear') {
    try {
      const body = await readRequestBody(req);
      const deskId = typeof (body.deskId || body.id) === 'string'
        ? String(body.deskId || body.id).trim()
        : '';
      if (!deskId) {
        throw new Error('치울 업무 책상 ID가 필요합니다.');
      }

      const provider = getActiveProvider();
      const runtime = getRuntime(provider.id);
      const tasksFile = getTasksFile(PROJECT_ROOT, provider.id);
      const existing = readTaskDesks(tasksFile).find(d => d.id === deskId);
      if (!existing) {
        throw new Error('대상 업무 책상을 찾을 수 없습니다.');
      }

      const mappingFile = getMappingFile(provider.id);
      const mapping = readJsonSafe(mappingFile, {});
      let mappedConvId = existing.convId || null;
      for (const [cId, aId] of Object.entries(mapping)) {
        if (aId === deskId && !mappedConvId && isValidConvId(cId)) {
          mappedConvId = cId;
        }
      }

      const runningJob = runtime.runningJobs.get(deskId) || null;
      const activeConvId = (runningJob && runningJob.convId) || mappedConvId || null;

      // 작업 중인 업무 책상이라면 최우선 중단 절차 수행 후 정리
      if (runningJob) {
        provider.stopJob(
          deskId,
          runtime.runningJobs,
          runtime.finishedJobs,
          (eventName, payload) => {
            broadcastSseEvent(eventName, { ...payload, providerId: provider.id });
          },
          { convId: activeConvId, abortedSessions: runtime.abortedSessions }
        );
        syncAbortedExplicitState(provider.id, deskId);
      }
      runtime.finishedJobs.delete(deskId);

      // 수동 매핑 잔재 제거
      let mappingChanged = false;
      for (const cId of Object.keys(mapping)) {
        if (mapping[cId] === deskId) {
          delete mapping[cId];
          mappingChanged = true;
        }
      }
      if (mappingChanged) {
        fs.writeFileSync(mappingFile, JSON.stringify(mapping, null, 2), 'utf8');
      }

      // 선택 시 연결된 세션도 세션 관리함에서 보관 처리
      if (body.archiveSession && activeConvId && isValidConvId(activeConvId)) {
        const metaFile = getSessionMetaFile(provider.id);
        const metaMap = readJsonSafe(metaFile, {});
        const prevMeta = metaMap[activeConvId] || {};
        const nowIso = new Date().toISOString();
        metaMap[activeConvId] = {
          alias: typeof prevMeta.alias === 'string' && prevMeta.alias ? prevMeta.alias : existing.title,
          archived: true,
          archivedAt: nowIso,
          updatedAt: nowIso
        };
        fs.writeFileSync(metaFile, JSON.stringify(metaMap, null, 2), 'utf8');
      }

      const cleared = clearTaskDesk(tasksFile, deskId);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk: cleared, convId: activeConvId });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleTaskDeskRoutes };
