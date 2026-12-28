<template>
  <ProviderSelectScreen
    v-if="store.showProviderSelector"
    :screen-data="providerScreenData"
    @action="handleAction"
  />

  <div v-else class="app-shell">
    <OfficeHudHeader :hud-info="hudInfo" @action="handleAction" />

    <div v-if="store.bridgeOutdated" class="bridge-outdated-banner">
      구버전 브리지({{ store.bridgeVersion }}) 실행 중 — <code>yarn.cmd dev</code> 또는 <code>yarn.cmd bridge</code> 재시작 필요
    </div>

    <main ref="workspaceRef" class="workspace-split">
      <!-- 좌측: 2D 오피스 캔버스 -->
      <div
        class="left-pane"
        :style="{ width: `${leftWidthPct}%` }"
      >
        <OfficeCanvas :canvas-state="canvasState" @action="handleAction" />
      </div>

      <!-- 좌우 수직 리사이즈 스플리터 -->
      <div
        :class="['v-resizer', { 'is-dragging': isDraggingV }]"
        title="좌우 패널 비율 조절"
        @mousedown="startVerticalResize"
      ></div>

      <!-- 우측: C안 인터랙티브 CLI 터미널 워크벤치 -->
      <section ref="rightPaneRef" class="right-pane">
        <!-- B안 스타일 터미널 상단 타이틀 바 -->
        <header class="terminal-header">
          <span class="window-title">
            {{ store.providerCapabilities.cliLabel || 'agy-cli' }} — {{ currentAgent.name || currentAgent.id }}<template v-if="currentAgent.shelfName && currentAgent.sessionAlias && currentAgent.shelfName !== currentAgent.sessionAlias"> · {{ currentAgent.sessionAlias }}</template>
          </span>
          <div class="window-meta">
            <div ref="healthGuideRef" class="health-guide-wrap">
              <span :class="['health-badge', healthMeta.cls]">
                {{ healthMeta.label }}
                <template v-if="currentAgent.convId"> {{ currentAgent.fileSizeMB }}MB</template>
              </span>
              <button
                type="button"
                :class="['health-guide-btn', { 'is-active': showHealthGuide }]"
                title="세션 상태 기준: 양호(<5MB) · 주의(5~10MB 미만) · 위험(≥10MB)"
                aria-label="세션 용량 상태 기준 안내"
                :aria-expanded="showHealthGuide"
                @click="toggleHealthGuide"
              >
                ?
              </button>

              <div v-if="showHealthGuide" class="health-guide-popover" role="dialog" aria-label="세션 용량 상태 기준">
                <div class="guide-popover-head">
                  <span class="guide-popover-title">
                    세션 용량 상태 기준 ({{ store.providerCapabilities.healthBasis || 'transcript.jsonl 파일 크기' }})
                  </span>
                  <button
                    type="button"
                    class="guide-popover-close"
                    aria-label="닫기"
                    @click="showHealthGuide = false"
                  >
                    ×
                  </button>
                </div>
                <ul class="guide-criteria-list">
                  <li v-for="item in HEALTH_CRITERIA" :key="item.level" class="guide-criteria-item">
                    <div class="guide-criteria-top">
                      <span :class="['health-badge', item.cls]">{{ item.label }}</span>
                      <span class="guide-threshold">{{ item.threshold }}</span>
                    </div>
                    <p class="guide-desc">{{ item.desc }}</p>
                  </li>
                </ul>
              </div>
            </div>
            <button
              v-if="currentAgent.convId && isCurrentAgentWorking"
              type="button"
              class="header-terminate-btn"
              title="현재 작업 중인 세션을 즉시 종료"
              @click="handleAction({ type: 'TERMINATE_SESSION', payload: { convId: currentAgent.convId, agentId: currentAgent.id } })"
            >
              세션 종료
            </button>
            <button
              v-if="currentAgent.convId || currentAgent.isTaskDesk"
              type="button"
              :class="['header-handover-btn', { 'is-warn': !currentAgent.isTaskDesk && (healthMeta.level === 'warn' || healthMeta.level === 'danger') }]"
              :disabled="store.handoverLoading"
              title="인수인계서 생성 또는 세션 보관"
              @click="handleAction({ type: 'OPEN_DESK_CLEANUP' })"
            >
              {{ store.handoverLoading ? '처리 중...' : '세션 정리' }}
            </button>
          </div>
        </header>

        <!-- 에이전트 빠른 전환 & CLI 세션 매핑 바 -->
        <div class="agent-strip">
          <div class="agent-tabs">
            <button
              v-for="agent in groupedOfficeAgents"
              :key="agent.id"
              type="button"
              :class="['agent-chip', { 'is-selected': agent.id === store.selectedAgentId, 'is-task-desk': agent.isTaskDesk }]"
              @click="handleAction({ type: 'SELECT_AGENT', payload: { agentId: agent.id } })"
            >
              <span :class="['chip-dot', `state-${(agent.state || 'IDLE').toLowerCase()}`]"></span>
              <span v-if="getTabParts(agent).shelfBadge" class="chip-shelf-badge">{{ getTabParts(agent).shelfBadge }}</span>
              <span>{{ getTabParts(agent).label }}</span>
              <span
                v-if="!agent.isDynamicWorker && store.officeAgents.length > 1"
                class="chip-close"
                title="세션 탭 닫기 (대화 기록은 유지)"
                @click.stop="closeSessionTab(agent)"
              >×</span>
            </button>
          </div>

          <div v-if="!currentAgent.isDynamicWorker" class="session-mapper">
            <select
              v-model="selectedMapConvId"
              class="map-select"
              :disabled="isCurrentAgentWorking"
              title="세션을 선택하면 즉시 현재 탭에 연결됩니다"
              @change="applyManualMapping"
            >
              <option value="">세션 미연결 (새 세션)</option>
              <optgroup
                v-if="sessionGroups.current.length > 0"
                :label="`현재 경로 · ${sessionGroups.currentLabel}`"
              >
                <option v-for="s in sessionGroups.current" :key="s.convId" :value="s.convId">
                  {{ formatSessionOptionLabel(s) }}
                </option>
              </optgroup>
              <optgroup
                v-for="grp in sessionGroups.others"
                :key="grp.key"
                :label="`다른 경로 · ${grp.label}`"
              >
                <option v-for="s in grp.items" :key="s.convId" :value="s.convId">
                  {{ formatSessionOptionLabel(s) }}
                </option>
              </optgroup>
              <optgroup v-if="sessionGroups.unknown.length > 0" label="경로 미상">
                <option v-for="s in sessionGroups.unknown" :key="s.convId" :value="s.convId">
                  {{ formatSessionOptionLabel(s) }}
                </option>
              </optgroup>
            </select>
            <button
              type="button"
              class="map-btn is-new-session"
              title="새 세션 탭 열기"
              @click="startNewSessionOnCurrentDesk"
            >
              + 새 세션
            </button>
          </div>
        </div>

        <!-- 우측 상단: 실시간 대화 스레드 & 터미널 뷰어 -->
        <div class="right-top-pane" :style="{ height: `${topHeightPct}%` }">
          <AgentChatPanel :panel-data="chatPanelData" @action="handleAction" />
        </div>

        <!-- 우측 상하 수평 리사이즈 스플리터 -->
        <div
          :class="['h-resizer', { 'is-dragging': isDraggingH }]"
          title="대화 뷰어 및 콘솔 높이 조절"
          @mousedown="startHorizontalResize"
        ></div>

        <!-- 우측 하단: 원터치 커맨드 + 프롬프트 실행 콘솔 -->
        <footer class="right-bottom-pane">
          <PromptConsole :console-data="consoleData" @action="handleAction" />
        </footer>
      </section>
    </main>

    <ModelGuideModal
      :modal-data="modelGuideModalData"
      @action="handleAction"
    />
    <HandoverModal
      :modal-data="handoverModalData"
      @action="handleAction"
    />
    <TeamRosterModal
      :visible="store.activeModal === 'teamRoster'"
      :roster-data="rosterData"
      @action="handleAction"
    />
    <TokenUsageModal
      :visible="store.activeModal === 'tokenUsage'"
      :token-data="tokenModalData"
      @action="handleAction"
    />
    <SessionManagerModal
      :visible="store.activeModal === 'sessionManager'"
      :session-data="sessionModalData"
      @action="handleAction"
    />
    <MobileUploadQrModal
      :qr-data="store.mobileUploadSession"
      @action="handleAction"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useOfficeStore } from '@/stores/officeStore';
