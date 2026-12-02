import { readStorage, writeStorage } from '@/utils/storage';

export const EXPECTED_BRIDGE_VERSION = '2026-11-25-cli-v4';
export const STORAGE_PROVIDER_SESSION_KEY = 'agent_office_selected_provider';
export const STORAGE_ERROR_MODE_KEY = 'agent_office_cli_error_explain_mode';

export const DEFAULT_CAPABILITIES_MAP = {
  antigravity: {
    providerId: 'antigravity',
    name: 'ANTIGRAVITY',
    label: 'Antigravity CLI',
    cliCommand: 'agy',
    cliLabel: 'agy-cli',
    supportsCliAgents: true,
    supportsHandover: true,
    defaultModelId: 'gemini-4-hydrogen-high',
    defaultEffort: 'auto',
    defaultMode: 'plan',
    builtInEffortRegex: '-(low|medium|high|xhigh|max)$',
    healthBasis: 'transcript.jsonl 파일 크기',
    modes: [
      { id: 'plan', label: '읽기' },
      { id: 'accept-edits', label: '편집' }
    ],
    efforts: [
      { id: 'auto', label: 'auto (기본)' },
      { id: 'low', label: 'low (최소)' },
      { id: 'medium', label: 'medium (보통)' },
      { id: 'high', label: 'high (권장)' },
      { id: 'xhigh', label: 'xhigh (최대)' },
      { id: 'max', label: 'max (최상한)' }
    ]
  },
  codex: {
    providerId: 'codex',
    name: 'CODEX',
    label: 'Codex CLI',
    cliCommand: 'codex exec',
    cliLabel: 'codex-cli',
    supportsCliAgents: false,
    supportsHandover: true,
    defaultModelId: 'gpt-6-luna',
    defaultEffort: 'medium',
    defaultMode: 'read-only',
    builtInEffortRegex: null,
    healthBasis: 'Codex 세션 JSONL 파일 크기',
    modes: [
      { id: 'read-only', label: 'read-only (읽기/계획)' },
      { id: 'workspace-write', label: 'workspace-write (편집 허용)' },
      { id: 'full-auto', label: 'full-auto (전체 허용)' }
    ],
    efforts: [
      { id: 'auto', label: 'auto (기본)' },
      { id: 'low', label: 'low (최소)' },
      { id: 'medium', label: 'medium (보통)' },
      { id: 'high', label: 'high (권장)' },
      { id: 'xhigh', label: 'xhigh (최대)' },
      { id: 'max', label: 'max (최상한)' },
      { id: 'ultra', label: 'ultra (초고성능)' }
    ]
  }
};

export function readSessionSelectedProvider() {
  try {
    const val = sessionStorage.getItem(STORAGE_PROVIDER_SESSION_KEY);
    return val === 'antigravity' || val === 'codex' ? val : '';
  } catch (_) {
    return '';
  }
}

export function writeSessionSelectedProvider(providerId) {
  try {
    if (providerId) {
      sessionStorage.setItem(STORAGE_PROVIDER_SESSION_KEY, providerId);
    } else {
      sessionStorage.removeItem(STORAGE_PROVIDER_SESSION_KEY);
    }
  } catch (_) {}
}

export function readProviderPref(providerId, key, fallback) {
  const scopedKey = `agent_office_${providerId}_${key}`;
  const legacyKey = `agent_office_cli_${key}`;
  try {
    const scoped = localStorage.getItem(scopedKey);
    if (scoped) return scoped;
    if (providerId === 'antigravity') {
      return localStorage.getItem(legacyKey) || fallback;
    }
    return fallback;
  } catch (_) {
    return fallback;
  }
}

export function saveProviderPref(providerId, key, value) {
  writeStorage(`agent_office_${providerId}_${key}`, value);
}

export function makeSelectedAgentStorageKey(wsPath) {
  const clean = String(wsPath || '').trim().replace(/[\\/]+$/, '').toLowerCase();
  return clean ? `agent_office_selected_agent_${clean}` : '';
}

export function readSavedSelectedAgent(wsPath) {
  const key = makeSelectedAgentStorageKey(wsPath);
  return key ? readStorage(key, '') : '';
}

export function saveSelectedAgent(wsPath, agentId) {
  const key = makeSelectedAgentStorageKey(wsPath);
  if (key && agentId) {
    writeStorage(key, agentId);
  }
}

export function createEmptyFilePreview() {
  return {
    open: false,
    loading: false,
    name: '',
    path: '',
    content: '',
    isMarkdown: false,
    error: ''
  };
}

export function buildPrefsForProvider(providerId, capabilities) {
  const caps = capabilities || DEFAULT_CAPABILITIES_MAP[providerId] || DEFAULT_CAPABILITIES_MAP.antigravity;
  return {
    modelId: readProviderPref(providerId, 'model', caps.defaultModelId),
    effort: readProviderPref(providerId, 'effort', caps.defaultEffort),
    mode: readProviderPref(providerId, 'mode', caps.defaultMode),
    skipPermissions: true,
    createNewSession: false
  };
}
