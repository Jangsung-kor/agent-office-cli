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
 * 저장된 전체 업무 책상 목록 읽기
 * @author Jangsung
 * @param {String} tasksFile
 * @return {Array<Object>}
 */
function readTaskDesks(tasksFile) {
  const data = readJsonSafe(tasksFile, {});
  const list = Array.isArray(data && data.desks) ? data.desks : [];
  return list.filter(d => d && typeof d.id === 'string' && d.id.trim());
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
    if (!targetKey || !desk.workspacePath) return true;
    return normalizeWsKey(desk.workspacePath) === targetKey;
  });
}

/**
 * 새 동적 업무 책상 생성 및 저장
 * @author Jangsung
 * @param {String} tasksFile
 * @param {Object} opts
 * @return {Object}
 */
function createTaskDesk(tasksFile, { title, workspacePath = '', defaultTab = 'workflow' } = {}) {
  const cleanTitle = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  if (!cleanTitle) {
    throw new Error('새 업무 이름을 입력해 주세요.');
  }

  const nowIso = new Date().toISOString();
  const id = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const desk = {
    id,
    name: cleanTitle,
    title: cleanTitle,
    role: '업무 책상',
    workspacePath: workspacePath ? path.resolve(workspacePath) : '',
    convId: null,
    defaultTab: defaultTab === 'chat' || defaultTab === 'raw' ? defaultTab : 'workflow',
    archived: false,
    archivedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  const desks = readTaskDesks(tasksFile);
  desks.push(desk);
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return desk;
}

/**
 * 업무 책상과 실행된 세션 ID(convId) 연결 저장
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @param {String} convId
 * @return {Boolean}
 */
function bindTaskDeskConvId(tasksFile, deskId, convId) {
  if (!deskId || !isValidConvId(convId)) return false;
  const desks = readTaskDesks(tasksFile);
  const target = desks.find(d => d.id === deskId && !d.archived);
  if (!target || target.convId === convId) return false;

  target.convId = convId;
  target.updatedAt = new Date().toISOString();
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return true;
}

/**
 * 업무 책상을 오피스에서 치움 처리 (archived=true)
 * @author Jangsung
 * @param {String} tasksFile
 * @param {String} deskId
 * @return {Object}
 */
function clearTaskDesk(tasksFile, deskId) {
  const cleanId = typeof deskId === 'string' ? deskId.trim() : '';
  if (!cleanId) {
    throw new Error('치울 업무 책상 ID가 필요합니다.');
  }
  const desks = readTaskDesks(tasksFile);
  const target = desks.find(d => d.id === cleanId);
  if (!target) {
    throw new Error('대상 업무 책상을 찾을 수 없습니다.');
  }

  const nowIso = new Date().toISOString();
  target.archived = true;
  target.archivedAt = nowIso;
  target.updatedAt = nowIso;
  fs.writeFileSync(tasksFile, JSON.stringify({ desks }, null, 2), 'utf8');
  return target;
}

module.exports = {
  getTasksFile,
  readTaskDesks,
  listActiveTaskDesks,
  createTaskDesk,
  bindTaskDeskConvId,
  clearTaskDesk
};