import { getHealthMeta, HEALTH_CRITERIA } from '@/constants/officeLayout';
import { readNumberStorage, writeStorage } from '@/utils/storage';
import OfficeHudHeader from '@/components/OfficeHudHeader.vue';
import OfficeCanvas from '@/components/OfficeCanvas.vue';
import AgentChatPanel from '@/components/AgentChatPanel.vue';
import PromptConsole from '@/components/PromptConsole.vue';
import ProviderSelectScreen from '@/components/ProviderSelectScreen.vue';
import ModelGuideModal from '@/components/ModelGuideModal.vue';
import HandoverModal from '@/components/HandoverModal.vue';
import TeamRosterModal from '@/components/TeamRosterModal.vue';
import TokenUsageModal from '@/components/TokenUsageModal.vue';
import SessionManagerModal from '@/components/SessionManagerModal.vue';
import MobileUploadQrModal from '@/components/MobileUploadQrModal.vue';

const STORAGE_LEFT_W = 'agent_office_cli_left_w';
const STORAGE_TOP_H = 'agent_office_cli_top_h';

const store = useOfficeStore();

const workspaceRef = ref(null);
const rightPaneRef = ref(null);
const healthGuideRef = ref(null);
const showHealthGuide = ref(false);
const isDraggingV = ref(false);
const isDraggingH = ref(false);

