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
 * 프로바이더별 업무 책상·세션 탭 저장 파일 경로 반환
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
 * 세션 탭 객체의 서재 관련 필드를 기본값으로 정규화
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
    name: desk.name || desk.title || '새 세션 1',
    title: desk.title || desk.name || '새 세션 1',
    role: desk.role || '세션',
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
 * 물리 책상(왼쪽 캔버스 좌석) 객체 정규화
 * @author Jangsung
 * @param {Object} pDesk
 * @param {Number} idx
 * @return {Object}
 */
function normalizePhysicalDeskRecord(pDesk, idx = 0) {
  if (!pDesk || typeof pDesk !== 'object') return pDesk;
  const resolvedWs = pDesk.workspacePath ? path.resolve(pDesk.workspacePath) : '';
  const cleanName = (typeof pDesk.name === 'string' && pDesk.name.trim())
    ? pDesk.name.trim()
    : `책상 ${idx + 1}`;
  return {
    id: String(pDesk.id).trim(),
    name: cleanName,
    workspacePath: resolvedWs,
    createdAt: pDesk.createdAt || new Date().toISOString(),
    updatedAt: pDesk.updatedAt || new Date().toISOString()
  };
}

/**
 * 저장 파일 전체(desks + physicalDesks) 안전 읽기
 * @author Jangsung
 * @param {String} tasksFile
 * @return {Object}
 */
function readTasksStoreFile(tasksFile) {
  const data = readJsonSafe(tasksFile, {});
  const rawDesks = Array.isArray(data && data.desks) ? data.desks : [];
  const rawPhysical = Array.isArray(data && data.physicalDesks) ? data.physicalDesks : [];
  return {
    desks: rawDesks
      .filter(d => d && typeof d.id === 'string' && d.id.trim())
      .map(normalizeDeskRecord),
    physicalDesks: rawPhysical
      .filter(d => d && typeof d.id === 'string' && d.id.trim())
      .map((d, idx) => normalizePhysicalDeskRecord(d, idx))
  };
}

/**
 * 저장 파일 전체(desks + physicalDesks) 무손실 쓰기
 * @author Jangsung
 * @param {String} tasksFile
 * @param {Object} storeObj
 */
function writeTasksStoreFile(tasksFile, storeObj) {
  const payload = {
    desks: Array.isArray(storeObj.desks) ? storeObj.desks : [],
    physicalDesks: Array.isArray(storeObj.physicalDesks) ? storeObj.physicalDesks : []
  };
  fs.writeFileSync(tasksFile, JSON.stringify(payload, null, 2), 'utf8');
}

/**
 * 저장된 전체 세션 탭 목록 읽기
 * @author Jangsung
 * @param {String} tasksFile
 * @return {Array<Object>}
 */
function readTaskDesks(tasksFile) {
  return readTasksStoreFile(tasksFile).desks;
}

/**
 * 세션 탭이 특정 루트 작업 경로에 속하는지 판별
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
 * 현재 작업 경로에서 활성화된 세션 탭 목록 반환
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
 * 현재 작업 경로에 최소 1개의 기본 세션 탭이 존재하도록 보장
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} workspacePath
 * @return {Array<Object>}
 */
function ensureDefaultTaskDesk(tasksFile, workspacePath = '') {
  const active = listActiveTaskDesks(tasksFile, workspacePath);
  if (active.length > 0) return active;

  const created = createTaskDesk(tasksFile, {
    title: '새 세션 1',
    workspacePath,
    defaultTab: 'chat'
  });
  return [created];
}

