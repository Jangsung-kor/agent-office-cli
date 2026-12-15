// Vite 빌드 시 modules/*/client/index.js를 자동 탐색 (폴더 제거 시 코어 수정 없이 안전 동작)
const rawModules = import.meta.glob('../../modules/*/client/index.js', { eager: true });

const registeredClientModules = Object.values(rawModules)
  .map(mod => (mod && (mod.default || mod)) || null)
  .filter(mod => mod && typeof mod.id === 'string' && mod.template && mod.template.id);

/**
 * 빌드에 포함된 전체 클라이언트 모듈 목록 반환
 * @author Jangsung
 * @return {Array<Object>}
 */
export function listClientModules() {
  return registeredClientModules;
}

/**
 * 서버 모듈 활성 상태(snap.modules)와 결합해 현재 활성화된 클라이언트 모듈만 반환
 * @author Jangsung
 * @param {Array<Object>} serverModules
 * @return {Array<Object>}
 */
export function getEnabledClientModules(serverModules = []) {
  const statusMap = new Map();
  if (Array.isArray(serverModules)) {
    for (let i = 0; i < serverModules.length; i++) {
      const m = serverModules[i];
      if (m && m.id) statusMap.set(m.id, Boolean(m.enabled));
    }
  }
  return registeredClientModules.filter(mod => {
    if (!statusMap.has(mod.id)) return true;
    return statusMap.get(mod.id) === true;
  });
}

/**
 * 템플릿 ID로 활성화된 클라이언트 모듈 조회
 * @author Jangsung
 * @param {String} templateId
 * @param {Array<Object>} serverModules
 * @return {Object|null}
 */
export function findEnabledModuleByTemplateId(templateId, serverModules = []) {
  if (!templateId) return null;
  const enabled = getEnabledClientModules(serverModules);
  return enabled.find(m => m.template && m.template.id === templateId) || null;
}