const leftWidthPct = ref(readNumberStorage(STORAGE_LEFT_W, 50, 28, 72));
const topHeightPct = ref(readNumberStorage(STORAGE_TOP_H, 60, 35, 80));
const selectedMapConvId = ref('');

const currentAgent = computed(() => store.selectedAgent || {
  id: 'Master',
  name: 'Master',
  role: 'Team Lead / PM',
  state: 'IDLE',
  convId: null,
  fileSizeMB: 0,
  currentTool: '-',
  currentTask: '-',
  currentTaskSummary: '-',
  logs: [],
  isDynamicWorker: false
});

const healthMeta = computed(() =>
  getHealthMeta(currentAgent.value.fileSizeMB, Boolean(currentAgent.value.convId))
);

watch(
  () => currentAgent.value.convId,
  nextConvId => {
    selectedMapConvId.value = nextConvId || '';
  },
  { immediate: true }
);

const isCurrentAgentWorking = computed(() =>
  Boolean(
    currentAgent.value.cliRunning
    || currentAgent.value.state === 'WORKING'
  )
);

// 같은 서재(에이전트) 소속 세션 탭끼리 인접 정렬해 하위 업무 흐름을 한눈에 구분
const groupedOfficeAgents = computed(() => {
  const list = Array.isArray(store.officeAgents) ? store.officeAgents : [];
  const groups = new Map();
  const order = [];
  for (let i = 0; i < list.length; i++) {
    const ag = list[i];
    if (!ag) continue;
    const key = ag.shelfName ? `shelf:${ag.shelfName}` : '__unassigned__';
    if (!groups.has(key)) {
      groups.set(key, []);
      if (key !== '__unassigned__') order.push(key);
    }
    groups.get(key).push(ag);
  }
  if (groups.has('__unassigned__')) order.push('__unassigned__');
  const sorted = [];
  for (let i = 0; i < order.length; i++) {
    sorted.push(...groups.get(order[i]));
  }
  return sorted;
});

function getTabParts(agent) {
  if (!agent) return { shelfBadge: '', label: '' };
  const shelf = String(agent.shelfName || '').trim();
  const fullName = String(agent.name || agent.id || '').trim();
  if (!shelf || fullName === shelf) {
    return { shelfBadge: '', label: fullName };
  }
  const prefixDot = `${shelf} · `;
  const subLabel = fullName.startsWith(prefixDot) ? fullName.slice(prefixDot.length).trim() : fullName;
  return {
    shelfBadge: shelf,
    label: subLabel || fullName
  };
}

const selectableSessions = computed(() =>
  (store.sessions || []).filter(s => !s.archived || s.convId === selectedMapConvId.value)
);

function normalizeWsPath(rawPath) {
  return String(rawPath || '').trim().replace(/[\\/]+$/, '').toLowerCase();
}

function formatSessionOptionLabel(s) {
  const working = s.isWorking ? '[작업중] ' : '';
  const alias = typeof s.alias === 'string' ? s.alias.trim() : '';
  const preview = typeof s.titlePreview === 'string' ? s.titlePreview.replace(/\s+/g, ' ').trim() : '';
  const label = alias
    ? `[${alias.slice(0, 24)}]`
    : (preview ? preview.slice(0, 26) : '이름 없음');
  return `${working}${label} (${s.fileSizeMB}MB · ${s.convId.slice(0, 6)})`;
}

const sessionGroups = computed(() => {
  const activeWs = String(currentAgent.value.workspacePath || store.targetWorkspace || '').trim();
  const activeKey = normalizeWsPath(activeWs);
  const current = [];
  const otherMap = new Map();
  const unknown = [];

  for (const s of selectableSessions.value) {
    const wsRaw = String(s.workspacePath || '').trim();
    const wsKey = normalizeWsPath(wsRaw);
    if (!wsKey) {
      unknown.push(s);
      continue;
    }
    const isCurrent = Boolean(
      activeKey && (wsKey === activeKey || wsKey.startsWith(`${activeKey}\\`) || wsKey.startsWith(`${activeKey}/`))
    );
    if (isCurrent) {
      current.push(s);
      continue;
    }
    let grp = otherMap.get(wsKey);
    if (!grp) {
      grp = { key: wsKey, label: wsRaw, items: [] };
      otherMap.set(wsKey, grp);
    }
    grp.items.push(s);
  }

  return {
    currentLabel: activeWs || '현재 워크스페이스',
    current,
    others: Array.from(otherMap.values()),
    unknown
  };
});

const hudInfo = computed(() => ({
  bridgeConnected: store.bridgeConnected,
  bridgeVersion: store.bridgeVersion,
  instanceProfile: store.instanceProfile,
  providerId: store.activeProvider,
  providerName: (store.providerCapabilities && store.providerCapabilities.name) || 'ANTIGRAVITY',
  accountInfo: store.accountInfo,
  targetWorkspace: store.targetWorkspace,
  tokenSummary: store.tokenSummary,
  activeTeamCount: store.activeAgentIds.length,
  allAgentsCount: store.allAgents.length
}));

const canvasState = computed(() => ({
  agents: store.officeAgents,
  desks: store.physicalDesks,
  selectedAgentId: store.selectedAgentId,
  hoveredAgentId: store.hoveredAgentId,
  packets: store.packets,
  pipelineStats: store.pipelineStats,
  libraryShelves: (store.allAgents || []).filter(
    a => a && (a.source !== 'preset' || a.hasRule || a.hasHandover)
  )
}));

const chatPanelData = computed(() => ({
  agent: currentAgent.value,
  agents: store.officeAgents.filter(a => !a.isDynamicWorker),
  messages: store.activeSessionMessages,
  messagesHasMore: store.activeSessionHasMore,
  messagesTotalCount: store.activeSessionTotalCount,
  sessionUsage: store.activeSessionUsage,
  messagesLoading: store.messagesLoading,
  activeStream: store.activeStream,
  abortedTurn: store.activeAbortedTurn,
  rawStreamLogs: store.activeRawStreamLogs,
  targetWorkspace: store.targetWorkspace,
  skills: store.skills,
  modules: store.modules,
  cliCommand: (store.providerCapabilities && store.providerCapabilities.cliCommand) || 'agy',
  errorExplainMode: store.errorExplainMode,
  errorExplanations: store.errorExplanations,
  filePreview: store.filePreview,
  activeTab: store.activeTabByAgent[currentAgent.value.id] || currentAgent.value.defaultTab || 'chat',
  workflowForm: store.workflowFormByAgent[currentAgent.value.id] || {},
  workflowPhotos: store.workflowPhotosByAgent[currentAgent.value.id] || [],
  uploadingAttachments: Boolean(store.uploadingAttachmentsByAgent[currentAgent.value.id]),
  isBusy: Boolean(store.submittingByAgent[currentAgent.value.id] || currentAgent.value.state === 'WORKING')
}));

const providerScreenData = computed(() => ({
  providers: store.providers,
  activeProvider: store.activeProvider,
  targetWorkspace: store.targetWorkspace,
  loading: store.providersLoading,
  switchingId: store.providerSwitchingId,
  error: store.lastError
}));

const modelGuideModalData = computed(() => ({
  visible: store.activeModal === 'modelGuide',
  providerId: store.activeProvider
}));

const handoverModalData = computed(() => ({
  visible: store.activeModal === 'handover',
  agent: currentAgent.value,
  isWorking: isCurrentAgentWorking.value,
  loading: store.handoverLoading,
  handover: store.handoverResult
}));