/**
 * 새 세션 탭 생성 및 저장 (서재 영역 동시 배치 지원, 물리 책상과 완전 독립)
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
  const storeData = readTasksStoreFile(tasksFile);
  const desks = storeData.desks;
  const resolvedRootWs = rootWorkspacePath
    ? path.resolve(rootWorkspacePath)
    : (workspacePath ? path.resolve(workspacePath) : '');
  const activeInWs = desks.filter(d => d && !d.archived && deskBelongsToWorkspace(d, normalizeWsKey(resolvedRootWs)));

  const shelfId = shelf && typeof shelf.id === 'string' && shelf.id.trim() ? shelf.id.trim() : null;
  const shelfName = shelf && typeof shelf.name === 'string' && shelf.name.trim()
    ? shelf.name.trim()
    : (shelfId || '');
  const rawTitle = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  const cleanTitle = rawTitle || shelfName || `새 세션 ${activeInWs.length + 1}`;
  const effectiveWs = (shelf && shelf.workspacePath)
    ? path.resolve(shelf.workspacePath)
    : (workspacePath ? path.resolve(workspacePath) : resolvedRootWs);

  const nowIso = new Date().toISOString();
  const id = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const desk = normalizeDeskRecord({
    id,
    name: cleanTitle,
    title: cleanTitle,
    role: (shelf && shelf.role) ? String(shelf.role).trim() : '세션',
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
  writeTasksStoreFile(tasksFile, { ...storeData, desks });
  return desk;
}

/**
 * 기존 활성 세션 탭에 서재 영역(규칙·인수인계서)을 배치하고 새 세션 대기 상태로 전환
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {Object} shelf
 * @return {Object}
 */
function bindTaskDeskShelf(tasksFile, deskId, shelf) {
  const cleanDeskId = typeof deskId === 'string' ? deskId.trim() : '';
  if (!cleanDeskId) {
    throw new Error('서재 영역을 배치할 세션 탭 ID가 필요합니다.');
  }
  if (!shelf || typeof shelf.id !== 'string' || !shelf.id.trim()) {
    throw new Error('배치할 서재 영역 정보가 필요합니다.');
  }

  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.desks.find(d => d.id === cleanDeskId && !d.archived);
  if (!target) {
    throw new Error('대상 세션 탭을 찾을 수 없습니다.');
  }

  const shelfId = shelf.id.trim();
  const shelfName = (typeof shelf.name === 'string' && shelf.name.trim()) ? shelf.name.trim() : shelfId;
  const nowIso = new Date().toISOString();

  target.shelfId = shelfId;
  target.shelfName = shelfName;
  target.role = (typeof shelf.role === 'string' && shelf.role.trim()) ? shelf.role.trim() : '서재 작업';
  target.rulePath = typeof shelf.rulePath === 'string' ? shelf.rulePath.trim() : '';
  target.handoverPath = typeof shelf.handoverPath === 'string' ? shelf.handoverPath.trim() : '';
  if (shelf.workspacePath) {
    target.workspacePath = path.resolve(shelf.workspacePath);
  }
  target.convId = null;
  target.autoInjectContext = true;
  target.updatedAt = nowIso;

  writeTasksStoreFile(tasksFile, storeData);
  return target;
}

/**
 * 세션 탭 이름 변경 (하위 호환용 유지)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {String} newTitle
 * @return {Object}
 */
function renameTaskDesk(tasksFile, deskId, newTitle) {
  const cleanDeskId = typeof deskId === 'string' ? deskId.trim() : '';
  if (!cleanDeskId) {
    throw new Error('이름을 변경할 대상 ID가 필요합니다.');
  }
  const cleanTitle = typeof newTitle === 'string'
    ? newTitle.replace(/\s+/g, ' ').trim().slice(0, 40)
    : '';
  if (!cleanTitle) {
    throw new Error('이름을 입력해 주세요.');
  }

  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.desks.find(d => d.id === cleanDeskId && !d.archived);
  if (!target) {
    throw new Error('대상을 찾을 수 없습니다.');
  }

  target.name = cleanTitle;
  target.title = cleanTitle;
  target.updatedAt = new Date().toISOString();
  writeTasksStoreFile(tasksFile, storeData);
  return target;
}

/**
 * 세션 탭의 서재 자료 첫 턴 자동 주입 설정 변경
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {Boolean} enabled
 * @return {Object}
 */
function updateTaskDeskAutoInject(tasksFile, deskId, enabled) {
  const cleanDeskId = typeof deskId === 'string' ? deskId.trim() : '';
  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.desks.find(d => d.id === cleanDeskId && !d.archived);
  if (!target) {
    throw new Error('대상 세션 탭을 찾을 수 없습니다.');
  }
  target.autoInjectContext = Boolean(enabled);
  target.updatedAt = new Date().toISOString();
  writeTasksStoreFile(tasksFile, storeData);
  return target;
}

/**
 * 세션 탭과 실행된 세션 ID(convId) 연결 저장 또는 해제(null)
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

  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.desks.find(d => d.id === deskId && !d.archived);
  if (!target || (target.convId || null) === nextConvId) return false;

  target.convId = nextConvId;
  target.updatedAt = new Date().toISOString();
  writeTasksStoreFile(tasksFile, storeData);
  return true;
}

/**
 * 세션 탭을 오피스에서 닫기/정리 처리
 * 마지막 남은 1개 탭은 제거하지 않고 빈 기본 탭('새 세션 1')으로 초기화
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {String} workspacePath
 * @return {Object}
 */
function clearTaskDesk(tasksFile, deskId, workspacePath = '') {
  const cleanId = typeof deskId === 'string' ? deskId.trim() : '';
  if (!cleanId) {
    throw new Error('정리할 세션 탭 ID가 필요합니다.');
  }
  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.desks.find(d => d.id === cleanId);
  if (!target) {
    throw new Error('대상 세션 탭을 찾을 수 없습니다.');
  }

  const effectiveRootWs = workspacePath
    ? path.resolve(workspacePath)
    : (target.rootWorkspacePath || target.workspacePath || '');
  const rootKey = normalizeWsKey(effectiveRootWs);
  const activePeers = storeData.desks.filter(
    d => d && !d.archived && d.id !== cleanId && deskBelongsToWorkspace(d, rootKey)
  );

  const nowIso = new Date().toISOString();
  if (activePeers.length === 0) {
    target.name = '새 세션 1';
    target.title = '새 세션 1';
    target.role = '세션';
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
    writeTasksStoreFile(tasksFile, storeData);
    return { ...target, wasReset: true };
  }

  target.archived = true;
  target.archivedAt = nowIso;
  target.updatedAt = nowIso;
  writeTasksStoreFile(tasksFile, storeData);
  return { ...target, wasReset: false };
}

/**
 * 세션 ID 목록과 연결된 활성 세션 탭 일괄 정리 (마지막 탭은 세션만 해제)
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

  const storeData = readTasksStoreFile(tasksFile);
  const desks = storeData.desks;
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
    writeTasksStoreFile(tasksFile, storeData);
  }
  return clearedIds;
}

// ============================================================================
// 물리 책상 (Physical Desks: 왼쪽 2D 캔버스 전용, 세션 탭과 완전 분리)
// ============================================================================

/**
 * 현재 작업 경로의 물리 책상 목록 조회
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} workspacePath
 * @return {Array<Object>}
 */
function listPhysicalDesks(tasksFile, workspacePath = '') {
  const targetKey = normalizeWsKey(workspacePath);
  return readTasksStoreFile(tasksFile).physicalDesks.filter(pDesk => {
    if (!targetKey || !pDesk.workspacePath) return true;
    return normalizeWsKey(pDesk.workspacePath) === targetKey;
  });
}

/**
 * 현재 작업 경로에 최소 1개의 기본 물리 책상('책상 1')이 존재하도록 보장
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} workspacePath
 * @return {Array<Object>}
 */
function ensureDefaultPhysicalDesk(tasksFile, workspacePath = '') {
  const list = listPhysicalDesks(tasksFile, workspacePath);
  if (list.length > 0) return list;

  const created = createPhysicalDesk(tasksFile, {
    name: '책상 1',
    workspacePath
  });
  return [created];
}

