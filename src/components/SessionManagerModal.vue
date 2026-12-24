<template>
  <BaseModal
    :visible="visible"
    max-width="1180px"
    max-height="90vh"
    body-gap="10px"
    @close="closeModal"
  >
    <template #header>
      <span class="modal-title">세션 통합 관리 & 작업 현황 ({{ sessionData.providerLabel || 'CLI' }})</span>
      <span class="status-summary mono">
        작업 중 {{ workingCount }} · 활성 {{ activeCount }} · 보관 {{ archivedCount }}
      </span>
    </template>
        <!-- 필터 탭 & 검색 -->
        <div class="toolbar-row">
          <div class="filter-tabs">
            <button
              v-for="tab in filterTabs"
              :key="tab.id"
              type="button"
              :class="['filter-tab', { 'is-active': activeFilter === tab.id }]"
              @click="activeFilter = tab.id"
            >
              {{ tab.label }} ({{ tab.count }})
            </button>
          </div>

          <select v-model="selectedWsFilter" class="ws-filter-select">
            <option value="__all__">전체 경로</option>
            <option v-if="sessionData.targetWorkspace" value="__current__">현재 경로</option>
            <option v-for="ws in workspaceOptions" :key="ws" :value="ws">
              {{ ws }}
            </option>
          </select>

          <input
            v-model="searchQuery"
            type="text"
            class="search-input"
            placeholder="세션 ID, 제목, 경로, 에이전트 검색..."
          />
        </div>

        <!-- 일괄 선택 & 정리 액션 바 -->
        <div class="bulk-bar">
          <div class="bulk-left">
            <label class="check-all">
              <input
                type="checkbox"
                :checked="allFilteredSelected"
                :disabled="filteredSessions.length === 0"
                @change="toggleSelectAll"
              />
              <span>현재 목록 전체 ({{ selectedIds.length }}/{{ filteredSessions.length }})</span>
            </label>
            <button
              type="button"
              :class="['btn', 'btn-xs', { 'btn-filter-active': groupByAgent }]"
              title="에이전트(프로젝트)별로 세션을 묶어 보거나 시간순으로 나열합니다"
              @click="groupByAgent = !groupByAgent"
            >
              {{ groupByAgent ? '에이전트별 보기' : '시간순 보기' }}
            </button>
            <button
              type="button"
              :class="['btn', 'btn-xs', { 'btn-filter-active': showDetailFilters || activeDetailCount > 0 }]"
              @click="showDetailFilters = !showDetailFilters"
            >
              상세 조건{{ activeDetailCount > 0 ? ` (${activeDetailCount})` : '' }}
            </button>
            <button
              v-if="activeDetailCount > 0"
              type="button"
              class="btn btn-xs"
              @click="resetDetailFilters"
            >
              조건 초기화
            </button>
          </div>

          <div class="bulk-right">
            <button
              type="button"
              class="btn btn-xs"
              :disabled="selectedIds.length === 0"
              @click="bulkArchive(true)"
            >
              선택 보관(숨김)
            </button>
            <button
              type="button"
              class="btn btn-xs"
              :disabled="selectedIds.length === 0"
              @click="bulkArchive(false)"
            >
              선택 복원
            </button>
            <button
              type="button"
              class="btn btn-xs btn-danger"
              :disabled="selectedIds.length === 0"
              @click="requestDelete(selectedIds)"
            >
              선택 영구 삭제
            </button>
          </div>
        </div>

        <!-- 상세 조건 필터 패널 (용량·토큰) -->
        <div v-if="showDetailFilters" class="detail-filter-panel">
          <div class="df-grid">
            <div class="df-field">
              <span class="df-label">용량 범위 (MB)</span>
              <div class="df-range">
                <input
                  v-model="detailFilters.minSizeMB"
                  type="number"
                  min="0"
                  step="0.01"
                  class="df-input mono"
                  placeholder="최소 MB"
                />
                <span class="df-sep">~</span>
                <input
                  v-model="detailFilters.maxSizeMB"
                  type="number"
                  min="0"
                  step="0.01"
                  class="df-input mono"
                  placeholder="최대 MB"
                />
              </div>
              <div class="df-presets">
                <button type="button" class="preset-chip" @click="applySizePreset('', '')">전체</button>
                <button type="button" class="preset-chip" @click="applySizePreset('', '0.05')">≤0.05MB</button>
                <button type="button" class="preset-chip" @click="applySizePreset('0.05', '5')">0.05~5MB</button>
                <button type="button" class="preset-chip" @click="applySizePreset('5', '')">≥5MB</button>
              </div>
            </div>

            <div class="df-field">
              <span class="df-label">토큰 사용량</span>
              <div class="df-range">
                <input
                  v-model="detailFilters.minTokens"
                  type="number"
                  min="0"
                  step="1000"
                  class="df-input mono"
                  placeholder="최소 토큰"
                />
                <span class="df-sep">~</span>
                <input
                  v-model="detailFilters.maxTokens"
                  type="number"
                  min="0"
                  step="1000"
                  class="df-input mono"
                  placeholder="최대 토큰"
                />
              </div>
              <div class="df-presets">
                <button type="button" class="preset-chip" @click="applyTokenPreset('', '')">전체</button>
                <button type="button" class="preset-chip" @click="applyTokenPreset('0', '0')">0 (없음)</button>
                <button type="button" class="preset-chip" @click="applyTokenPreset('10000', '')">≥10K</button>
                <button type="button" class="preset-chip" @click="applyTokenPreset('100000', '')">≥100K</button>
                <button type="button" class="preset-chip" @click="applyTokenPreset('1000000', '')">≥1M</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 오류 메시지 표시 -->
        <div v-if="sessionData.error" class="modal-error-banner">
          {{ sessionData.error }}
        </div>

        <!-- 영구 삭제 2단계 인라인 확인 바 -->
        <div v-if="pendingDeleteIds.length > 0" ref="confirmBarRef" class="confirm-bar">
          <span>
            선택한 <strong>{{ pendingDeleteIds.length }}개</strong> 세션을 디스크에서 영구 삭제할까요? (복구 불가)
          </span>
          <div class="confirm-actions">
            <button type="button" class="btn btn-xs btn-danger" @click="confirmDelete">영구 삭제 확정</button>
            <button type="button" class="btn btn-xs" @click="pendingDeleteIds = []">취소</button>
          </div>
        </div>

        <!-- 좌/우 분할 패널: 좌측 세션 목록 + 우측 매핑 없는 대화 미리보기 -->
        <div class="session-split">
          <div class="session-list">
            <template v-for="grp in displayedSessionGroups" :key="grp.key">
              <button
                v-if="groupByAgent"
                type="button"
                class="session-group-header"
                @click="toggleGroupCollapse(grp.key)"
              >
                <span class="group-caret mono">{{ collapsedGroups.has(grp.key) ? '▸' : '▾' }}</span>
                <span class="group-title">{{ grp.label }}</span>
                <span class="group-count mono">{{ grp.items.length }}</span>
              </button>
              <template v-if="!groupByAgent || !collapsedGroups.has(grp.key)">
            <div
              v-for="s in grp.items"
              :key="s.convId"
              :class="[
                'session-row',
                {
                  'is-working': s.isWorking,
                  'is-archived': s.archived,
                  'is-previewing': previewData.convId === s.convId
                }
              ]"
            >
            <div class="row-check">
              <input
                type="checkbox"
                :checked="selectedSet.has(s.convId)"
                @change="toggleSelectOne(s.convId)"
              />
            </div>

            <div class="row-main">
              <div class="row-top">
                <span :class="['state-pill', `state-${(s.state || 'IDLE').toLowerCase()}`]">
                  {{ s.state }}
                </span>
                <span v-if="s.isWorking" :class="['origin-pill', s.isManagedRunning ? 'is-managed' : 'is-external']">
                  {{ s.isManagedRunning ? `웹 실행 (PID ${s.pid || '-'})` : '외부 활성' }}
                </span>
                <span v-if="s.taskDeskId" class="origin-pill is-task-desk-pill">업무 책상: {{ s.taskDeskTitle }}</span>
                <span v-if="s.archived" class="origin-pill is-archived-pill">보관됨</span>

                <template v-if="editingAliasId === s.convId">
                  <input
                    v-model="aliasDraft"
                    type="text"
                    class="alias-input"
                    placeholder="세션 별칭 입력..."
                    @keydown.enter="saveAlias(s)"
                    @keydown.escape="editingAliasId = ''"
                  />
                  <button type="button" class="btn btn-xs btn-primary" @click="saveAlias(s)">저장</button>
                  <button type="button" class="btn btn-xs" @click="editingAliasId = ''">취소</button>
                </template>
                <template v-else>
                  <span class="row-title" :title="s.titlePreview">
                    {{ s.alias || s.titlePreview || s.convId.slice(0, 8) }}
                  </span>
                  <button
                    type="button"
                    class="btn-link"
                    title="별칭 지정/수정"
                    @click="startEditAlias(s)"
                  >
                    이름 변경
                  </button>
                </template>
              </div>

              <div class="row-meta mono">
                <span>ID: {{ s.convId.slice(0, 8) }}</span>
                <span>· 경로: {{ s.workspacePath || '-' }}</span>
                <span>· 용량: {{ s.fileSizeMB }}MB</span>
                <span v-if="s.tokenUsage && s.tokenUsage.totalTokens > 0">
                  · 토큰: {{ formatTokens(s.tokenUsage.totalTokens) }}
                </span>
                <span>· 최근: {{ formatElapsed(s.lastActiveIso) }}</span>
              </div>
            </div>

            <div class="row-controls">
              <!-- 작업 중일 때 즉시 세션 종료 -->
              <button
                v-if="s.isWorking"
                type="button"
                class="btn btn-xs btn-danger"
                title="실행 중인 세션 프로세스 종료 또는 작업 상태 해제"
                @click="terminateSession(s)"
              >
                세션 종료
              </button>

              <button
                type="button"
                class="btn btn-xs"
                @click="previewSession(s)"
              >
                내용 보기
              </button>

              <button
                type="button"
                class="btn btn-xs"
                @click="toggleArchive(s)"
              >
                {{ s.archived ? '복원' : '보관' }}
              </button>

              <button
                type="button"
                class="btn btn-xs btn-danger-ghost"
                title="세션 파일 영구 삭제"
                @click="requestDelete([s.convId])"
              >
                삭제
              </button>
            </div>
          </div>

          <div v-if="filteredSessions.length === 0" class="empty-box">
            조건에 해당하는 세션이 없습니다.
          </div>
              </template>
            </template>
          </div>

          <!-- 우측: 매핑 없이 세션 대화 내용 바로 확인 패널 -->
          <aside class="session-preview-pane">
            <div v-if="!previewData.convId" class="preview-empty">
              좌측 세션의 [내용 보기]를 누르면 에이전트 연결 없이 대화 내역을 바로 확인할 수 있습니다.
            </div>
            <template v-else>
              <div class="preview-head">
                <div class="preview-title-wrap">
                  <span class="preview-title">{{ previewData.title }}</span>
                  <span class="preview-id mono">{{ previewData.convId.slice(0, 8) }}</span>
                </div>
                <div class="preview-head-actions">
                  <button
                    v-if="previewSessionItem"
                    type="button"
                    class="btn btn-xs"
                    @click="toggleArchive(previewSessionItem)"
                  >
                    {{ previewSessionItem.archived ? '복원' : '보관' }}
                  </button>
                  <button
                    v-if="previewSessionItem"
                    type="button"
                    class="btn btn-xs btn-danger-ghost"
                    @click="requestDelete([previewSessionItem.convId])"
                  >
                    삭제
                  </button>
                  <button type="button" class="btn btn-xs" @click="closePreview">닫기</button>
                </div>
              </div>

              <div v-if="previewData.loading" class="preview-empty">대화 내역을 불러오는 중...</div>
              <div v-else-if="previewData.error" class="preview-error">{{ previewData.error }}</div>
              <div v-else-if="previewMessages.length === 0" class="preview-empty">표시할 대화 내용이 없습니다.</div>
              <div v-else class="preview-messages">
                <div
                  v-for="m in previewMessages"
                  :key="m.id"
                  :class="['preview-msg', m.role === 'user' ? 'is-user' : (m.isError ? 'is-error' : 'is-assistant')]"
                >
                  <div class="preview-msg-role mono">
                    {{ m.role === 'user' ? 'USER' : (m.isError ? 'ERROR' : 'RESPONSE') }}
                  </div>
                  <div class="preview-msg-body">{{ m.content }}</div>
                </div>
              </div>
            </template>
          </aside>
        </div>

        <div v-if="sessionData.error" class="error-box">{{ sessionData.error }}</div>

    <template #footer>
      <span class="footer-note">
        [보관] 처리한 세션은 디스크 파일을 유지한 채 매핑 드롭다운과 오피스 워커에서 숨겨집니다.
      </span>
      <button type="button" class="btn btn-primary" @click="closeModal">닫기</button>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick } from 'vue';
