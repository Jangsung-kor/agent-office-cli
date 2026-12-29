const fs = require('fs');
const path = require('path');
const { isValidConvId, readJsonSafe } = require('../transcript');
const {
  getTasksFile,
  readTaskDesks,
  ensureDefaultTaskDesk,
  createTaskDesk,
  bindTaskDeskShelf,
  renameTaskDesk,
  updateTaskDeskAutoInject,
  clearTaskDesk,
  createPhysicalDesk,
  renamePhysicalDesk,
  removePhysicalDesk
} = require('../taskDeskStore');

/**
 * 동적 업무 책상 생성·정리(치우기) REST 라우트 처리
 * @author Jangsung
 * @returns {Promise<boolean>} 요청을 처리했으면 true
 */
async function handleTaskDeskRoutes(req, res, urlPath, ctx) {
  const {
    PROJECT_ROOT,
    DATA_DIR,
    getActiveProvider,
    getRuntime,
    getTargetWorkspace,
    getWorkspaceRoster,
    getMappingFile,
    getSessionMetaFile,
    updateSessionMetaSafe,
    syncAbortedExplicitState,
    broadcastSseEvent,
    broadcastSnapshot,
    readRequestBody,
    sendJson
  } = ctx;

  const STATE_DIR = DATA_DIR || PROJECT_ROOT;

  // 1. 새 동적 업무 책상 추가
  if (req.method === 'POST' && urlPath === '/api/tasks/create') {
    try {
      const body = await readRequestBody(req);
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
      const desk = createTaskDesk(tasksFile, {
        title: typeof body.title === 'string' ? body.title : '',
        workspacePath: getTargetWorkspace(),
        defaultTab: body.defaultTab || 'chat'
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
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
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
        const nowIso = new Date().toISOString();
        const applyArchive = (metaMap) => {
          const prevMeta = metaMap[activeConvId] || {};
          metaMap[activeConvId] = {
            alias: typeof prevMeta.alias === 'string' && prevMeta.alias ? prevMeta.alias : existing.title,
            archived: true,
            archivedAt: nowIso,
            ...(prevMeta.agentLabel ? { agentLabel: prevMeta.agentLabel } : {}),
            updatedAt: nowIso
          };
          return true;
        };
        if (typeof updateSessionMetaSafe === 'function') {
          updateSessionMetaSafe(provider.id, applyArchive);
        } else {
          const metaFile = getSessionMetaFile(provider.id);
          const metaMap = readJsonSafe(metaFile, {});
          applyArchive(metaMap);
          fs.writeFileSync(metaFile, JSON.stringify(metaMap, null, 2), 'utf8');
        }
      }

      const cleared = clearTaskDesk(tasksFile, deskId, getTargetWorkspace());
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk: cleared, convId: activeConvId });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 3. 서재 영역(규칙·인수인계서)을 기존 책상 또는 새 책상에 배치
  if (req.method === 'POST' && urlPath === '/api/tasks/bind-shelf') {
    try {
      const body = await readRequestBody(req);
      const shelfId = typeof body.shelfId === 'string' ? body.shelfId.trim() : '';
      const deskId = typeof body.deskId === 'string' ? body.deskId.trim() : '';
      const createNewDesk = Boolean(body.createNewDesk) || !deskId;
      if (!shelfId) {
        throw new Error('배치할 서재 영역 ID가 필요합니다.');
      }

      const roster = typeof getWorkspaceRoster === 'function' ? getWorkspaceRoster() : null;
      const allShelves = (roster && Array.isArray(roster.allAgents)) ? roster.allAgents : [];
      const shelf = allShelves.find(a => a && a.id === shelfId);
      if (!shelf) {
        throw new Error('서재에서 해당 영역을 찾을 수 없습니다: ' + shelfId);
      }

      const provider = getActiveProvider();
      const runtime = getRuntime(provider.id);
      const tasksFile = getTasksFile(STATE_DIR, provider.id);

      // 트랙별 인수인계서 선택 또는 신규 HANDOVER_<트랙>.md 자동 생성 지원
      const baseWs = path.resolve(shelf.workspacePath || getTargetWorkspace());
      const rootWs = path.resolve(getTargetWorkspace());
      let resolvedHandoverPath = body.handoverPath !== undefined
        ? String(body.handoverPath || '').trim()
        : (shelf.handoverPath || '');
      let trackSuffix = '';

      const rawNewTrack = typeof body.newTrackName === 'string' ? body.newTrackName.trim() : '';
      if (rawNewTrack) {
        const cleanSlug = rawNewTrack
          .replace(/[\\/:*?"<>|]/g, '')
          .replace(/\s+/g, '_')
          .slice(0, 40);
        if (!cleanSlug) {
          throw new Error('유효한 트랙 이름을 입력해 주세요.');
        }
        let targetDir = baseWs;
        if (shelf.rulePath && !shelf.rulePath.includes('..')) {
          const absRule = path.isAbsolute(shelf.rulePath)
            ? shelf.rulePath
            : path.resolve(rootWs, shelf.rulePath);
          if (fs.existsSync(absRule)) {
            targetDir = path.dirname(absRule);
          }
        }
        fs.mkdirSync(targetDir, { recursive: true });
        const newFileName = `HANDOVER_${cleanSlug}.md`;
        const newAbsPath = path.join(targetDir, newFileName);
        if (!fs.existsSync(newAbsPath)) {
          const initDoc = [
            `# ${shelf.name || shelf.id} — ${rawNewTrack} 인수인계서`,
            '',
            `- 소속 에이전트(서재): ${shelf.name || shelf.id}`,
            `- 하위 업무 트랙: ${rawNewTrack}`,
            `- 생성일: ${new Date().toISOString().slice(0, 10)}`,
            '',
            '## 1. 목표 및 범위',
            '- (이 하위 업무 트랙에서 진행하는 핵심 과업을 기록하세요)',
            '',
            '## 2. 진행 이력 및 결정 사항',
            '-',
            '',
            '## 3. 다음 작업 (Next Steps)',
            '-',
            ''
          ].join('\n');
          fs.writeFileSync(newAbsPath, initDoc, 'utf8');
        }
        const relFromRoot = path.relative(rootWs, newAbsPath).replace(/\\/g, '/');
        resolvedHandoverPath = (!relFromRoot.startsWith('..') && !path.isAbsolute(relFromRoot))
          ? relFromRoot
          : newAbsPath;
        trackSuffix = rawNewTrack;
      } else if (resolvedHandoverPath) {
        const tm = path.basename(resolvedHandoverPath).match(/^HANDOVER_(.+)\.md$/i);
        if (tm && tm[1]) trackSuffix = tm[1];
      }

      const effectiveShelf = {
        ...shelf,
        handoverPath: resolvedHandoverPath
      };
      const defaultDeskTitle = trackSuffix
        ? `${shelf.name || shelf.id} · ${trackSuffix}`
        : (shelf.name || shelf.id);
      let desk = null;

      if (createNewDesk) {
        desk = createTaskDesk(tasksFile, {
          title: defaultDeskTitle,
          workspacePath: shelf.workspacePath || getTargetWorkspace(),
          rootWorkspacePath: getTargetWorkspace(),
          defaultTab: body.defaultTab || 'chat',
          shelf: effectiveShelf
        });
      } else {
        // 선택된 책상 ID가 워크스페이스 전환 등으로 어긋난 경우 현재 경로의 첫 활성 책상으로 보정
        const activeDesks = ensureDefaultTaskDesk(tasksFile, getTargetWorkspace());
        const resolvedDesk = activeDesks.find(d => d.id === deskId) || activeDesks[0];
        const effectiveDeskId = resolvedDesk ? resolvedDesk.id : deskId;

        // 기존 책상에 새 서재 영역을 배치할 때는 이전 세션 매핑을 해제해 새 인수인계 세션 준비
        const mappingFile = getMappingFile(provider.id);
        const mapping = readJsonSafe(mappingFile, {});
        let mappingChanged = false;
        for (const cId of Object.keys(mapping)) {
          if (mapping[cId] === effectiveDeskId) {
            delete mapping[cId];
            mappingChanged = true;
          }
        }
        if (mappingChanged) {
          fs.writeFileSync(mappingFile, JSON.stringify(mapping, null, 2), 'utf8');
        }
        runtime.finishedJobs.delete(effectiveDeskId);
        desk = bindTaskDeskShelf(tasksFile, effectiveDeskId, effectiveShelf);
      }

      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 4. 책상의 서재 자료 첫 턴 자동 주입 설정 토글
  if (req.method === 'POST' && urlPath === '/api/tasks/auto-inject') {
    try {
      const body = await readRequestBody(req);
      const deskId = typeof body.deskId === 'string' ? body.deskId.trim() : '';
      if (!deskId) {
        throw new Error('대상 책상 ID가 필요합니다.');
      }
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
      const desk = updateTaskDeskAutoInject(tasksFile, deskId, body.enabled !== false);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 5. 책상 고유 이름 변경 (캔버스 책상 명판 전용)
  if (req.method === 'POST' && urlPath === '/api/tasks/rename') {
    try {
      const body = await readRequestBody(req);
      const deskId = typeof (body.deskId || body.id) === 'string'
        ? String(body.deskId || body.id).trim()
        : '';
      const title = typeof (body.title !== undefined ? body.title : body.name) === 'string'
        ? String(body.title !== undefined ? body.title : body.name)
        : '';
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
      const desk = renameTaskDesk(tasksFile, deskId, title);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 6. 물리 책상 추가 (왼쪽 캔버스 좌석 전용, 세션 탭과 완전 분리)
  if (req.method === 'POST' && urlPath === '/api/desks/create') {
    try {
      const body = await readRequestBody(req);
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
      const desk = createPhysicalDesk(tasksFile, {
        name: typeof (body.name !== undefined ? body.name : body.title) === 'string'
          ? String(body.name !== undefined ? body.name : body.title)
          : '',
        workspacePath: getTargetWorkspace()
      });
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 7. 물리 책상 이름 변경 (왼쪽 캔버스 책상 명판 전용)
  if (req.method === 'POST' && urlPath === '/api/desks/rename') {
    try {
      const body = await readRequestBody(req);
      const deskId = typeof (body.deskId || body.id) === 'string'
        ? String(body.deskId || body.id).trim()
        : '';
      const name = typeof (body.name !== undefined ? body.name : body.title) === 'string'
        ? String(body.name !== undefined ? body.name : body.title)
        : '';
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
      const desk = renamePhysicalDesk(tasksFile, deskId, name);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 8. 물리 책상 제거 (최소 1개 유지)
  if (req.method === 'POST' && urlPath === '/api/desks/remove') {
    try {
      const body = await readRequestBody(req);
      const deskId = typeof (body.deskId || body.id) === 'string'
        ? String(body.deskId || body.id).trim()
        : '';
      const provider = getActiveProvider();
      const tasksFile = getTasksFile(STATE_DIR, provider.id);
      const desk = removePhysicalDesk(tasksFile, deskId, getTargetWorkspace());
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, providerId: provider.id, desk });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleTaskDeskRoutes };
