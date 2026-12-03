const fs = require('fs');
const path = require('path');
const { readJsonSafe, isValidConvId } = require('./transcript');

/**
 * 경로 비교용 정규화 키 반환
 * @author Jangsung
 * @param {String} targetPath
 * @return {String}
 */
function normalizeWsKey(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  try {
    const resolved = path.resolve(targetPath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  } catch (_) {
    return '';
  }
}

/**
 * 프로바이더별 업무 책상 저장 파일 경로 반환
 * @author Jangsung
 * @param {String} projectRoot
 * @param {String} providerId
 * @return {String}
 */
function getTasksFile(projectRoot, providerId = 'antigravity') {
  const filename = providerId === 'antigravity' ? 'office_tasks.json' : `office_tasks.${providerId}.json`;
  return path.join(projectRoot, filename);
}

/**
 * 책상 객체의 서재 관련 필드를 기본값으로 정규화
 * @author Jangsung
 * @param {Object} desk
 * @return {Object}
 */
function normalizeDeskRecord(desk) {
  if (!desk || typeof desk !== 'object') return desk;
  const resolvedWs = desk.workspacePath ? path.resolve(desk.workspacePath) : '';
  const rootWs = desk.rootWorkspacePath ? path.resolve(desk.rootWorkspacePath) : resolvedWs;
  return {
    ...desk,
    name: desk.name || desk.title || '책상 1',
    title: desk.title || desk.name || '책상 1',
    role: desk.role || '공유 책상',
    workspacePath: resolvedWs,
    rootWorkspacePath: rootWs,
    convId: desk.convId || null,
    shelfId: typeof desk.shelfId === 'string' && desk.shelfId.trim() ? desk.shelfId.trim() : null,
    shelfName: typeof desk.shelfName === 'string' ? desk.shelfName.trim() : '',
    rulePath: typeof desk.rulePath === 'string' ? desk.rulePath.trim() : '',
    handoverPath: typeof desk.handoverPath === 'string' ? desk.handoverPath.trim() : '',
    autoInjectContext: desk.autoInjectContext !== false,
    defaultTab: desk.defaultTab === 'workflow' || desk.defaultTab === 'raw' ? desk.defaultTab : 'chat',
    archived: Boolean(desk.archived)
  };
}

/**
 * 저장된 전체 업무 책상 목록 읽기
 * @author Jangsung
 * @param {String} tasksFile
 * @return {Array<Object>}
 */
function readTaskDesks(tasksFile) {
  const data = readJsonSafe(tasksFile, {});
  const list = Array.isArray(data && data.desks) ? data.desks : [];
  return list
    .filter(d => d && typeof d.id === 'string' && d.id.trim())
    .map(normalizeDeskRecord);
}

/**
 * 책상 목록이 특정 루트 작업 경로에 속하는지 판별
 * (서재 배치로 하위 프로젝트 workspacePath가 바뀐 경우에도 rootWorkspacePath로 소속 유지)
 * @author Jangsung
 * @param {Object} desk
 * @param {String} targetKey
 * @return {Boolean}
 */
function deskBelongsToWorkspace(desk, targetKey) {
  if (!targetKey) return true;
  const rootKey = normalizeWsKey(desk.rootWorkspacePath || desk.workspacePath);
  const wsKey = normalizeWsKey(desk.workspacePath);
  if (!rootKey && !wsKey) return true;
  return rootKey === targetKey || wsKey === targetKey;
}

/**
 * 현재 작업 경로에서 활성화된(치워지지 않은) 업무 책상 목록 반환
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} workspacePath
 * @return {Array<Object>}
 */
function listActiveTaskDesks(tasksFile, workspacePath = '') {
  const targetKey = normalizeWsKey(workspacePath);
  return readTaskDesks(tasksFile).filter(desk => {
    if (desk.archived) return false;
    return deskBelongsToWorkspace(desk, targetKey);
  });
}

/**
 * 현재 작업 경로에 최소 1개의 기본 공유 책상이 존재하도록 보장
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} workspacePath
 * @return {Array<Object>}
 */
function ensureDefaultTaskDesk(tasksFile, workspacePath = '') {
  const active = listActiveTaskDesks(tasksFile, workspacePath);
  if (active.length > 0) return active;

  const created = createTaskDesk(tasksFile, {
    title: '책상 1',
    workspacePath,
    defaultTab: 'chat'
  });
  return [created];
}

/**
 * 새 동적 업무 책상 생성 및 저장 (서재 영역 동시 배치 지원)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {Object} opts
 * @return {Object}
 */
function createTaskDesk(tasksFile, {
  title = '',
  workspacePath = '',
  rootWorkspacePath = '',
  defaultTab = 'chat',
  shelf = null
} = {}) {
  const desks = readTaskDesks(tasksFile);
  const resolvedRootWs = rootWorkspacePath
    ? path.resolve(rootWorkspacePath)
    : (workspacePath ? path.resolve(workspacePath) : '');
  const activeInWs = desks.filter(d => d && !d.archived && deskBelongsToWorkspace(d, normalizeWsKey(resolvedRootWs)));

  const shelfId = shelf && typeof shelf.id === 'string' && shelf.id.trim() ? shelf.id.trim() : null;
  const shelfName = shelf && typeof shelf.name === 'string' && shelf.name.trim()
    ? shelf.name.trim()
    : (shelfId || '');
  const rawTitle = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  const cleanTitle = rawTitle || shelfName || `책상 ${activeInWs.length + 1}`;
  const effectiveWs = (shelf && shelf.workspacePath)
    ? path.resolve(shelf.workspacePath)
    : (workspacePath ? path.resolve(workspacePath) : resolvedRootWs);

  const nowIso = new Date().toISOString();
  const id = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const desk = normalizeDeskRecord({
    id,
    name: cleanTitle,
    title: cleanTitle,
    role: (shelf && shelf.role) ? String(shelf.role).trim() : '공유 책상',
    workspacePath: effectiveWs,
    rootWorkspacePath: resolvedRootWs || effectiveWs,
    convId: null,
    shelfId,
    shelfName,
    rulePath: (shelf && typeof shelf.rulePath === 'string') ? shelf.rulePath.trim() : '',
    handoverPath: (shelf && typeof shelf.handoverPath === 'string') ? shelf.handoverPath.trim() : '',
    autoInjectContext: true,
    defaultTab: defaultTab === 'workflow' || defaultTab === 'raw' ? defaultTab : 'chat',
    archived: false,
    archivedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  });

  desks.push(desk);
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return desk;
}

/**
 * 기존 활성 책상에 서재 영역(규칙·인수인계서)을 배치하고 새 세션 대기 상태로 전환
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {Object} shelf
 * @return {Object}
 */
function bindTaskDeskShelf(tasksFile, deskId, shelf) {
  const cleanDeskId = typeof deskId === 'string' ? deskId.trim() : '';
  if (!cleanDeskId) {
    throw new Error('서재 영역을 배치할 책상 ID가 필요합니다.');
  }
  if (!shelf || typeof shelf.id !== 'string' || !shelf.id.trim()) {
    throw new Error('배치할 서재 영역 정보가 필요합니다.');
  }

  const desks = readTaskDesks(tasksFile);
  const target = desks.find(d => d.id === cleanDeskId && !d.archived);
  if (!target) {
    throw new Error('대상 책상을 찾을 수 없습니다.');
  }

  const shelfId = shelf.id.trim();
  const shelfName = (typeof shelf.name === 'string' && shelf.name.trim()) ? shelf.name.trim() : shelfId;
  const nowIso = new Date().toISOString();

  target.shelfId = shelfId;
  target.shelfName = shelfName;
  target.name = shelfName;
  target.title = shelfName;
  target.role = (typeof shelf.role === 'string' && shelf.role.trim()) ? shelf.role.trim() : '서재 작업';
  target.rulePath = typeof shelf.rulePath === 'string' ? shelf.rulePath.trim() : '';
  target.handoverPath = typeof shelf.handoverPath === 'string' ? shelf.handoverPath.trim() : '';
  if (shelf.workspacePath) {
    target.workspacePath = path.resolve(shelf.workspacePath);
  }
  target.convId = null;
  target.autoInjectContext = true;
  target.updatedAt = nowIso;

  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return target;
}

/**
 * 책상의 서재 자료 첫 턴 자동 주입 설정 변경
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {Boolean} enabled
 * @return {Object}
 */
function updateTaskDeskAutoInject(tasksFile, deskId, enabled) {
  const cleanDeskId = typeof deskId === 'string' ? deskId.trim() : '';
  const desks = readTaskDesks(tasksFile);
  const target = desks.find(d => d.id === cleanDeskId && !d.archived);
  if (!target) {
    throw new Error('대상 책상을 찾을 수 없습니다.');
  }
  target.autoInjectContext = Boolean(enabled);
  target.updatedAt = new Date().toISOString();
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return target;
}

/**
 * 업무 책상과 실행된 세션 ID(convId) 연결 저장 또는 해제(null)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {String|null} convId
 * @return {Boolean}
 */
function bindTaskDeskConvId(tasksFile, deskId, convId) {
  if (!deskId) return false;
  const nextConvId = convId ? String(convId).trim() : null;
  if (nextConvId && !isValidConvId(nextConvId)) return false;

  const desks = readTaskDesks(tasksFile);
  const target = desks.find(d => d.id === deskId && !d.archived);
  if (!target || (target.convId || null) === nextConvId) return false;

  target.convId = nextConvId;
  target.updatedAt = new Date().toISOString();
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return true;
}

/**
 * 업무 책상을 오피스에서 치움 처리
 * 마지막 남은 1개 책상은 제거하지 않고 빈 기본 책상('책상 1')으로 초기화
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {String} workspacePath
 * @return {Object}
 */
function clearTaskDesk(tasksFile, deskId, workspacePath = '') {
  const cleanId = typeof deskId === 'string' ? deskId.trim() : '';
  if (!cleanId) {
    throw new Error('치울 업무 책상 ID가 필요합니다.');
  }
  const desks = readTaskDesks(tasksFile);
  const target = desks.find(d => d.id === cleanId);
  if (!target) {
    throw new Error('대상 업무 책상을 찾을 수 없습니다.');
  }

  const effectiveRootWs = workspacePath
    ? path.resolve(workspacePath)
    : (target.rootWorkspacePath || target.workspacePath || '');
  const rootKey = normalizeWsKey(effectiveRootWs);
  const activePeers = desks.filter(d => d && !d.archived && d.id !== cleanId && deskBelongsToWorkspace(d, rootKey));

  const nowIso = new Date().toISOString();
  if (activePeers.length === 0) {
    target.name = '책상 1';
    target.title = '책상 1';
    target.role = '공유 책상';
    target.workspacePath = effectiveRootWs;
    target.rootWorkspacePath = effectiveRootWs;
    target.convId = null;
    target.shelfId = null;
    target.shelfName = '';
    target.rulePath = '';
    target.handoverPath = '';
    target.autoInjectContext = true;
    target.archived = false;
    target.archivedAt = null;
    target.updatedAt = nowIso;
    fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
    return { ...target, wasReset: true };
  }

  target.archived = true;
  target.archivedAt = nowIso;
  target.updatedAt = nowIso;
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return { ...target, wasReset: false };
}

/**
 * 세션 ID 목록과 연결된 활성 업무 책상 일괄 정리 (마지막 책상은 세션만 해제)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {Array<String>} convIds
 * @return {Array<String>}
 */
function clearTaskDesksByConvIds(tasksFile, convIds = []) {
  const idSet = new Set(
    (Array.isArray(convIds) ? convIds : [])
      .map(id => (typeof id === 'string' ? id.trim() : ''))
      .filter(Boolean)
  );
  if (idSet.size === 0) return [];

  const desks = readTaskDesks(tasksFile);
  const nowIso = new Date().toISOString();
  const clearedIds = [];
  for (let i = 0; i < desks.length; i++) {
    const desk = desks[i];
    if (!desk || desk.archived || !desk.convId || !idSet.has(desk.convId)) continue;
    const rootKey = normalizeWsKey(desk.rootWorkspacePath || desk.workspacePath);
    const activePeers = desks.filter(d => d && !d.archived && d.id !== desk.id && deskBelongsToWorkspace(d, rootKey));
    if (activePeers.length === 0) {
      desk.convId = null;
      desk.updatedAt = nowIso;
    } else {
      desk.archived = true;
      desk.archivedAt = nowIso;
      desk.updatedAt = nowIso;
    }
    clearedIds.push(desk.id);
  }
  if (clearedIds.length > 0) {
    fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  }
  return clearedIds;
}

module.exports = {
  getTasksFile,
  readTaskDesks,
  listActiveTaskDesks,
  ensureDefaultTaskDesk,
  createTaskDesk,
  bindTaskDeskShelf,
  updateTaskDeskAutoInject,
  bindTaskDeskConvId,
  clearTaskDesk,
  clearTaskDesksByConvIds
};