import BaseModal from '@/components/BaseModal.vue';

const props = defineProps({
  visible: {
    type: Boolean,
    default: false
  },
  sessionData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);

const activeFilter = ref('active');
const selectedWsFilter = ref('__all__');
const searchQuery = ref('');
const showDetailFilters = ref(false);
const detailFilters = reactive({
  minSizeMB: '',
  maxSizeMB: '',
  minTokens: '',
  maxTokens: ''
});
const selectedIds = ref([]);
const pendingDeleteIds = ref([]);
const confirmBarRef = ref(null);
const editingAliasId = ref('');
const aliasDraft = ref('');

watch(
  () => props.visible,
  isVis => {
    if (isVis) {
      pendingDeleteIds.value = [];
      editingAliasId.value = '';
    }
  }
);

const allSessions = computed(() =>
  Array.isArray(props.sessionData.sessions) ? props.sessionData.sessions : []
);

const workingCount = computed(() => allSessions.value.filter(s => s.isWorking).length);
const activeCount = computed(() => allSessions.value.filter(s => !s.archived).length);
const archivedCount = computed(() => allSessions.value.filter(s => s.archived).length);
const unassignedCount = computed(() => allSessions.value.filter(s => !s.archived && !s.role && !s.taskDeskId).length);

const filterTabs = computed(() => [
  { id: 'active', label: '활성 세션', count: activeCount.value },
  { id: 'working', label: '작업 중', count: workingCount.value },
  { id: 'unassigned', label: '미할당', count: unassignedCount.value },
  { id: 'archived', label: '보관됨', count: archivedCount.value },
  { id: 'all', label: '전체', count: allSessions.value.length }
]);

function parseOptionalNumber(raw) {
  if (raw === '' || raw === null || raw === undefined) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

const activeDetailCount = computed(() => {
  let count = 0;
  if (parseOptionalNumber(detailFilters.minSizeMB) !== null || parseOptionalNumber(detailFilters.maxSizeMB) !== null) count += 1;
  if (parseOptionalNumber(detailFilters.minTokens) !== null || parseOptionalNumber(detailFilters.maxTokens) !== null) count += 1;
  return count;
});

const workspaceOptions = computed(() => {
  const set = new Set();
  for (const s of allSessions.value) {
    if (s && s.workspacePath) set.add(s.workspacePath);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
});

const previewData = computed(() =>
  (props.sessionData && props.sessionData.sessionPreview) || { convId: '', title: '', loading: false, messages: [], error: '' }
);

const previewSessionItem = computed(() =>
  previewData.value.convId ? allSessions.value.find(s => s.convId === previewData.value.convId) || null : null
);

const previewMessages = computed(() => {
  const list = Array.isArray(previewData.value.messages) ? previewData.value.messages : [];
  return list.filter(m => m && (m.role === 'user' || Boolean(m.content)));
});

function normalizeWs(p) {
  return String(p || '').trim().replace(/[\\/]+$/, '').toLowerCase();
}

const filteredSessions = computed(() => {
  const q = (searchQuery.value || '').trim().toLowerCase();
  const minSize = parseOptionalNumber(detailFilters.minSizeMB);
  const maxSize = parseOptionalNumber(detailFilters.maxSizeMB);
  const minTok = parseOptionalNumber(detailFilters.minTokens);
  const maxTok = parseOptionalNumber(detailFilters.maxTokens);
  const curWsKey = normalizeWs(props.sessionData && props.sessionData.targetWorkspace);

  return allSessions.value.filter(s => {
    if (activeFilter.value === 'active' && s.archived) return false;
    if (activeFilter.value === 'working' && !s.isWorking) return false;
    if (activeFilter.value === 'unassigned' && (s.archived || s.role || s.taskDeskId)) return false;
    if (activeFilter.value === 'archived' && !s.archived) return false;

    if (selectedWsFilter.value === '__current__') {
      const sKey = normalizeWs(s.workspacePath);
      if (!curWsKey || !sKey || (sKey !== curWsKey && !sKey.startsWith(`${curWsKey}\\`) && !sKey.startsWith(`${curWsKey}/`))) {
        return false;
      }
    } else if (selectedWsFilter.value !== '__all__') {
      if (normalizeWs(s.workspacePath) !== normalizeWs(selectedWsFilter.value)) return false;
    }

    const sizeMB = Number(s.fileSizeMB || 0);
    if (minSize !== null && sizeMB < minSize) return false;
    if (maxSize !== null && sizeMB > maxSize) return false;

    const totalTokens = Number((s.tokenUsage && s.tokenUsage.totalTokens) || 0);
    if (minTok !== null && totalTokens < minTok) return false;
    if (maxTok !== null && totalTokens > maxTok) return false;

    if (!q) return true;
    const hay = [
      s.convId,
      s.alias,
      s.titlePreview,
      s.workspacePath,
      s.role,
      s.roleLabel
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
});

const groupByAgent = ref(true);
const collapsedGroups = reactive(new Set());

function toggleGroupCollapse(groupKey) {
  if (collapsedGroups.has(groupKey)) {
    collapsedGroups.delete(groupKey);
  } else {
    collapsedGroups.add(groupKey);
  }
}

const displayedSessionGroups = computed(() => {
  const list = filteredSessions.value;
  if (!groupByAgent.value) {
    return [{ key: '__all__', label: '전체', items: list }];
  }
  const map = new Map();
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const label = (s && s.roleLabel)
      ? s.roleLabel
      : (s && s.role && !String(s.role).startsWith('task_') ? s.role : '미분류 / 기타');
    const key = label === '미분류 / 기타' ? '__unassigned__' : `agent:${label}`;
    if (!map.has(key)) {
      map.set(key, { key, label, items: [] });
    }
    map.get(key).items.push(s);
  }
  const groups = Array.from(map.values());
  groups.sort((a, b) => {
    if (a.key === '__unassigned__') return 1;
    if (b.key === '__unassigned__') return -1;
    return a.label.localeCompare(b.label);
  });
  return groups;
});

const selectedSet = computed(() => new Set(selectedIds.value));

const allFilteredSelected = computed(() => {
  if (filteredSessions.value.length === 0) return false;
  return filteredSessions.value.every(s => selectedSet.value.has(s.convId));
});

function formatTokens(n) {
  const num = Number(n) || 0;
  if (num >= 1000000) return `${(num / 1000000).toFixed(2)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
  return String(num);
}

function formatElapsed(isoStr) {
  if (!isoStr) return '-';
  const ms = new Date(isoStr).getTime();
  if (!Number.isFinite(ms)) return '-';
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60) return '방금';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return `${Math.floor(hr / 24)}일 전`;
}

function toggleSelectOne(convId) {
  if (selectedSet.value.has(convId)) {
    selectedIds.value = selectedIds.value.filter(id => id !== convId);
  } else {
    selectedIds.value = selectedIds.value.concat(convId);
  }
}

function toggleSelectAll() {
  if (allFilteredSelected.value) {
    const visibleSet = new Set(filteredSessions.value.map(s => s.convId));
    selectedIds.value = selectedIds.value.filter(id => !visibleSet.has(id));
  } else {
    const next = new Set(selectedIds.value);
    for (const s of filteredSessions.value) next.add(s.convId);
    selectedIds.value = Array.from(next);
  }
}

function applySizePreset(minVal, maxVal) {
  detailFilters.minSizeMB = minVal;
  detailFilters.maxSizeMB = maxVal;
}

function applyTokenPreset(minVal, maxVal) {
  detailFilters.minTokens = minVal;
  detailFilters.maxTokens = maxVal;
}

function resetDetailFilters() {
  detailFilters.minSizeMB = '';
  detailFilters.maxSizeMB = '';
  detailFilters.minTokens = '';
  detailFilters.maxTokens = '';
}

function startEditAlias(s) {
  editingAliasId.value = s.convId;
  aliasDraft.value = s.alias || '';
}

function saveAlias(s) {
  emit('action', {
    type: 'UPDATE_SESSION_META',
    payload: { convId: s.convId, alias: aliasDraft.value.trim() }
  });
  editingAliasId.value = '';
}

function toggleArchive(s) {
  emit('action', {
    type: 'UPDATE_SESSION_META',
    payload: { convId: s.convId, archived: !s.archived }
  });
}

function bulkArchive(archived) {
  if (selectedIds.value.length === 0) return;
  emit('action', {
    type: 'UPDATE_SESSION_META',
    payload: { convIds: [...selectedIds.value], archived }
  });
  selectedIds.value = [];
}

function terminateSession(s) {
  emit('action', {
    type: 'TERMINATE_SESSION',
    payload: { convId: s.convId, agentId: s.runningAgentId || s.role || null }
  });
}

function requestDelete(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  pendingDeleteIds.value = [...ids];
  nextTick(() => {
    if (confirmBarRef.value && typeof confirmBarRef.value.scrollIntoView === 'function') {
      confirmBarRef.value.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
}

function confirmDelete() {
  if (pendingDeleteIds.value.length === 0) return;
  const targets = [...pendingDeleteIds.value];
  pendingDeleteIds.value = [];
  selectedIds.value = selectedIds.value.filter(id => !targets.includes(id));
  if (previewData.value.convId && targets.includes(previewData.value.convId)) {
    closePreview();
  }
  emit('action', {
    type: 'DELETE_SESSIONS',
    payload: { convIds: targets }
  });
}

function previewSession(s) {
  if (!s || !s.convId) return;
  emit('action', {
    type: 'PREVIEW_SESSION_MESSAGES',
    payload: {
      convId: s.convId,
      title: s.alias || s.titlePreview || s.convId.slice(0, 8)
    }
  });
}

function closePreview() {
  emit('action', { type: 'CLOSE_SESSION_PREVIEW' });
}

function closeModal() {
  emit('action', { type: 'CLOSE_SESSION_PREVIEW' });
  emit('action', { type: 'CLOSE_MODAL' });
}
</script>

<style lang="scss" scoped>
.modal-title {
  font-size: 14px;
  font-weight: 700;
  color: $text-primary;
}

.status-summary {
  font-size: 11px;
  color: $term-blue;
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.filter-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.filter-tab {
  padding: 4px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11.5px;
  cursor: pointer;

  &:hover {
    color: $text-primary;
  }

  &.is-active {
    background-color: $navy-accent;
    border-color: $navy-border;
    color: $text-primary;
    font-weight: 600;
  }
}

.search-input {
  width: 240px;
  max-width: 100%;
  padding: 5px 9px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11.5px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }
}

.bulk-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  flex-wrap: wrap;
}

.bulk-left,
.bulk-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.check-all {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: $text-secondary;
  cursor: pointer;
}

.modal-error-banner {
  padding: 7px 11px;
  background-color: $bg-error-box;
  border: 1px solid $border-error-box;
  border-radius: 4px;
  color: $term-danger;
  font-size: 12px;
}

.confirm-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  background-color: $bg-error-box;
  border: 1px solid $state-danger;
  border-radius: 4px;
  color: $term-danger;
  font-size: 12px;
}

.confirm-actions {
  display: flex;
  gap: 6px;
}

.session-split {
  display: grid;
  grid-template-columns: 1.3fr 1fr;
  gap: 10px;
  min-height: 360px;
  max-height: 460px;
}

.session-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  min-width: 0;
}

.ws-filter-select {
  max-width: 220px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  padding: 5px 8px;
  font-size: 11.5px;
  outline: none;
}

.session-group-header {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 9px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11.5px;
  font-weight: 700;
  text-align: left;
  cursor: pointer;

  &:hover {
    background-color: $bg-hover;
  }
}

.group-caret {
  color: $text-muted;
  font-size: 10px;
}

.group-title {
  color: $term-blue;
}

.group-count {
  margin-left: auto;
  padding: 0 5px;
  border-radius: 3px;
  background-color: $bg-input;
  color: $text-secondary;
  font-size: 10.5px;
}

.session-preview-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  overflow: hidden;
}

.preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background-color: $bg-header;
  border-bottom: 1px solid $border-subtle;
}

.preview-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.preview-title {
  font-size: 12px;
  font-weight: 700;
  color: $text-primary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preview-id {
  font-size: 10.5px;
  color: $text-muted;
  flex-shrink: 0;
}

.preview-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.preview-empty {
  padding: 20px 14px;
  font-size: 12px;
  color: $text-muted;
  text-align: center;
  line-height: 1.5;
}

.preview-error {
  padding: 12px;
  font-size: 12px;
  color: $term-danger;
}

.preview-messages {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-msg {
  padding: 7px 9px;
  border-radius: 4px;
  border: 1px solid $border-subtle;
  background-color: $bg-surface;

  &.is-user {
    border-left: 3px solid $term-blue;
  }

  &.is-assistant {
    border-left: 3px solid $term-green;
  }

  &.is-error {
    border-left: 3px solid $term-danger;
  }
}

.preview-msg-role {
  font-size: 10px;
  font-weight: 700;
  color: $text-muted;
  margin-bottom: 3px;
}

.preview-msg-body {
  font-size: 11.5px;
  line-height: 1.45;
  color: $text-primary;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
}

.session-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 4px;

  &.is-working {
    border-color: $state-working;
    background-color: rgba(59, 130, 246, 0.08);
  }

  &.is-archived {
    opacity: 0.72;
  }

  &.is-previewing {
    border-color: $term-blue;
    background-color: rgba(56, 189, 248, 0.08);
  }
}

.row-check {
  flex-shrink: 0;
}

.row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.row-top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.state-pill {
  padding: 1px 6px;
  border-radius: 3px;
  font-family: $font-mono;
  font-size: 10px;
  font-weight: 700;
  border: 1px solid $border-subtle;
  color: $text-muted;

  &.state-working { color: $term-blue; border-color: $state-working; }
  &.state-done { color: $term-green; border-color: $state-done; }
  &.state-blocked { color: $term-yellow; border-color: $state-blocked; }
}

.origin-pill {
  padding: 1px 6px;
  border-radius: 3px;
  font-family: $font-mono;
  font-size: 10px;
  font-weight: 600;

  &.is-managed {
    color: $term-blue;
    background-color: rgba(56, 189, 248, 0.14);
  }
  &.is-external {
    color: $term-yellow;
    background-color: rgba(217, 119, 6, 0.14);
  }
  &.is-task-desk-pill {
    color: $text-primary;
    background-color: $navy-accent;
    border: 1px solid $navy-border;
  }
  &.is-archived-pill {
    color: $text-secondary;
    background-color: rgba(100, 116, 139, 0.18);
  }
}

.row-title {
  font-size: 12px;
  font-weight: 600;
  color: $text-primary;
  max-width: 360px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.btn-link {
  border: none;
  background: transparent;
  color: $text-muted;
  font-size: 10.5px;
  cursor: pointer;
  text-decoration: underline;

  &:hover {
    color: $term-blue;
  }
}

.alias-input {
  padding: 2px 6px;
  background-color: $bg-input;
  border: 1px solid $state-working;
  border-radius: 3px;
  color: $text-primary;
  font-size: 11.5px;
  width: 180px;
  outline: none;
}

.row-meta {
  font-size: 10.5px;
  color: $text-muted;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.row-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.empty-box {
  text-align: center;
  padding: 24px;
  color: $text-muted;
  font-size: 12px;
}

.error-box {
  padding: 8px 10px;
  background-color: rgba(225, 29, 72, 0.14);
  border: 1px solid $state-danger;
  border-radius: 4px;
  color: $term-danger;
  font-size: 12px;
}

.modal-footer {
  padding: 10px 16px;
  background-color: $bg-header;
  border-top: 1px solid $border-subtle;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.footer-note {
  font-size: 11px;
  color: $text-muted;
}

.mono { font-family: $font-mono; }

.btn {
  padding: 6px 13px;
  border-radius: 4px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-primary;
  font-size: 12px;
  cursor: pointer;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.btn-sm { padding: 4px 9px; font-size: 11px; }
.btn-xs { padding: 3px 8px; font-size: 11px; }
.btn-filter-active {
  background-color: $navy-accent;
  border-color: $state-working;
  color: $text-primary;
}

.detail-filter-panel {
  padding: 10px 12px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
}

.df-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.df-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.df-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
}

.df-range {
  display: flex;
  align-items: center;
  gap: 5px;
}

.df-input {
  flex: 1;
  min-width: 0;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-primary;
  padding: 4px 6px;
  font-size: 11px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }
}

.df-sep {
  color: $text-muted;
  font-size: 11px;
}

.df-presets {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.preset-chip {
  padding: 2px 6px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  color: $text-secondary;
  font-family: $font-mono;
  font-size: 10.5px;
  cursor: pointer;

  &:hover {
    border-color: $state-working;
    color: $text-primary;
  }
}

.btn-primary { background-color: $navy-accent; border-color: $navy-border; }
.btn-danger {
  background-color: rgba(225, 29, 72, 0.22);
  border-color: $state-danger;
  color: $term-danger;
}
.btn-danger-ghost {
  color: $term-danger;
  border-color: rgba(225, 29, 72, 0.38);
}
</style>
