const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { readJsonSafe, normalizeFsPathKey, readCliHistoryIndex } = require('./transcript');
const { resolveAgyBin } = require('./agyRunner');

const DEFAULT_RULES_DIR = '.agents/rules';

const CANDIDATE_RULES_DIRS = [
  '.agents/rules',
  '.agent/rules',
  '.gemini/rules',
  'Rules/Personal',
  'rules',
  'Rules'
];

const ROOT_INSTRUCTION_FILES = ['AGENTS.md', 'GEMINI.md', 'HANDOVER.md'];

const IGNORED_SUBDIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-ssr',
  '.vite',
  '.vscode',
  '.idea',
  'handovers',
  'tmp',
  'temp'
]);

const IGNORED_AGENT_IDS = new Set([
  'skills',
  'skill',
  'rules',
  'rule',
  'plugins',
  'plugin',
  'workflows',
  'workflow',
  'node_modules',
  'dist',
  'docs',
  'scripts',
  'handovers',
  'common',
  'shared',
  'temp',
  'tmp'
]);

const PRESET_AGENTS = [
  {
    id: 'Master',
    name: 'Master',
    role: '팀 총괄 / PM',
    source: 'preset',
    isLead: true,
    domainPath: `${DEFAULT_RULES_DIR}/Master/RULE.md`
  }
];

let cliAgentsCache = { fetchedAt: 0, list: [] };

/**
 * 작업 경로를 OS 대소문자 구분에 무관한 정규화 키로 변환
 * @author Jangsung
 * @param {String} workspacePath
 * @return {String}
 */
function normalizeWorkspaceKey(workspacePath) {
  const resolved = path.resolve(String(workspacePath || '.'));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 규칙 하위 디렉터리 상대 경로 검증 및 정규화 (Path Traversal 차단)
 * @author Jangsung
 * @param {String} rawDir
 * @return {String}
 */
function sanitizeRulesDir(rawDir) {
  const clean = typeof rawDir === 'string' ? rawDir.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
  if (!clean || clean.includes('..') || /^[a-zA-Z]:/.test(clean)) {
    return DEFAULT_RULES_DIR;
  }
  return clean;
}

/**
 * 에이전트 ID 형식 검증
 * @author Jangsung
 * @param {String} id
 * @return {Boolean}
 */
function isValidAgentId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{2,40}$/.test(id);
}

/**
 * 폴더/파일명을 유효한 에이전트 ID([a-zA-Z0-9_-]{2,40})로 변환
 * @author Jangsung
 * @param {String} rawName
 * @return {String}
 */
function toValidAgentId(rawName) {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (isValidAgentId(cleaned)) return cleaned;
  let hash = 0;
  const s = String(rawName || '');
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  return `proj_${Math.abs(hash).toString(36).slice(0, 8)}`;
}

/**
 * 예시 프롬프트 입력(배열 또는 줄바꿈 문자열)을 최대 5개의 정제된 문자열 배열로 정규화
 * @author Jangsung
 * @param {*} raw
 * @return {Array<String>}
 */
function normalizeQuickPrompts(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    list = raw.split(/\r?\n/);
  }
  const out = [];
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const clean = String(list[i] || '')
      .replace(/^[-*•]\s+|^\d+[.)]\s+/, '')
      .replace(/^["'`]+|["'`]+$/g, '')
      .trim()
      .slice(0, 140);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 5) break;
  }
  return out;
}

/**
 * 마크다운 규칙 문서에서 에이전트 표시명(name), 역할(role), 자주 쓰는 작업(quickPrompts), 핵심 지침(instructions) 추출
 * @author Jangsung
 * @param {String} ruleFilePath
 * @param {String} fallbackId
 * @return {Object}
 */
function extractAgentMetaFromRuleFile(ruleFilePath, fallbackId) {
  const defaultRole = fallbackId === 'Master' ? '팀 총괄 / PM' : '실무 에이전트';
  const result = {
    name: fallbackId,
    role: defaultRole,
    quickPrompts: [],
    instructions: []
  };
  try {
    const fd = fs.openSync(ruleFilePath, 'r');
    let text = '';
    try {
      const buf = Buffer.alloc(4096);
      const bytes = fs.readSync(fd, buf, 0, 4096, 0);
      text = buf.slice(0, bytes).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
    const lines = text.split(/\r?\n/);
    let section = '';
    let foundExplicitRole = false;
    let foundHeadingRole = '';
    let foundFirstText = '';

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;

      if (/^##\s+/.test(trimmed)) {
        const secTitle = trimmed.replace(/^##\s+/, '').trim();
        if (/자주\s*쓰는\s*작업|예시\s*프롬프트|quick\s*prompts?/i.test(secTitle)) {
          section = 'quick';
        } else if (/핵심\s*업무\s*지침|지침|instructions?/i.test(secTitle)) {
          section = 'instructions';
        } else {
          section = 'other';
        }
        continue;
      }

      if (trimmed.startsWith('#') && !foundHeadingRole) {
        const title = trimmed.replace(/^#+\s*/, '').trim();
        if (title && title.toLowerCase() !== String(fallbackId || '').toLowerCase()) {
          const dashMatch = title.match(/^([a-zA-Z0-9_-]+)\s*-\s*(.+)$/);
          if (dashMatch && dashMatch[1].toLowerCase() === String(fallbackId || '').toLowerCase()) {
            foundHeadingRole = dashMatch[2].trim().slice(0, 48);
          } else {
            foundHeadingRole = title.slice(0, 48);
          }
        }
        continue;
      }

      const nameMatch = trimmed.match(/^[-*]\s*(?:이름|표시명)\s*:\s*(.+)$/i);
      if (nameMatch && nameMatch[1].trim()) {
        result.name = nameMatch[1].trim().slice(0, 40);
        continue;
      }

      const roleMatch = trimmed.match(/^[-*]\s*역할\s*:\s*(.+)$/i);
      if (roleMatch && roleMatch[1].trim()) {
        result.role = roleMatch[1].trim().slice(0, 60);
        foundExplicitRole = true;
        continue;
      }

      if (section === 'quick') {
        if (/^([-*•]|\d+[.)])\s+/.test(trimmed)) {
          const item = trimmed
            .replace(/^([-*•]|\d+[.)])\s+/, '')
            .replace(/^["'`]+|["'`]+$/g, '')
            .trim()
            .slice(0, 140);
          if (item && result.quickPrompts.length < 5 && !result.quickPrompts.includes(item)) {
            result.quickPrompts.push(item);
          }
        }
        continue;
      }

      if (section === 'instructions') {
        result.instructions.push(trimmed);
        continue;
      }

      if (!foundFirstText && !/^[-*>]+$/.test(trimmed)) {
        foundFirstText = trimmed.replace(/^#+\s*/, '').slice(0, 48);
      }
    }

    if (!foundExplicitRole) {
      if (foundHeadingRole) result.role = foundHeadingRole;
      else if (foundFirstText) result.role = foundFirstText;
    }
  } catch (_) {}
  return result;
}

/**
 * 마크다운 문서 앞부분에서 에이전트/프로젝트 역할 요약 추출
 * @author Jangsung
 * @param {String} ruleFilePath
 * @param {String} fallbackId
 * @return {String}
 */
function extractRoleFromRuleFile(ruleFilePath, fallbackId) {
  return extractAgentMetaFromRuleFile(ruleFilePath, fallbackId).role;
}

/**
 * agy agents CLI 출력에서 전역 에이전트 목록 조회 (30초 캐시)
 * @author Jangsung
 * @param {Boolean} forceRefresh
 * @return {Promise<Array<Object>>}
 */
function fetchCliAgents(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && now - cliAgentsCache.fetchedAt < 30 * 1000) {
    return Promise.resolve(cliAgentsCache.list);
  }

  return new Promise(resolve => {
    execFile(resolveAgyBin(), ['agents'], { timeout: 6000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) {
        cliAgentsCache = { fetchedAt: Date.now(), list: cliAgentsCache.list };
        resolve(cliAgentsCache.list);
        return;
      }
      const parsed = [];
      const lines = stdout.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || /^Fetching/i.test(line) || /^No agents/i.test(line)) continue;
        const parts = line.split(/\t+|\s{2,}/);
        const id = (parts[0] || '').trim();
        if (!isValidAgentId(id)) continue;
        parsed.push({
          id,
          name: id,
          role: (parts[1] || 'CLI 전역 에이전트').trim().slice(0, 48),
          source: 'cli',
          isLead: id.toLowerCase() === 'master',
          domainPath: 'agy agents'
        });
      }
      cliAgentsCache = { fetchedAt: Date.now(), list: parsed };
      resolve(parsed);
    });
  });
}