const consoleData = computed(() => ({
  agent: currentAgent.value,
  agents: store.officeAgents.filter(a => !a.isDynamicWorker),
  skills: store.skills,
  pendingPromptDraft: store.pendingPromptDraft,
  attachments: store.attachmentsByAgent[currentAgent.value.id] || [],
  uploadingAttachments: Boolean(store.uploadingAttachmentsByAgent[currentAgent.value.id]),
  models: store.models,
  capabilities: store.providerCapabilities,
  promptPrefs: store.promptPrefs,
  isSubmitting: Boolean(store.submittingByAgent[currentAgent.value.id]),
  handoverLoading: store.handoverLoading,
  lastError: store.lastError,
  errorExplainMode: store.errorExplainMode,
  errorExplanations: store.errorExplanations
}));

const rosterData = computed(() => ({
  targetWorkspace: store.targetWorkspace,
  workspaceMode: store.workspaceMode,
  rulesDir: store.rulesDir,
  candidateProjects: store.candidateProjects,
  allAgents: store.allAgents,
  activeAgentIds: store.activeAgentIds,
  presets: store.teamPresets,
  currentTeamExport: store.currentTeamExport,
  presetApplying: store.presetApplying,
  loading: store.rosterLoading,
  error: store.lastError
}));

const tokenModalData = computed(() => ({
  providerId: store.activeProvider,
  providerLabel: (store.providerCapabilities && store.providerCapabilities.label) || 'CLI',
  targetWorkspace: store.targetWorkspace,
  tokenSummary: store.tokenSummary,
  sessions: store.sessions,
  agents: store.agents
}));

const sessionModalData = computed(() => ({
  providerId: store.activeProvider,
  providerLabel: (store.providerCapabilities && store.providerCapabilities.label) || 'CLI',
  targetWorkspace: store.targetWorkspace,
  sessions: store.sessions,
  activeAgents: Object.values(store.agents || {}),
  manualMapping: store.manualMapping,
  sessionPreview: store.sessionPreview,
  error: store.lastError
}));

/**
 * 중앙 단방향 액션 핸들러
 * @author Jangsung
 * @param {Object} action
 */
function handleAction(action) {
  if (!action || !action.type) return;
  store.dispatchAction(action);
}

/**
 * 선택된 에이전트에 CLI 세션 수동 매핑 적용
 * @author Jangsung
 */
function applyManualMapping() {
  handleAction({
    type: 'UPDATE_MAPPING',
    payload: {
      agentId: currentAgent.value.id,
      convId: selectedMapConvId.value || null
    }
  });
}

function startVerticalResize(e) {
  e.preventDefault();
  isDraggingV.value = true;
}

function startHorizontalResize(e) {
  e.preventDefault();
  isDraggingH.value = true;
}

function onWindowMouseMove(e) {
  if (isDraggingV.value && workspaceRef.value) {
    const rect = workspaceRef.value.getBoundingClientRect();
    if (rect.width > 0) {
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      leftWidthPct.value = Math.min(72, Math.max(28, Math.round(pct * 10) / 10));
    }
  }
  if (isDraggingH.value && rightPaneRef.value) {
    const rect = rightPaneRef.value.getBoundingClientRect();
    // 상단 타이틀 바(42px)와 에이전트 스트립(38px)을 제외한 본문 영역 기준 비율 계산
    const contentTop = rect.top + 80;
    const contentHeight = rect.height - 80;
    if (contentHeight > 120) {
      const pct = ((e.clientY - contentTop) / contentHeight) * 100;
      topHeightPct.value = Math.min(82, Math.max(35, Math.round(pct * 10) / 10));
    }
  }
}

function onWindowMouseUp() {
  if (isDraggingV.value) {
    isDraggingV.value = false;
    writeStorage(STORAGE_LEFT_W, leftWidthPct.value);
  }
  if (isDraggingH.value) {
    isDraggingH.value = false;
    writeStorage(STORAGE_TOP_H, topHeightPct.value);
  }
}

function toggleHealthGuide() {
  showHealthGuide.value = !showHealthGuide.value;
}

async function startNewSessionOnCurrentDesk() {
  await store.dispatchAction({
    type: 'START_NEW_SESSION_ON_DESK',
    payload: { defaultTab: 'chat' }
  });
}