/**
 * 새 물리 책상 추가 (세션 탭 목록에 영향 없음)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {Object} opts
 * @return {Object}
 */
function createPhysicalDesk(tasksFile, { name = '', workspacePath = '' } = {}) {
  const storeData = readTasksStoreFile(tasksFile);
  const resolvedWs = workspacePath ? path.resolve(workspacePath) : '';
  const targetKey = normalizeWsKey(resolvedWs);
  const peers = storeData.physicalDesks.filter(
    d => !targetKey || !d.workspacePath || normalizeWsKey(d.workspacePath) === targetKey
  );
  const rawName = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  const cleanName = rawName || `책상 ${peers.length + 1}`;
  const nowIso = new Date().toISOString();
  const desk = normalizePhysicalDeskRecord({
    id: `pdesk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    workspacePath: resolvedWs,
    createdAt: nowIso,
    updatedAt: nowIso
  }, peers.length);

  storeData.physicalDesks.push(desk);
  writeTasksStoreFile(tasksFile, storeData);
  return desk;
}

/**
 * 물리 책상 이름 변경 (세션 탭 이름에 영향 없음)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} physicalDeskId
 * @param {String} newName
 * @return {Object}
 */
function renamePhysicalDesk(tasksFile, physicalDeskId, newName) {
  const cleanId = typeof physicalDeskId === 'string' ? physicalDeskId.trim() : '';
  if (!cleanId) {
    throw new Error('이름을 변경할 책상 ID가 필요합니다.');
  }
  const cleanName = typeof newName === 'string'
    ? newName.replace(/\s+/g, ' ').trim().slice(0, 40)
    : '';
  if (!cleanName) {
    throw new Error('책상 이름을 입력해 주세요.');
  }

  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.physicalDesks.find(d => d.id === cleanId);
  if (!target) {
    throw new Error('대상 물리 책상을 찾을 수 없습니다.');
  }

  target.name = cleanName;
  target.updatedAt = new Date().toISOString();
  writeTasksStoreFile(tasksFile, storeData);
  return target;
}

/**
 * 물리 책상 제거 (최소 1개 유지)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} physicalDeskId
 * @param {String} workspacePath
 * @return {Object}
 */
function removePhysicalDesk(tasksFile, physicalDeskId, workspacePath = '') {
  const cleanId = typeof physicalDeskId === 'string' ? physicalDeskId.trim() : '';
  if (!cleanId) {
    throw new Error('제거할 책상 ID가 필요합니다.');
  }
  const storeData = readTasksStoreFile(tasksFile);
  const target = storeData.physicalDesks.find(d => d.id === cleanId);
  if (!target) {
    throw new Error('대상 물리 책상을 찾을 수 없습니다.');
  }
  const targetKey = normalizeWsKey(workspacePath || target.workspacePath);
  const peers = storeData.physicalDesks.filter(
    d => d.id !== cleanId && (!targetKey || !d.workspacePath || normalizeWsKey(d.workspacePath) === targetKey)
  );
  if (peers.length === 0) {
    throw new Error('최소 1개의 책상은 유지해야 합니다.');
  }
  storeData.physicalDesks = storeData.physicalDesks.filter(d => d.id !== cleanId);
  writeTasksStoreFile(tasksFile, storeData);
  return target;
}

module.exports = {
  getTasksFile,
  readTaskDesks,
  listActiveTaskDesks,
  ensureDefaultTaskDesk,
  createTaskDesk,
  bindTaskDeskShelf,
  renameTaskDesk,
  updateTaskDeskAutoInject,
  bindTaskDeskConvId,
  clearTaskDesk,
  clearTaskDesksByConvIds,
  listPhysicalDesks,
  ensureDefaultPhysicalDesk,
  createPhysicalDesk,
  renamePhysicalDesk,
  removePhysicalDesk
};