/**
 * 대상 작업 경로에서 존재하는 규칙 디렉터리를 자동 탐색
 * @author Jangsung
 * @param {String} targetWorkspace
 * @param {Boolean} strict
 * @return {String|null}
 */
function autoDetectRulesDir(targetWorkspace, strict = false) {
  if (!targetWorkspace || typeof targetWorkspace !== 'string') return strict ? null : DEFAULT_RULES_DIR;
  let firstExistingDir = null;
  for (const candidate of CANDIDATE_RULES_DIRS) {
    const full = path.join(targetWorkspace, candidate);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
        if (!firstExistingDir) firstExistingDir = candidate;
        if (scanWorkspaceAgents(targetWorkspace, candidate).length > 0) {
          return candidate;
        }
      }
    } catch (_) {}
  }
  if (firstExistingDir) return firstExistingDir;
  return strict ? null : DEFAULT_RULES_DIR;
}

/**
 * 프로젝트 루트의 대표 지침 파일(AGENTS.md / GEMINI.md) 탐색
 * @author Jangsung
 * @param {String} projectDir
 * @return {String|null}
 */
function findRootInstructionFile(projectDir) {
  for (const fileName of ROOT_INSTRUCTION_FILES) {
    const abs = path.join(projectDir, fileName);
    try {
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        return fileName;
      }
    } catch (_) {}
  }
  return null;
}

/**
 * 대상 경로가 단일 프로젝트 루트인지(또는 다중 프로젝트 상위 폴더인지) 판별
 * @author Jangsung
 * @param {String} dirPath
 * @param {Object} historyIndex
 * @return {Boolean}
 */
function isSingleProjectRoot(dirPath, historyIndex) {
  const markers = ['.git', 'package.json'];
  for (const m of markers) {
    if (fs.existsSync(path.join(dirPath, m))) return true;
  }
  if (autoDetectRulesDir(dirPath, true)) return true;
  if (findRootInstructionFile(dirPath)) return true;
  const wsKey = normalizeFsPathKey(dirPath);
  if (historyIndex && historyIndex.byWorkspace && historyIndex.byWorkspace.has(wsKey)) return true;
  return false;
}

/**
 * 대상 프로젝트의 규칙 디렉터리(<targetWorkspace>/<rulesDir>/*) 스캔
 * 디렉터리 형태(<id>/RULE.md) 및 단일 마크다운 파일(<id>.md) 모두 지원
 * @author Jangsung
 * @param {String} targetWorkspace
 * @param {String} rulesDir
 * @return {Array<Object>}
 */