async function closeSessionTab(agent) {
  if (!agent || !agent.id) return;
  const isWorking = Boolean(agent.cliRunning || agent.state === 'WORKING');
  if (isWorking && !window.confirm(`'${agent.name || agent.id}' 작업이 실행 중입니다. 중단하고 탭을 닫을까요?`)) {
    return;
  }
  await store.dispatchAction({
    type: 'CLEAR_TASK_DESK',
    payload: { deskId: agent.id, archiveSession: false }
  });
}

async function clearSelectedTaskDesk() {
  const ag = currentAgent.value;
  if (!ag || !ag.isTaskDesk) return;
  if (isCurrentAgentWorking.value && !window.confirm(`'${ag.name}' 작업이 실행 중입니다. 중단하고 책상을 치울까요?`)) {
    return;
  }
  await store.dispatchAction({
    type: 'CLEAR_TASK_DESK',
    payload: { deskId: ag.id, archiveSession: true }
  });
}

function onDocumentPointerDown(e) {
  if (!showHealthGuide.value || !healthGuideRef.value) return;
  if (!healthGuideRef.value.contains(e.target)) {
    showHealthGuide.value = false;
  }
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape' && showHealthGuide.value) {
    showHealthGuide.value = false;
  }
}

onMounted(async () => {
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  document.addEventListener('mousedown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeydown);
  await store.fetchInitialData();
  store.connectStream();
  if (currentAgent.value.convId) {
    await store.dispatchAction({
      type: 'REFRESH_MESSAGES',
      payload: { convId: currentAgent.value.convId }
    });
  }
});

onUnmounted(() => {
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
  document.removeEventListener('mousedown', onDocumentPointerDown);
  document.removeEventListener('keydown', onDocumentKeydown);
  store.disconnectStream();
});
</script>

<style lang="scss">
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

html,
body,
#app {
  width: 100%;
  height: 100%;
  background-color: $bg-base;
  color: $text-primary;
  font-family: $font-sans;
  font-size: 13px;
  overflow: hidden;
}

* {
  scrollbar-width: thin;
  scrollbar-color: $border-strong $bg-base;
}

::-webkit-scrollbar {
  width: 7px;
  height: 7px;
}

::-webkit-scrollbar-track {
  background: $bg-base;
}

::-webkit-scrollbar-thumb {
  background: $border-strong;
  border-radius: 4px;

  &:hover {
    background: $navy-border;
  }
}
</style>

<style lang="scss" scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  background-color: $bg-base;
}

.bridge-outdated-banner {
  padding: 6px 14px;
  background-color: rgba(217, 119, 6, 0.16);
  border-bottom: 1px solid $term-warn;
  color: $term-yellow;
  font-size: 11.5px;
  line-height: 1.4;

  code {
    font-family: $font-mono;
    padding: 1px 4px;
    background-color: $bg-input;
    border-radius: 3px;
    color: $text-primary;
  }
}

