const fs = require('fs');
const path = require('path');
const { readJsonSafe } = require('./transcript');

// 모듈이 사용자 요청으로 스캔한 로컬 이미지 폴더 허용 루트 (GET /api/file/raw 썸네일 서빙 전용)
const moduleAllowedImageRoots = new Set();

/**
 * 모듈에서 스캔한 로컬 이미지 폴더를 썸네일 서빙 허용 루트에 등록
 * @author Jangsung
 * @param {String} dirPath
 */
function registerModuleImageRoot(dirPath) {
  if (!dirPath || typeof dirPath !== 'string') return;
  try {
    const resolved = path.resolve(dirPath);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      moduleAllowedImageRoots.add(resolved);
    }
  } catch (_) {}
}

/**
 * 등록된 모듈 허용 이미지 루트 목록 반환
 * @author Jangsung
 * @return {Array<String>}
 */
function getModuleImageRoots() {
  return Array.from(moduleAllowedImageRoots);
}

/**
 * office_config.json에서 비활성화된 모듈 ID 집합 읽기
 * @author Jangsung
 * @param {String} configFile
 * @return {Set<String>}
 */
function readDisabledModulesSet(configFile) {
  const cfg = readJsonSafe(configFile, {});
  const list = Array.isArray(cfg && cfg.disabledModules) ? cfg.disabledModules : [];
  return new Set(list.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()));
}

/**
 * modules/<id>/manifest.json 동적 탐색 및 활성 상태 결합
 * @author Jangsung
 * @param {String} projectRoot
 * @param {String} configFile
 * @return {Array<Object>}
 */
function listModulesMeta(projectRoot, configFile) {
  const modulesDir = path.join(projectRoot, 'modules');
  if (!fs.existsSync(modulesDir)) return [];

  const disabledSet = readDisabledModulesSet(configFile);
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(modulesDir, { withFileTypes: true });
  } catch (_) {
    return [];
  }

  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i];
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    const modDir = path.join(modulesDir, ent.name);
    const manifestPath = path.join(modDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;

    const manifest = readJsonSafe(manifestPath, null);
    if (!manifest || typeof manifest !== 'object') continue;
    const id = typeof manifest.id === 'string' && manifest.id.trim() ? manifest.id.trim() : ent.name;
    if (!/^[a-z0-9_-]{2,60}$/i.test(id)) continue;

    const defaultEnabled = manifest.enabledByDefault !== false;
    const enabled = defaultEnabled ? !disabledSet.has(id) : false;
    const routesFile = path.join(modDir, 'server', 'routes.js');
    const skillFile = path.join(modDir, 'SKILL.md');

    out.push({
      id,
      name: String(manifest.name || id),
      description: String(manifest.description || ''),
      version: String(manifest.version || '1.0.0'),
      skillName: String(manifest.skillName || id),
      enabled,
      hasServerRoutes: fs.existsSync(routesFile),
      hasSkill: fs.existsSync(skillFile),
      dirPath: modDir
    });
  }

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/**
 * 모듈 활성/비활성 토글 저장 (office_config.json)
 * @author Jangsung
 * @param {String} projectRoot
 * @param {String} configFile
 * @param {String} moduleId
 * @param {Boolean} enabled
 * @return {Array<Object>}
 */
function toggleModuleEnabled(projectRoot, configFile, moduleId, enabled) {
  const cleanId = typeof moduleId === 'string' ? moduleId.trim() : '';
  if (!/^[a-z0-9_-]{2,60}$/i.test(cleanId)) {
    throw new Error('유효하지 않은 모듈 ID입니다.');
  }
  const existing = listModulesMeta(projectRoot, configFile);
  if (!existing.some(m => m.id === cleanId)) {
    throw new Error('설치된 모듈을 찾을 수 없습니다: ' + cleanId);
  }

  const cfg = readJsonSafe(configFile, {});
  const disabledSet = readDisabledModulesSet(configFile);
  if (enabled) {
    disabledSet.delete(cleanId);
  } else {
    disabledSet.add(cleanId);
  }
  cfg.disabledModules = Array.from(disabledSet);
  fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2), 'utf8');
  return listModulesMeta(projectRoot, configFile);
}

/**
 * 모듈 내장 SKILL.md 파일 경로 조회 (스킬 수동 설치 지원용)
 * @author Jangsung
 * @param {String} projectRoot
 * @param {String} configFile
 * @param {String} skillName
 * @return {String|null}
 */
function resolveModuleSkillFile(projectRoot, configFile, skillName) {
  const clean = typeof skillName === 'string' ? skillName.trim() : '';
  if (!clean) return null;
  const list = listModulesMeta(projectRoot, configFile);
  const matched = list.find(m => m.enabled && m.hasSkill && (m.skillName === clean || m.id === clean));
  if (!matched) return null;
  return path.join(matched.dirPath, 'SKILL.md');
}

/**
 * /api/modules/* 요청 처리 및 활성 모듈 라우트 동적 위임
 * @author Jangsung
 * @return {Promise<boolean>}
 */
async function handleModuleRoutes(req, res, urlPath, ctx) {
  const {
    PROJECT_ROOT,
    CONFIG_FILE,
    broadcastSnapshot,
    readRequestBody,
    sendJson
  } = ctx;

  if (req.method === 'GET' && urlPath === '/api/modules') {
    const modules = listModulesMeta(PROJECT_ROOT, CONFIG_FILE).map(({ dirPath, ...pub }) => pub);
    sendJson(res, 200, { ok: true, modules });
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/modules/toggle') {
    try {
      const body = await readRequestBody(req);
      const modules = toggleModuleEnabled(
        PROJECT_ROOT,
        CONFIG_FILE,
        body.moduleId || body.id,
        body.enabled !== false
      ).map(({ dirPath, ...pub }) => pub);
      if (typeof broadcastSnapshot === 'function') {
        broadcastSnapshot();
      }
      sendJson(res, 200, { ok: true, modules });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  const modMatch = urlPath.match(/^\/api\/modules\/([a-z0-9_-]+)(\/.*)?$/i);
  if (!modMatch) return false;

  const moduleId = modMatch[1];
  const subPath = modMatch[2] || '/';
  const list = listModulesMeta(PROJECT_ROOT, CONFIG_FILE);
  const target = list.find(m => m.id === moduleId);
  if (!target || !target.enabled || !target.hasServerRoutes) {
    sendJson(res, 404, { ok: false, error: `비활성화되었거나 존재하지 않는 모듈입니다: ${moduleId}` });
    return true;
  }

  try {
    const routesPath = path.join(target.dirPath, 'server', 'routes.js');
    const mod = require(routesPath);
    if (typeof mod.handleRoutes === 'function') {
      const handled = await mod.handleRoutes(req, res, subPath, {
        ...ctx,
        moduleMeta: target,
        registerModuleImageRoot
      });
      if (handled) return true;
    }
    sendJson(res, 404, { ok: false, error: `모듈 경로를 찾을 수 없습니다: ${urlPath}` });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: e.message || '모듈 라우트 실행 오류' });
  }
  return true;
}

module.exports = {
  registerModuleImageRoot,
  getModuleImageRoots,
  listModulesMeta,
  toggleModuleEnabled,
  resolveModuleSkillFile,
  handleModuleRoutes
};