function scanWorkspaceAgents(targetWorkspace, rulesDir) {
  const safeRulesDir = sanitizeRulesDir(rulesDir);
  const absRulesDir = path.join(targetWorkspace, safeRulesDir);
  if (!fs.existsSync(absRulesDir)) return [];

  const resolvedWs = path.resolve(targetWorkspace);
  const wsKey = normalizeWorkspaceKey(resolvedWs);
  const result = [];
  let entries = [];
  try {
    entries = fs.readdirSync(absRulesDir, { withFileTypes: true });
  } catch (_) {
    return [];
  }

  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i];
    if (ent.isDirectory()) {
      if (!isValidAgentId(ent.name) || IGNORED_AGENT_IDS.has(ent.name.toLowerCase())) continue;
      const ruleFile = path.join(absRulesDir, ent.name, 'RULE.md');
      const relRulePath = `${safeRulesDir}/${ent.name}/RULE.md`;
      const hasRule = fs.existsSync(ruleFile);
      if (!hasRule) continue; // 실제 규칙(RULE.md)이 있는 유효한 에이전트 폴더만 등록
      const meta = extractAgentMetaFromRuleFile(ruleFile, ent.name);
      result.push({
        id: ent.name,
        ruleAgentId: ent.name,
        rulesDir: safeRulesDir,
        name: meta.name || ent.name,
        role: meta.role,
        quickPrompts: meta.quickPrompts,
        source: 'workspace',
        isLead: ent.name.toLowerCase() === 'master',
        domainPath: relRulePath,
        hasRuleFile: true,
        workspacePath: resolvedWs,
        workspaceKey: wsKey
      });
    } else if (ent.isFile() && ent.name.endsWith('.md')) {
      const baseName = ent.name.replace(/\.md$/i, '');
      if (!isValidAgentId(baseName) || IGNORED_AGENT_IDS.has(baseName.toLowerCase()) || /^(readme|handover(\.draft)?)$/i.test(baseName)) continue;
      const ruleFile = path.join(absRulesDir, ent.name);
      const relRulePath = `${safeRulesDir}/${ent.name}`;
      const meta = extractAgentMetaFromRuleFile(ruleFile, baseName);
      result.push({
        id: baseName,
        ruleAgentId: baseName,
        rulesDir: safeRulesDir,
        name: meta.name || baseName,
        role: meta.role,
        quickPrompts: meta.quickPrompts,
        source: 'workspace',
        isLead: baseName.toLowerCase() === 'master',
        domainPath: relRulePath,
        hasRuleFile: true,
        workspacePath: resolvedWs,
        workspaceKey: wsKey
      });
    }
  }

  // Master를 항상 목록 최상단에 정렬
  result.sort((a, b) => {
    if (a.isLead !== b.isLead) return a.isLead ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  return result;
}

/**
 * 프로젝트 단위의 대표 에이전트 메타 생성 (규칙 파일 / AGENTS.md / HANDOVER.md / CLI 이력 기반)
 * @author Jangsung
 * @param {String} projectDir
 * @param {Object} opts
 * @return {Object}
 */
function buildProjectAgentEntry(projectDir, { ruleAgent, rootDoc, wsHistory, relPrefix, usedIds }) {
  const resolvedDir = path.resolve(projectDir);
  const wsKey = normalizeWorkspaceKey(resolvedDir);
  const folderName = path.basename(resolvedDir);
  const prefix = relPrefix ? `${relPrefix}/` : '';

  let id = toValidAgentId(folderName);
  if (usedIds && usedIds.has(id)) {
    id = toValidAgentId(relPrefix || `${folderName}-${wsHistory ? wsHistory.convIds.length : 'p'}`);
  }
  if (usedIds && usedIds.has(id)) {
    let suffix = 2;
    while (usedIds.has(`${id}_${suffix}`)) suffix += 1;
    id = `${id}_${suffix}`.slice(0, 40);
  }
  if (usedIds) usedIds.add(id);

  let role = '';
  if (ruleAgent && ruleAgent.role && ruleAgent.role !== '실무 에이전트') {
    role = ruleAgent.role;
  } else if (rootDoc) {
    role = extractRoleFromRuleFile(path.join(resolvedDir, rootDoc), folderName);
  } else {
    const docCandidates = ['HANDOVER.md', 'README.md'];
    for (const docName of docCandidates) {
      const docPath = path.join(resolvedDir, docName);
      if (fs.existsSync(docPath)) {
        role = extractRoleFromRuleFile(docPath, folderName);
        break;
      }
    }
  }
  if (!role || role === '실무 에이전트') {
    role = (wsHistory && wsHistory.lastPrompt)
      ? wsHistory.lastPrompt.slice(0, 48)
      : 'Antigravity CLI 프로젝트';
  }

  const hasRuleSource = Boolean(ruleAgent || rootDoc);
  const domainPath = ruleAgent
    ? `${prefix}${ruleAgent.domainPath}`
    : (rootDoc
        ? `${prefix}${rootDoc}`
        : `${relPrefix || folderName} (CLI 세션 ${wsHistory ? wsHistory.convIds.length : 0}건)`);

  return {
    id,
    name: relPrefix || folderName,
    role,
    source: hasRuleSource ? 'workspace' : 'cli',
    isLead: false,
    domainPath,
    rulesDir: ruleAgent && ruleAgent.rulesDir ? ruleAgent.rulesDir : null,
    ruleAgentId: ruleAgent && (ruleAgent.ruleAgentId || ruleAgent.id) ? (ruleAgent.ruleAgentId || ruleAgent.id) : null,
    hasRuleFile: hasRuleSource,
    workspacePath: resolvedDir,
    workspaceKey: wsKey,
    defaultConvId: wsHistory && wsHistory.convIds && wsHistory.convIds[0] ? wsHistory.convIds[0] : null
  };
}

/**
 * 단일 프로젝트 경로 스캔 (규칙 디렉터리 -> AGENTS.md/GEMINI.md -> CLI 세션 이력 순)
 * @author Jangsung
 * @param {String} projectDir
 * @param {String|null} explicitRulesDir
 * @param {Object} historyIndex
 * @return {Array<Object>}
 */
function scanSingleProjectAgents(projectDir, explicitRulesDir, historyIndex) {
  const detectedRulesDir = explicitRulesDir || autoDetectRulesDir(projectDir, true);
  if (detectedRulesDir) {
    const ruleAgents = scanWorkspaceAgents(projectDir, detectedRulesDir);
    if (ruleAgents.length > 0) return ruleAgents;
  }

  const rootDoc = findRootInstructionFile(projectDir);
  const wsKey = normalizeWorkspaceKey(projectDir);
  const wsHistory = historyIndex && historyIndex.byWorkspace ? historyIndex.byWorkspace.get(wsKey) : null;
  if (rootDoc || (wsHistory && wsHistory.convIds && wsHistory.convIds.length > 0)) {
    return [
      buildProjectAgentEntry(projectDir, {
        ruleAgent: null,
        rootDoc,
        wsHistory,
        relPrefix: '',
        usedIds: new Set()
      })
    ];
  }
  return [];
}

/**
 * 다중 프로젝트 상위 폴더(<targetWorkspace>/*)에서 Antigravity CLI 프로젝트 및 규칙 에이전트 탐색
 * @author Jangsung
 * @param {String} parentWorkspace
 * @param {Object} historyIndex
 * @return {Array<Object>}
 */
function scanChildProjectAgents(parentWorkspace, historyIndex) {
  const resolvedParent = path.resolve(parentWorkspace);
  const parentKey = normalizeWorkspaceKey(resolvedParent);
  const candidateMap = new Map();

  let entries = [];
  try {
    entries = fs.readdirSync(resolvedParent, { withFileTypes: true });
  } catch (_) {
    entries = [];
  }

  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i];
    if (!ent.isDirectory()) continue;
    if (ent.name.startsWith('.') || IGNORED_SUBDIRS.has(ent.name.toLowerCase())) continue;
    const subPath = path.join(resolvedParent, ent.name);
    candidateMap.set(normalizeWorkspaceKey(subPath), subPath);
  }

  // history.jsonl에 기록된 하위 워크스페이스(중첩 폴더 포함)도 후보에 추가
  if (historyIndex && historyIndex.byWorkspace) {
    const prefix = parentKey.endsWith(path.sep) ? parentKey : `${parentKey}${path.sep}`;
    for (const [wsKey, wsEntry] of historyIndex.byWorkspace.entries()) {
      if (wsKey.startsWith(prefix) && fs.existsSync(wsEntry.workspacePath)) {
        if (!candidateMap.has(wsKey)) {
          candidateMap.set(wsKey, wsEntry.workspacePath);
        }
      }
    }
  }

  const result = [];
  const usedIds = new Set();
  const sortedDirs = Array.from(candidateMap.entries()).sort((a, b) => a[1].localeCompare(b[1]));

  for (const [subKey, subPath] of sortedDirs) {
    const relPrefix = path.relative(resolvedParent, subPath).replace(/\\/g, '/');
    const subRulesDir = autoDetectRulesDir(subPath, true);
    const ruleAgents = subRulesDir ? scanWorkspaceAgents(subPath, subRulesDir) : [];

    if (ruleAgents.length >= 2) {
      const folderId = toValidAgentId(path.basename(subPath));
      for (const ag of ruleAgents) {
        let nextId = ag.id;
        if (usedIds.has(nextId)) {
          nextId = toValidAgentId(`${folderId}_${ag.id}`);
        }
        usedIds.add(nextId);
        result.push({
          ...ag,
          id: nextId,
          ruleAgentId: ag.ruleAgentId || ag.id,
          rulesDir: ag.rulesDir || subRulesDir,
          name: `${relPrefix}/${ag.name}`,
          domainPath: `${relPrefix}/${ag.domainPath}`,
          workspacePath: path.resolve(subPath),
          workspaceKey: subKey
        });
      }
      continue;
    }

    const rootDoc = findRootInstructionFile(subPath);
    const wsHistory = historyIndex && historyIndex.byWorkspace ? historyIndex.byWorkspace.get(subKey) : null;
    if (ruleAgents.length === 1 || rootDoc || (wsHistory && wsHistory.convIds && wsHistory.convIds.length > 0)) {
      result.push(buildProjectAgentEntry(subPath, {
        ruleAgent: ruleAgents[0] || null,
        rootDoc,
        wsHistory,
        relPrefix,
        usedIds
      }));
    }
  }

  return result;
}

/**
 * office_config.json에서 특정 작업 경로의 프로필(rulesDir, activeAgentIds, customAgents) 조회
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @return {Object}
 */
function readWorkspaceProfile(configFile, targetWorkspace) {
  const cfg = readJsonSafe(configFile, {});
  const workspaces = cfg && typeof cfg.workspaces === 'object' ? cfg.workspaces : {};
  const key = normalizeWorkspaceKey(targetWorkspace);
  const profile = workspaces[key] || {};
  const hasExplicitRulesDir = Boolean(typeof profile.rulesDir === 'string' && profile.rulesDir.trim());
  const rulesDir = hasExplicitRulesDir ? sanitizeRulesDir(profile.rulesDir) : autoDetectRulesDir(targetWorkspace);
  return {
    rulesDir,
    hasExplicitRulesDir,
    activeAgentIds: Array.isArray(profile.activeAgentIds) ? profile.activeAgentIds.filter(isValidAgentId) : null,
    customAgents: Array.isArray(profile.customAgents) ? profile.customAgents : []
  };
}

/**
 * office_config.json의 특정 작업 경로 프로필 저장
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Object} patch
 * @return {Object}
 */