.workspace-split {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.left-pane {
  min-width: 320px;
  height: 100%;
  display: flex;
  flex-shrink: 0;
}

.v-resizer {
  width: 6px;
  background-color: $bg-base;
  border-left: 1px solid $border-subtle;
  border-right: 1px solid $border-subtle;
  cursor: col-resize;
  flex-shrink: 0;

  &:hover,
  &.is-dragging {
    background-color: $state-working;
  }
}

.right-pane {
  flex: 1;
  min-width: 360px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: $term-bg;
  overflow: hidden;
}

.terminal-header {
  height: 40px;
  min-height: 40px;
  background-color: $term-bar;
  border-bottom: 1px solid $border-subtle;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.window-title {
  font-family: $font-mono;
  font-size: 12px;
  font-weight: 600;
  color: $text-secondary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.window-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.health-guide-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.health-badge {
  padding: 2px 7px;
  border-radius: 3px;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 600;

  &.health-ok {
    color: $term-green;
    background-color: rgba(16, 185, 129, 0.14);
  }
  &.health-warn {
    color: $term-yellow;
    background-color: rgba(217, 119, 6, 0.16);
  }
  &.health-danger {
    color: $term-danger;
    background-color: rgba(225, 29, 72, 0.18);
  }
  &.health-none {
    color: $text-muted;
    background-color: rgba(100, 116, 139, 0.14);
  }
}

.health-guide-btn {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid $border-strong;
  background-color: $bg-input;
  color: $text-secondary;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;

  &:hover,
  &.is-active {
    border-color: $state-working;
    color: $text-primary;
    background-color: $bg-elevated;
  }
}

.health-guide-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 300px;
  max-width: calc(100vw - 32px);
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 6px;
  padding: 10px 12px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.guide-popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid $border-subtle;
}

.guide-popover-title {
  font-size: 11.5px;
  font-weight: 700;
  color: $text-primary;
}

.guide-popover-close {
  border: none;
  background: transparent;
  color: $text-secondary;
  font-size: 14px;
  line-height: 1;
  padding: 2px 4px;
  cursor: pointer;

  &:hover {
    color: $text-primary;
  }
}

.guide-criteria-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.guide-criteria-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.guide-criteria-top {
  display: flex;
  align-items: center;
  gap: 7px;
}

.guide-threshold {
  font-family: $font-mono;
  font-size: 11px;
  font-weight: 600;
  color: $text-primary;
}

.guide-desc {
  font-size: 11px;
  line-height: 1.4;
  color: $text-secondary;
}

.header-terminate-btn {
  padding: 2px 8px;
  border-radius: 3px;
  border: 1px solid $state-danger;
  background-color: rgba(225, 29, 72, 0.2);
  color: $term-danger;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;

  &:hover {
    background-color: rgba(225, 29, 72, 0.35);
  }
}

.header-handover-btn {
  padding: 2px 8px;
  border-radius: 3px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-secondary;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
    color: $text-primary;
  }

  &.is-warn:not(:disabled) {
    border-color: $term-warn;
    color: $term-yellow;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.header-clear-desk-btn {
  padding: 2px 8px;
  border-radius: 3px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-secondary;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    border-color: $state-working;
    background-color: $navy-accent;
    color: $text-primary;
  }
}

.state-badge {
  padding: 2px 7px;
  border-radius: 3px;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 700;
  border: 1px solid $border-subtle;
  color: $text-secondary;

  &.state-working {
    color: $term-blue;
    border-color: $state-working;
  }
  &.state-done {
    color: $term-green;
    border-color: $state-done;
  }
  &.state-blocked {
    color: $term-yellow;
    border-color: $state-blocked;
  }
}

.agent-strip {
  min-height: 40px;
  padding: 6px 12px;
  background-color: $bg-surface;
  border-bottom: 1px solid $border-subtle;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.agent-tabs {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.agent-chip {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-secondary;
  font-family: $font-mono;
  font-size: 11px;
  cursor: pointer;

  &:hover {
    background-color: $bg-hover;
    color: $text-primary;
  }

  &.is-task-desk {
    border-style: dashed;
  }

  &.is-selected {
    background-color: $navy-accent;
    border-color: $navy-border;
    border-style: solid;
    color: $text-primary;
  }
}

.chip-shelf-badge {
  padding: 0 4px;
  border-radius: 3px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  color: $term-blue;
  font-size: 10px;
  font-weight: 700;
}

.chip-close {
  margin-left: 2px;
  padding: 0 3px;
  border-radius: 3px;
  color: $text-muted;
  font-size: 12px;
  line-height: 1;

  &:hover {
    background-color: $bg-elevated;
    color: $text-primary;
  }
}

.chip-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: $state-idle;

  &.state-working { background-color: $state-working; }
  &.state-done { background-color: $state-done; }
  &.state-blocked { background-color: $state-blocked; }
}

.session-mapper {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-left: auto;
  flex: 0 1 420px;
  min-width: 220px;
}

.map-select {
  flex: 1;
  min-width: 0;
  max-width: 340px;
  height: 28px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-secondary;
  padding: 3px 7px;
  font-family: $font-mono;
  font-size: 11px;
  outline: none;
}

.map-btn {
  flex-shrink: 0;
  padding: 4px 9px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11px;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
  }

  &.is-new-session {
    border-color: $navy-border;
    background-color: $navy-accent;

    &:hover:not(:disabled) {
      background-color: $navy-accent-hover;
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.right-top-pane {
  min-height: 160px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.h-resizer {
  height: 6px;
  background-color: $bg-base;
  border-top: 1px solid $border-subtle;
  border-bottom: 1px solid $border-subtle;
  cursor: row-resize;
  flex-shrink: 0;

  &:hover,
  &.is-dragging {
    background-color: $state-working;
  }
}

.right-bottom-pane {
  flex: 1;
  min-height: 215px;
  background-color: $bg-surface;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
</style>