function writeWorkspaceProfile(configFile, targetWorkspace, patch) {
  const cfg = readJsonSafe(configFile, {});
  if (!cfg.workspaces || typeof cfg.workspaces !== 'object') {
    cfg.workspaces = {};
  }
  const key = normalizeWorkspaceKey(targetWorkspace);
  const prev = cfg.workspaces[key] || {};
  let nextRulesDir;
  if (patch.rulesDir === null) {
    nextRulesDir = null;
  } else if (patch.rulesDir !== undefined) {
    nextRulesDir = sanitizeRulesDir(patch.rulesDir);
  } else {
    nextRulesDir = prev.rulesDir ? sanitizeRulesDir(prev.rulesDir) : null;
  }
  cfg.workspaces[key] = {
    workspacePath: path.resolve(targetWorkspace),
    rulesDir: nextRulesDir,
    activeAgentIds: Array.isArray(patch.activeAgentIds)
      ? Array.from(new Set(patch.activeAgentIds.filter(isValidAgentId)))
      : (Array.isArray(prev.activeAgentIds) ? prev.activeAgentIds : null),
    customAgents: Array.isArray(patch.customAgents)
      ? patch.customAgents
      : (Array.isArray(prev.customAgents) ? prev.customAgents : [])
  };
  fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2), 'utf8');
  return cfg.workspaces[key];
}

/**
 * 작업 경로의 Workspace/Custom/Preset/캐시된 CLI 에이전트를 즉시 동기 병합
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Object} opts
 * @return {Object}
 */
/**
 * 후보 경로가 기준 워크스페이스와 동일하거나 그 하위 경로인지 판별
 * @author Jangsung
 * @param {String} candidatePath
 * @param {String} baseWorkspace
 * @return {Boolean}
 */
function isPathWithinWorkspace(candidatePath, baseWorkspace) {
  if (!candidatePath || !baseWorkspace) return false;
  const cand = path.resolve(candidatePath);
  const base = path.resolve(baseWorkspace);
  const rel = path.relative(base, cand);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveWorkspaceAgentsSync(configFile, targetWorkspace, opts = {}) {
  const resolvedWs = path.resolve(targetWorkspace);
  const wsKey = normalizeWorkspaceKey(resolvedWs);
  const profile = readWorkspaceProfile(configFile, resolvedWs);
  const rulesDir = profile.rulesDir;
  const historyIndex = opts.historyIndex || readCliHistoryIndex();
  const includeCliAgents = opts.includeCliAgents !== false;

  let workspaceList = [];
  let workspaceMode = 'single-project';
  if (isSingleProjectRoot(resolvedWs, historyIndex)) {
    workspaceMode = 'single-project';
    workspaceList = scanSingleProjectAgents(resolvedWs, profile.hasExplicitRulesDir ? rulesDir : null, historyIndex);
  } else {
    workspaceMode = 'multi-project';
    workspaceList = scanChildProjectAgents(resolvedWs, historyIndex);
    if (workspaceList.length === 0) {
      workspaceList = scanSingleProjectAgents(resolvedWs, profile.hasExplicitRulesDir ? rulesDir : null, historyIndex);
    }
  }

  const cliList = includeCliAgents ? cliAgentsCache.list : [];

  // 우선순위 병합: workspace > cli > custom > preset (단, customAgents의 표시명/예시 프롬프트는 비어있을 때 보완)
  const customById = new Map();
  for (const item of profile.customAgents) {
    if (item && isValidAgentId(item.id)) customById.set(item.id, item);
  }
  const mergedMap = new Map();
  for (const item of workspaceList) {
    const customMeta = customById.get(item.id);
    const mergedName = (item.name && item.name !== item.id)
      ? item.name
      : ((customMeta && customMeta.name) || item.name || item.id);
    const mergedQuick = (Array.isArray(item.quickPrompts) && item.quickPrompts.length > 0)
      ? item.quickPrompts
      : ((customMeta && Array.isArray(customMeta.quickPrompts)) ? customMeta.quickPrompts : []);
    mergedMap.set(item.id, {
      ...item,
      name: mergedName,
      quickPrompts: mergedQuick
    });
  }
  for (const item of cliList) {
    // 전역 CLI 에이전트는 현재 워크스페이스 범위 내 항목이 아니면 서재에 자동 병합하지 않음
    if (item && item.workspacePath && !isPathWithinWorkspace(item.workspacePath, resolvedWs)) {
      continue;
    }
    if (!item || !item.workspacePath) {
      continue;
    }
    if (!mergedMap.has(item.id)) {
      mergedMap.set(item.id, {
        ...item,
        quickPrompts: Array.isArray(item.quickPrompts) ? item.quickPrompts : [],
        workspacePath: path.resolve(item.workspacePath),
        workspaceKey: normalizeWorkspaceKey(item.workspacePath)
      });
    }
  }
  for (const item of profile.customAgents) {
    if (item && isValidAgentId(item.id) && !mergedMap.has(item.id)) {
      const customWs = item.workspacePath ? path.resolve(item.workspacePath) : resolvedWs;
      if (!isPathWithinWorkspace(customWs, resolvedWs)) continue;
      mergedMap.set(item.id, {
        id: item.id,
        name: item.name || item.id,
        role: item.role || '사용자 정의 에이전트',
        quickPrompts: Array.isArray(item.quickPrompts) ? item.quickPrompts : [],
        source: 'custom',
        isLead: item.id.toLowerCase() === 'master',
        domainPath: item.domainPath || `${rulesDir}/${item.id}/RULE.md`,
        workspacePath: customWs,
        workspaceKey: normalizeWorkspaceKey(customWs),
        ruleFormat: item.ruleFormat || null
      });
    }
  }
  for (const item of PRESET_AGENTS) {
    if (!mergedMap.has(item.id)) {
      mergedMap.set(item.id, {
        ...item,
        quickPrompts: Array.isArray(item.quickPrompts) ? item.quickPrompts : [],
        domainPath: `${rulesDir}/${item.id}/RULE.md`,
        workspacePath: resolvedWs,
        workspaceKey: wsKey
      });
    }
  }

/**
 * 서재 영역의 실제 디스크 규칙 파일 및 인수인계서 존재 여부를 조회해 메타 보강
 * @author Jangsung
 * @param {Object} agent
 * @param {String} resolvedWs
 * @param {String} fallbackRulesDir
 * @return {Object}
 */
function enrichShelfFiles(agent, resolvedWs, fallbackRulesDir) {
  if (!agent || typeof agent !== 'object') return agent;
  const baseWs = agent.workspacePath ? path.resolve(agent.workspacePath) : resolvedWs;
  const toRelPosix = absPath => {
    try {
      const rel = path.relative(baseWs, absPath).replace(/\\/g, '/');
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
    } catch (_) {}
    return absPath.replace(/\\/g, '/');
  };

  let rulePath = '';
  let absRuleFile = '';
  const rawDomain = typeof agent.domainPath === 'string' ? agent.domainPath.trim() : '';
  if (rawDomain && !rawDomain.includes('(')) {
    const candidateRule = path.isAbsolute(rawDomain)
      ? rawDomain
      : (rawDomain.includes('/') || rawDomain.includes('\\')
          ? path.join(resolvedWs, rawDomain)
          : path.join(baseWs, rawDomain));
    const altCandidateRule = path.isAbsolute(rawDomain) ? '' : path.join(baseWs, rawDomain);
    if (fs.existsSync(candidateRule) && fs.statSync(candidateRule).isFile()) {
      absRuleFile = candidateRule;
      rulePath = toRelPosix(candidateRule);
    } else if (altCandidateRule && fs.existsSync(altCandidateRule) && fs.statSync(altCandidateRule).isFile()) {
      absRuleFile = altCandidateRule;
      rulePath = toRelPosix(altCandidateRule);
    }
  }

  const handoverDirs = [];
  if (absRuleFile) {
    handoverDirs.push(path.dirname(absRuleFile));
  }
  const safeId = isValidAgentId(agent.id) ? agent.id : '';
  const safeRulesDir = sanitizeRulesDir(agent.rulesDir || fallbackRulesDir);
  if (safeId) {
    handoverDirs.push(path.join(baseWs, safeRulesDir, safeId));
    handoverDirs.push(path.join(baseWs, 'handovers', safeId));
  }
  const isRootLevelRule = Boolean(
    absRuleFile && normalizeWorkspaceKey(path.dirname(absRuleFile)) === normalizeWorkspaceKey(baseWs)
  );
  if (isRootLevelRule) {
    handoverDirs.push(baseWs);
  }

  // 기존 단일 HANDOVER.md와 하위 트랙별 HANDOVER_*.md를 모두 스캔 (레거시 100% 하위 호환)
  const handoverFiles = [];
  const seenFiles = new Set();
  const seenDirs = new Set();

  const registerHandoverFile = (absFile) => {
    const resolvedFile = path.resolve(absFile);
    const key = normalizeWorkspaceKey(resolvedFile);
    if (seenFiles.has(key)) return;
    try {
      if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) return;
    } catch (_) {
      return;
    }
    seenFiles.add(key);
    const baseName = path.basename(resolvedFile);
    const isDefault = /^HANDOVER\.md$/i.test(baseName);
    const trackMatch = baseName.match(/^HANDOVER_(.+)\.md$/i);
    const trackLabel = isDefault
      ? '기본 (HANDOVER.md)'
      : (trackMatch ? trackMatch[1] : baseName.replace(/\.md$/i, ''));
    handoverFiles.push({
      path: toRelPosix(resolvedFile),
      name: baseName,
      trackLabel,
      isDefault
    });
  };

  for (let i = 0; i < handoverDirs.length; i++) {
    const dirAbs = path.resolve(handoverDirs[i]);
    const dirKey = normalizeWorkspaceKey(dirAbs);
    if (seenDirs.has(dirKey)) continue;
    seenDirs.add(dirKey);
    try {
      if (!fs.existsSync(dirAbs) || !fs.statSync(dirAbs).isDirectory()) continue;
      registerHandoverFile(path.join(dirAbs, 'HANDOVER.md'));
      const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
      for (let j = 0; j < entries.length; j++) {
        const ent = entries[j];
        if (!ent.isFile()) continue;
        if (/^HANDOVER_.+\.md$/i.test(ent.name) && !/\.draft\.md$/i.test(ent.name)) {
          registerHandoverFile(path.join(dirAbs, ent.name));
        }
      }
      if (handoverFiles.length === 0) {
        registerHandoverFile(path.join(dirAbs, 'HANDOVER.draft.md'));
      }
    } catch (_) {}
  }

  handoverFiles.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const handoverPath = handoverFiles.length > 0 ? handoverFiles[0].path : '';

  return {
    ...agent,
    rulePath,
    handoverPath,
    handoverFiles,
    hasRule: Boolean(rulePath),
    hasHandover: handoverFiles.length > 0
  };
}

  const allAgents = Array.from(mergedMap.values()).map(item =>
    enrichShelfFiles(item, resolvedWs, rulesDir)
  );
  let activeAgentIds = profile.activeAgentIds;

  // 아직 팀 구성이 저장되지 않은 신규/초기 프로젝트는 workspace에 존재하는 에이전트를 기본 편성
  if (!activeAgentIds || activeAgentIds.length === 0) {
    activeAgentIds = workspaceList.length > 0
      ? workspaceList.map(a => a.id)
      : ['Master'];
  }

  const activeSet = new Set(activeAgentIds);
  const activeAgents = allAgents.filter(a => activeSet.has(a.id));
  if (activeAgents.length === 0 && allAgents.length > 0) {
    activeAgents.push(allAgents[0]);
    activeAgentIds = [allAgents[0].id];
  }

  // 다중 프로젝트 모드에서 아직 에이전트로 연결되지 않은 하위 프로젝트 폴더 목록 수집
  const candidateProjects = [];
  if (workspaceMode === 'multi-project') {
    const linkedWsKeys = new Set(
      allAgents
        .filter(a => a.source !== 'preset' && a.workspaceKey)
        .map(a => a.workspaceKey)
    );
    try {
      const entries = fs.readdirSync(resolvedWs, { withFileTypes: true });
      for (let i = 0; i < entries.length; i++) {
        const ent = entries[i];
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith('.') || IGNORED_SUBDIRS.has(ent.name.toLowerCase())) continue;
        const subPath = path.join(resolvedWs, ent.name);
        const subKey = normalizeWorkspaceKey(subPath);
        if (linkedWsKeys.has(subKey)) continue;
        candidateProjects.push({
          name: ent.name,
          idSuggestion: toValidAgentId(ent.name),
          path: subPath
        });
      }
      candidateProjects.sort((a, b) => a.name.localeCompare(b.name));
    } catch (_) {}
  }

  return {
    targetWorkspace: resolvedWs,
    workspaceMode,
    rulesDir,
    candidateProjects,
    allAgents,
    activeAgentIds,
    activeAgents
  };
}

/**
 * 대상 프로젝트에 존재하는 모든 에이전트(Workspace / CLI / Custom / Preset) 및 활성 팀원 목록 비동기 조회
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Boolean} forceRefreshCli
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function resolveWorkspaceAgents(configFile, targetWorkspace, forceRefreshCli = false, opts = {}) {
  if (opts.includeCliAgents !== false) {
    await fetchCliAgents(forceRefreshCli);
  }
  return resolveWorkspaceAgentsSync(configFile, targetWorkspace, opts);
}

/**
 * 단일 프로젝트의 규칙 하위 경로만 변경하고 즉시 재스캔 (빈 값 전달 시 자동 탐색 복원)
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {String} rawRulesDir
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function updateWorkspaceRulesDir(configFile, targetWorkspace, rawRulesDir, opts = {}) {
  const historyIndex = opts.historyIndex || readCliHistoryIndex();
  if (!isSingleProjectRoot(targetWorkspace, historyIndex)) {
    return resolveWorkspaceAgents(configFile, targetWorkspace, false, opts);
  }
  const clean = typeof rawRulesDir === 'string' ? rawRulesDir.trim() : '';
  writeWorkspaceProfile(configFile, targetWorkspace, {
    rulesDir: clean ? sanitizeRulesDir(clean) : null
  });
  return resolveWorkspaceAgents(configFile, targetWorkspace, false, opts);
}

/**
 * 대상 프로젝트의 팀원 선택 목록 및 규칙 디렉터리 저장
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Object} payload
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function saveWorkspaceRoster(configFile, targetWorkspace, { activeAgentIds, rulesDir }, opts = {}) {
  const cleanIds = Array.isArray(activeAgentIds) ? activeAgentIds.filter(isValidAgentId) : [];
  if (cleanIds.length === 0) {
    throw new Error('함께 일할 에이전트를 최소 1명 이상 선택하세요.');
  }
  const historyIndex = opts.historyIndex || readCliHistoryIndex();
  const isSingle = isSingleProjectRoot(targetWorkspace, historyIndex);
  writeWorkspaceProfile(configFile, targetWorkspace, {
    activeAgentIds: cleanIds,
    rulesDir: isSingle ? sanitizeRulesDir(rulesDir) : null
  });
  return resolveWorkspaceAgents(configFile, targetWorkspace, false, opts);
}

/**
 * 단일/프로젝트 에이전트용 마크다운 규칙 문서 본문 조합
 * @author Jangsung
 * @param {Object} params
 * @return {String}
 */
function buildAgentRuleMarkdown({ id, name, role, relRulePath, projectPath, instructions, quickPrompts }) {
  const safeName = (typeof name === 'string' && name.trim()) ? name.trim().slice(0, 40) : id;
  const safeRole = (typeof role === 'string' && role.trim()) ? role.trim().slice(0, 60) : '전담 실무 에이전트';
  const lines = [
    `# ${id} - ${safeRole}`,
    '',
    `- 이름: ${safeName}`,
    `- 역할: ${safeRole}`
  ];
  if (projectPath) {
    lines.push(`- 프로젝트 경로: \`${projectPath}\``);
  } else if (relRulePath) {
    lines.push(`- 규칙 경로: \`${relRulePath}\``);
  }
  if (projectPath) {
    lines.push('', '## 세션 시작 및 인수인계 규칙', '- 새 대화 시작 시 프로젝트 루트의 `HANDOVER.md`가 있으면 먼저 읽고 현재 진행 상황과 다음 작업(Next Steps)을 파악한 뒤 이어서 진행합니다.');
  }
  lines.push('', '## 핵심 업무 지침');
  if (Array.isArray(instructions) && instructions.length > 0) {
    for (const line of instructions) {
      const clean = String(line || '').trim();
      if (clean) lines.push(clean);
    }
  } else if (typeof instructions === 'string' && instructions.trim()) {
    lines.push(instructions.trim());
  } else {
    lines.push('- 담당 범위의 설계·구현·검증을 수행하고 확인된 사실·실행 결과만 보고합니다.');
  }
  const normalizedQuick = normalizeQuickPrompts(quickPrompts);
  if (normalizedQuick.length > 0) {
    lines.push('', '## 자주 쓰는 작업');
    for (const q of normalizedQuick) {
      lines.push(`- ${q}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * 새 에이전트 정의 생성 또는 프로젝트 폴더 연결 및 팀 편입
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Object} payload
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function createWorkspaceAgent(configFile, targetWorkspace, payload, opts = {}) {
  const resolvedWs = path.resolve(targetWorkspace);
  const historyIndex = opts.historyIndex || readCliHistoryIndex();
  const isSingle = isSingleProjectRoot(resolvedWs, historyIndex);
  const profile = readWorkspaceProfile(configFile, resolvedWs);
  const currentSnapshot = await resolveWorkspaceAgents(configFile, resolvedWs, false, opts);

  const rawProjectPath = typeof payload.projectPath === 'string' ? payload.projectPath.trim() : '';
  const instructions = typeof payload.instructions === 'string' ? payload.instructions.trim() : '';
  const quickPrompts = normalizeQuickPrompts(payload.quickPrompts);

  let id = typeof payload.id === 'string' ? payload.id.trim() : '';
  const rawDisplayName = typeof payload.name === 'string' ? payload.name.trim().slice(0, 40) : '';
  let role = typeof payload.role === 'string' ? payload.role.trim().slice(0, 60) : '';
  let agentWorkspacePath = resolvedWs;
  let relRulePath = '';
  let ruleFormat = typeof payload.ruleFormat === 'string' ? payload.ruleFormat.trim() : '';
  let rulesDirToSave = isSingle ? sanitizeRulesDir(payload.rulesDir || profile.rulesDir) : null;

  if (rawProjectPath) {
    // 방식 A: 기존/신규 프로젝트 폴더를 에이전트로 연결
    const resolvedProject = path.isAbsolute(rawProjectPath)
      ? path.resolve(rawProjectPath)
      : path.resolve(resolvedWs, rawProjectPath);
    let stat;
    try {
      stat = fs.statSync(resolvedProject);
    } catch (_) {
      throw new Error(`존재하지 않는 프로젝트 폴더입니다: ${resolvedProject}`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`폴더가 아닙니다: ${resolvedProject}`);
    }

    agentWorkspacePath = resolvedProject;
    if (!id) {
      id = toValidAgentId(path.basename(resolvedProject));
    }
    if (!isValidAgentId(id)) {
      throw new Error('에이전트 ID는 영문/숫자/_/- 조합 2~40자여야 합니다.');
    }

    if (!role) {
      for (const docName of ['AGENTS.md', 'GEMINI.md', 'HANDOVER.md', 'README.md']) {
        const docPath = path.join(resolvedProject, docName);
        if (fs.existsSync(docPath)) {
          role = extractRoleFromRuleFile(docPath, id);
          break;
        }
      }
      if (!role || role === '실무 에이전트') {
        role = '연결된 프로젝트 에이전트';
      }
    }

    if (!ruleFormat) {
      ruleFormat = payload.createRuleFile === true ? 'agents-md' : 'none';
    }

    const relFromRoot = path.relative(resolvedWs, resolvedProject).replace(/\\/g, '/');
    const displayPrefix = relFromRoot && !relFromRoot.startsWith('..')
      ? relFromRoot
      : path.basename(resolvedProject);

    let absRulePath = '';
    if (ruleFormat === 'agents-md') {
      absRulePath = path.join(resolvedProject, 'AGENTS.md');
      relRulePath = `${displayPrefix}/AGENTS.md`;
    } else if (ruleFormat === 'gemini-rule') {
      absRulePath = path.join(resolvedProject, '.gemini', 'rules', `${id}.md`);
      relRulePath = `${displayPrefix}/.gemini/rules/${id}.md`;
    } else if (ruleFormat === 'agents-rule') {
      absRulePath = path.join(resolvedProject, '.agents', 'rules', `${id}.md`);
      relRulePath = `${displayPrefix}/.agents/rules/${id}.md`;
    } else {
      ruleFormat = 'none';
      relRulePath = `${displayPrefix} (연결된 프로젝트)`;
    }

    if (absRulePath && !fs.existsSync(absRulePath)) {
      fs.mkdirSync(path.dirname(absRulePath), { recursive: true });
      const ruleBody = buildAgentRuleMarkdown({
        id,
        name: rawDisplayName || id,
        role,
        projectPath: resolvedProject,
        instructions,
        quickPrompts
      });
      fs.writeFileSync(absRulePath, ruleBody, 'utf8');
    }
  } else {
    // 단일 프로젝트 내부 규칙 에이전트 추가 (또는 책상 추가 팝오버의 다중 프로젝트 상시 에이전트)
    const allowStandaloneCustom = payload.allowStandaloneCustom === true;
    if (!id && allowStandaloneCustom) {
      id = `desk_${Date.now().toString(36)}`;
    }
    if (!isSingle && !allowStandaloneCustom) {
      throw new Error('다중 프로젝트 상위 폴더에서는 연결할 프로젝트 폴더를 선택하거나 경로를 입력하세요.');
    }
    if (!isValidAgentId(id)) {
      throw new Error('에이전트 ID는 영문/숫자/_/- 조합 2~40자여야 합니다.');
    }
    if (!role) role = '전담 실무 에이전트';

    const rulesDir = rulesDirToSave || DEFAULT_RULES_DIR;
    if (!isSingle) {
      ruleFormat = 'none';
      relRulePath = '';
    } else if (!ruleFormat) {
      if (payload.createRuleFile === false) {
        ruleFormat = 'none';
      } else {
        ruleFormat = /^Rules\//i.test(rulesDir) ? 'folder' : 'md';
      }
    }

    let absRulePath = '';
    if (ruleFormat === 'folder') {
      absRulePath = path.join(resolvedWs, rulesDir, id, 'RULE.md');
      relRulePath = `${rulesDir}/${id}/RULE.md`;
    } else if (ruleFormat === 'md') {
      absRulePath = path.join(resolvedWs, rulesDir, `${id}.md`);
      relRulePath = `${rulesDir}/${id}.md`;
    } else if (isSingle) {
      ruleFormat = 'none';
      relRulePath = `${rulesDir}/${id}.md`;
    }

    if (absRulePath && !fs.existsSync(absRulePath)) {
      fs.mkdirSync(path.dirname(absRulePath), { recursive: true });
      const ruleBody = buildAgentRuleMarkdown({
        id,
        name: rawDisplayName || id,
        role,
        relRulePath,
        instructions,
        quickPrompts
      });
      fs.writeFileSync(absRulePath, ruleBody, 'utf8');
    }
  }

  const displayName = rawDisplayName || id;
  const nextCustom = profile.customAgents.filter(c => c && c.id !== id);
  nextCustom.push({
    id,
    name: displayName,
    role,
    quickPrompts,
    domainPath: relRulePath,
    workspacePath: agentWorkspacePath,
    workspaceKey: normalizeWorkspaceKey(agentWorkspacePath),
    ruleFormat
  });

  const nextActiveIds = Array.from(new Set([...currentSnapshot.activeAgentIds, id]));

  writeWorkspaceProfile(configFile, resolvedWs, {
    rulesDir: rulesDirToSave,
    activeAgentIds: nextActiveIds,
    customAgents: nextCustom
  });

  if (!rawProjectPath && isSingle) {
    syncAgentToRootAgentsMd(resolvedWs, {
      id,
      name: displayName,
      role,
      domainPath: relRulePath
    });
  }

  return resolveWorkspaceAgents(configFile, resolvedWs, false, opts);
}

/**
 * 단일 프로젝트 루트 AGENTS.md의 '## 에이전트 구성' 표에 신규 에이전트 행을 안전하게 추가
 * @author Jangsung
 * @param {String} resolvedWs
 * @param {Object} agentMeta
 */
function syncAgentToRootAgentsMd(resolvedWs, agentMeta) {
  const agentsMdPath = path.join(resolvedWs, 'AGENTS.md');
  if (!fs.existsSync(agentsMdPath) || !agentMeta || !agentMeta.id) return;
  try {
    const raw = fs.readFileSync(agentsMdPath, 'utf8');
    const lines = raw.split(/\r?\n/);
    const secIdx = lines.findIndex(l => /^##\s+에이전트\s*구성/i.test(l.trim()));
    if (secIdx === -1) return;

    const idPattern = new RegExp(`\\|\\s*\`?${agentMeta.id}\`?\\s*\\|`, 'i');
    let lastTableIdx = -1;
    for (let i = secIdx + 1; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (/^##\s+/.test(trimmed)) break;
      if (trimmed.startsWith('|')) {
        if (idPattern.test(trimmed)) return;
        lastTableIdx = i;
      } else if (lastTableIdx !== -1 && trimmed) {
        break;
      }
    }
    if (lastTableIdx === -1) return;
    const newRow = `| ${agentMeta.name || agentMeta.id} | \`${agentMeta.id}\` | ${agentMeta.role || '-'} | \`${agentMeta.domainPath || '-'}\` |`;
    lines.splice(lastTableIdx + 1, 0, newRow);
    fs.writeFileSync(agentsMdPath, lines.join('\n'), 'utf8');
  } catch (_) {}
}

/**
 * 폴더 내부에 숨김/제외 폴더가 아닌 하위 디렉터리가 존재하는지 확인
 * @author Jangsung
 * @param {String} dirPath
 * @return {Boolean}
 */
function hasSubdirectories(dirPath) {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (let i = 0; i < entries.length; i++) {
      const ent = entries[i];
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith('.') || IGNORED_SUBDIRS.has(ent.name.toLowerCase())) continue;
      return true;
    }
  } catch (_) {}
  return false;
}

/**
 * 초기 빈 폴더 또는 AGENTS.md 미보유 워크스페이스용 루트 AGENTS.md 생성
 * @author Jangsung
 * @param {Array<Object>} agents
 * @return {String}
 */
function buildWorkspaceAgentsMd(agents) {
  const rows = (agents || []).map(a =>
    `| ${a.name || a.id} | \`${a.id}\` | ${a.role || '-'} | \`${a.domainPath}\` |`
  );
  return [
    '# 팀 에이전트 운영 지침 (AGENTS.md)',
    '',
    '이 문서는 Antigravity CLI 및 Codex CLI가 프로젝트의 담당자 구성과 규칙 파일 위치를 공통으로 파악하기 위해 생성되었습니다.',
    '',
    '## 에이전트 구성',
    '| 표시 이름 | ID | 역할 | 규칙 파일 |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '## 공통 규칙',
    '- 요청받은 담당자의 규칙 파일을 우선 읽고 해당 역할 범위 기준으로 작업을 수행합니다.',
    '- 여러 담당자 협업이나 업무 분배를 요청받으면 각 단계 아래에 `[위임: 에이전트ID | 전달할 구체적 지시문]` 형식을 1줄씩 함께 제시합니다.',
    '- 기존 팀원으로 커버할 수 없는 새로운 역할이 필요하면 `[에이전트 추가: 영문ID | 표시이름 | 역할요약 | 첫지시문]` 형식을 1줄씩 함께 제안합니다.',
    '- 확인되지 않은 파일 내용이나 실행 결과를 추측해 보고하지 않습니다.',
    ''
  ].join('\n');
}

/**
 * 프리셋 또는 JSON 구성에서 전달된 다수 에이전트를 한 번에 생성하고 활성 팀으로 편성
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Object} payload
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function applyTeamBatch(configFile, targetWorkspace, payload, opts = {}) {
  const resolvedWs = path.resolve(targetWorkspace);
  const historyIndex = opts.historyIndex || readCliHistoryIndex();
  const isSingle = isSingleProjectRoot(resolvedWs, historyIndex);
  if (!isSingle && hasSubdirectories(resolvedWs)) {
    throw new Error('다중 프로젝트 상위 폴더에서는 팀 일괄 프리셋을 적용할 수 없습니다. 개별 프로젝트를 선택하세요.');
  }

  const rawAgents = Array.isArray(payload && payload.agents) ? payload.agents : [];
  if (rawAgents.length === 0) {
    throw new Error('적용할 에이전트 목록이 비어 있습니다.');
  }

  const overwrite = Boolean(payload && payload.overwrite);
  const replaceActive = payload && payload.replaceActive !== false;
  const profile = readWorkspaceProfile(configFile, resolvedWs);
  const rulesDir = sanitizeRulesDir((payload && payload.rulesDir) || profile.rulesDir || DEFAULT_RULES_DIR);
  const useFolderFormat = /^Rules\//i.test(rulesDir);

  const customMap = new Map();
  for (const item of profile.customAgents) {
    if (item && isValidAgentId(item.id)) customMap.set(item.id, item);
  }

  const createdIds = [];
  for (let i = 0; i < rawAgents.length; i++) {
    const item = rawAgents[i];
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!isValidAgentId(id)) {
      throw new Error(`유효하지 않은 에이전트 ID입니다: ${id || '(빈 값)'}`);
    }

    const displayName = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim().slice(0, 40)
      : id;
    const role = typeof item.role === 'string' && item.role.trim()
      ? item.role.trim().slice(0, 60)
      : (id === 'Master' ? '팀 총괄 / PM' : '실무 에이전트');
    const quickPrompts = normalizeQuickPrompts(item.quickPrompts);

    const relRulePath = useFolderFormat ? `${rulesDir}/${id}/RULE.md` : `${rulesDir}/${id}.md`;
    const absRulePath = useFolderFormat
      ? path.join(resolvedWs, rulesDir, id, 'RULE.md')
      : path.join(resolvedWs, rulesDir, `${id}.md`);

    if (overwrite || !fs.existsSync(absRulePath)) {
      fs.mkdirSync(path.dirname(absRulePath), { recursive: true });
      const ruleBody = buildAgentRuleMarkdown({
        id,
        name: displayName,
        role,
        relRulePath,
        instructions: item.instructions,
        quickPrompts
      });
      fs.writeFileSync(absRulePath, ruleBody, 'utf8');
    }

    customMap.set(id, {
      id,
      name: displayName,
      role,
      quickPrompts,
      domainPath: relRulePath,
      workspacePath: resolvedWs,
      workspaceKey: normalizeWorkspaceKey(resolvedWs),
      ruleFormat: useFolderFormat ? 'folder' : 'md'
    });
    createdIds.push(id);
  }

  if (createdIds.length === 0) {
    throw new Error('생성할 유효한 에이전트가 없습니다.');
  }

  // 초기 폴더(AGENTS.md 미존재)인 경우 Codex/Antigravity 공용 루트 AGENTS.md 자동 생성 (기존 파일은 덮어쓰지 않음)
  const agentsMdPath = path.join(resolvedWs, 'AGENTS.md');
  if (!fs.existsSync(agentsMdPath)) {
    const createdMetaList = createdIds.map(id => customMap.get(id)).filter(Boolean);
    fs.writeFileSync(agentsMdPath, buildWorkspaceAgentsMd(createdMetaList), 'utf8');
  }

  const baseActive = replaceActive
    ? []
    : (Array.isArray(profile.activeAgentIds) ? profile.activeAgentIds : []);
  const mergedActive = Array.from(new Set([...baseActive, ...createdIds]));

  writeWorkspaceProfile(configFile, resolvedWs, {
    rulesDir,
    activeAgentIds: mergedActive,
    customAgents: Array.from(customMap.values())
  });

  return resolveWorkspaceAgents(configFile, resolvedWs, false, opts);
}

/**
 * 현재 활성 팀원의 구성(이름·역할·지침·자주 쓰는 작업)을 재사용 가능한 JSON 구조로 추출
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {Object} opts
 * @return {Object}
 */
function exportTeamConfig(configFile, targetWorkspace, opts = {}) {
  const resolvedWs = path.resolve(targetWorkspace);
  const roster = resolveWorkspaceAgentsSync(configFile, resolvedWs, { ...opts, includeCliAgents: false });
  const agents = (roster.activeAgents || []).map(ag => {
    let fileMeta = null;
    if (ag.domainPath && !ag.domainPath.includes('(')) {
      const absPath = path.isAbsolute(ag.domainPath)
        ? ag.domainPath
        : path.join(resolvedWs, ag.domainPath);
      if (fs.existsSync(absPath)) {
        fileMeta = extractAgentMetaFromRuleFile(absPath, ag.id);
      }
    }
    return {
      id: ag.id,
      name: (fileMeta && fileMeta.name !== ag.id ? fileMeta.name : ag.name) || ag.id,
      role: (fileMeta && fileMeta.role) || ag.role || '',
      instructions: (fileMeta && fileMeta.instructions.length > 0) ? fileMeta.instructions : [],
      quickPrompts: (fileMeta && fileMeta.quickPrompts.length > 0)
        ? fileMeta.quickPrompts
        : (Array.isArray(ag.quickPrompts) ? ag.quickPrompts : [])
    };
  });
  return {
    version: 1,
    rulesDir: roster.rulesDir || DEFAULT_RULES_DIR,
    agents
  };
}

/**
 * 대상 워크스페이스 및 추가 루트(.agents/skills, .gemini/skills)에서 사용 가능한 스킬 목록(SKILL.md) 스캔
 * @author Jangsung
 * @param {String} targetWorkspace
 * @param {Array<String>} extraSkillDirs
 * @return {Array<Object>}
 */
function scanWorkspaceSkills(targetWorkspace, extraSkillDirs = []) {
  const candidateRoots = [];
  const workspaceRootSet = new Set();
  if (targetWorkspace && typeof targetWorkspace === 'string') {
    const resolvedWs = path.resolve(targetWorkspace);
    const wsAgentsDir = path.join(resolvedWs, '.agents', 'skills');
    const wsGeminiDir = path.join(resolvedWs, '.gemini', 'skills');
    candidateRoots.push(wsAgentsDir, wsGeminiDir);
    workspaceRootSet.add(wsAgentsDir);
    workspaceRootSet.add(wsGeminiDir);
  }
  if (Array.isArray(extraSkillDirs)) {
    for (const dir of extraSkillDirs) {
      if (typeof dir === 'string' && dir.trim()) {
        candidateRoots.push(path.resolve(dir.trim()));
      }
    }
  }
  const result = [];
  const seen = new Set();

  for (const rootDir of candidateRoots) {
    if (!fs.existsSync(rootDir)) continue;
    const isWorkspaceRoot = workspaceRootSet.has(rootDir);
    let entries = [];
    try {
      entries = fs.readdirSync(rootDir, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const skillFile = path.join(rootDir, ent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      try {
        const raw = fs.readFileSync(skillFile, 'utf8').slice(0, 2048);
        const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (!fmMatch) continue;
        const fm = fmMatch[1];
        const nameMatch = fm.match(/^name\s*:\s*(.+)$/m);
        const descMatch = fm.match(/^description\s*:\s*(.+)$/m);
        const name = (nameMatch ? nameMatch[1] : ent.name).replace(/^["']|["']$/g, '').trim();
        const desc = (descMatch ? descMatch[1] : '').replace(/^["']|["']$/g, '').trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        result.push({
          name,
          trigger: `<${name}>`,
          description: desc.slice(0, 140),
          inWorkspace: isWorkspaceRoot
        });
      } catch (_) {}
    }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * 사용자가 추가한 CUSTOM 에이전트 등록 해제 (실제 디스크 파일/프로젝트 폴더는 삭제하지 않음)
 * @author Jangsung
 * @param {String} configFile
 * @param {String} targetWorkspace
 * @param {String} agentId
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function removeWorkspaceAgent(configFile, targetWorkspace, agentId, opts = {}) {
  const id = typeof agentId === 'string' ? agentId.trim() : '';
  if (!isValidAgentId(id)) {
    throw new Error('유효하지 않은 에이전트 ID입니다.');
  }
  const resolvedWs = path.resolve(targetWorkspace);
  const profile = readWorkspaceProfile(configFile, resolvedWs);
  const existsInCustom = profile.customAgents.some(c => c && c.id === id);
  if (!existsInCustom) {
    throw new Error('사용자 추가(CUSTOM) 에이전트만 목록에서 제거할 수 있습니다.');
  }

  const nextCustom = profile.customAgents.filter(c => c && c.id !== id);
  const nextActive = Array.isArray(profile.activeAgentIds)
    ? profile.activeAgentIds.filter(x => x !== id)
    : null;

  const historyIndex = opts.historyIndex || readCliHistoryIndex();
  const isSingle = isSingleProjectRoot(resolvedWs, historyIndex);
  writeWorkspaceProfile(configFile, resolvedWs, {
    rulesDir: isSingle && profile.hasExplicitRulesDir ? profile.rulesDir : null,
    activeAgentIds: nextActive && nextActive.length > 0 ? nextActive : null,
    customAgents: nextCustom
  });

  return resolveWorkspaceAgents(configFile, resolvedWs, false, opts);
}

module.exports = {
  DEFAULT_RULES_DIR,
  autoDetectRulesDir,
  sanitizeRulesDir,
  isValidAgentId,
  normalizeQuickPrompts,
  extractAgentMetaFromRuleFile,
  resolveWorkspaceAgentsSync,
  resolveWorkspaceAgents,
  updateWorkspaceRulesDir,
  saveWorkspaceRoster,
  createWorkspaceAgent,
  applyTeamBatch,
  exportTeamConfig,
  scanWorkspaceSkills,
  removeWorkspaceAgent
};
