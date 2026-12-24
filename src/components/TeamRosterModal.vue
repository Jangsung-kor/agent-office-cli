<template>
  <BaseModal
    :visible="visible"
    title="서재"
    max-width="840px"
    max-height="90vh"
    body-gap="14px"
    @close="closeModal"
  >
    <template #header-actions>
      <button
        type="button"
        :class="['btn', 'btn-sm', { 'is-active-preset': showRuleHelp }]"
        title="폴더에서 서재 영역을 자동으로 찾는 기준 안내"
        @click="showRuleHelp = !showRuleHelp"
      >
        자동 인식 기준 ?
      </button>
      <button
        type="button"
        class="btn btn-sm"
        :disabled="rosterData.loading"
        @click="emitAction('FETCH_AGENTS', { refresh: true })"
      >
        {{ rosterData.loading ? '스캔 중...' : '새로고침' }}
      </button>
    </template>

    <!-- 자동 인식 기준 도움말 -->
    <div v-if="showRuleHelp" class="rule-help-box">
      <div class="rule-help-title">서재 영역 자동 탐색 기준 (1순위 &gt; 2순위)</div>
      <div class="rule-help-item">
        <strong>1순위 · 역할별 지침 폴더 (영역 여러 개)</strong>
        <span class="mono">.agents/rules &gt; .agent/rules &gt; .gemini/rules &gt; Rules/Personal &gt; rules &gt; Rules</span>
        <span class="rule-help-sub">폴더 안의 &lt;이름&gt;/RULE.md 또는 &lt;이름&gt;.md 파일을 서재 영역 1개로 인식합니다.</span>
      </div>
      <div class="rule-help-item">
        <strong>2순위 · 프로젝트 공통 지침 파일 (영역 1개)</strong>
        <span class="mono">AGENTS.md &gt; GEMINI.md &gt; HANDOVER.md</span>
        <span class="rule-help-sub">1순위 폴더가 없을 때, 프로젝트 맨 바깥 지침 파일 1개를 서재 영역으로 인식합니다.</span>
      </div>
      <div class="rule-help-note">
        서재에서 영역을 선택해 <strong>책상에 배치</strong>하면, 새 세션 첫 질문 시 해당 규칙 파일과 인수인계서가 자동으로 참조됩니다.
      </div>
    </div>

    <!-- 대상 경로 및 지침 폴더 설정 -->
    <div class="workspace-meta-box">
      <div class="meta-row">
        <span class="meta-key">대상 경로</span>
        <span class="meta-val mono">{{ rosterData.targetWorkspace || '-' }}</span>
        <span :class="['mode-pill', isMultiProject ? 'mode-multi' : 'mode-single']">
          {{ isMultiProject ? '다중 프로젝트 폴더' : '단일 프로젝트' }}
        </span>
      </div>

      <div v-if="isMultiProject" class="meta-row">
        <span class="meta-key">탐색 방식</span>
        <span class="meta-desc">하위 프로젝트별 역할 지침 폴더·공통 지침 파일 및 인수인계서를 자동 스캔합니다.</span>
      </div>

      <template v-else>
        <div class="meta-row">
          <label class="meta-key" for="rulesDirInput">지침 폴더</label>
          <input
            id="rulesDirInput"
            v-model="draftRulesDir"
            type="text"
            class="text-input mono"
            placeholder=".agents/rules (비우면 자동 감지)"
            @keydown.enter="scanRulesDir(draftRulesDir)"
          />
          <button
            type="button"
            class="btn btn-xs"
            :disabled="rosterData.loading"
            @click="scanRulesDir(draftRulesDir)"
          >
            적용 · 재스캔
          </button>
        </div>
        <div class="meta-row preset-row">
          <span class="meta-key">빠른 선택</span>
          <div class="preset-chips">
            <button
              v-for="preset in RULES_PRESETS"
              :key="preset.value"
              type="button"
              :class="['btn btn-xs', { 'is-active-preset': draftRulesDir === preset.value }]"
              :disabled="rosterData.loading"
              @click="scanRulesDir(preset.value)"
            >
              {{ preset.label }}
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- 1. 보관된 서재 영역 목록 -->
    <section class="section-block">
      <div class="section-head">
        <span class="section-title">
          보관된 영역 ({{ visibleShelves.length }}개)
        </span>
        <button
          type="button"
          class="btn btn-xs btn-primary"
          @click="showCreateForm = !showCreateForm"
        >
          {{ showCreateForm ? '닫기' : (isMultiProject ? '+ 하위 폴더 연결' : '+ 새 영역 만들기') }}
        </button>
      </div>

      <div v-if="visibleShelves.length === 0" class="empty-shelves">
        아직 서재에 보관된 영역이 없습니다. 우측 상단 <strong>+ 새 영역 만들기</strong>로 규칙 영역을 만들거나, 빈 책상에서 바로 작업을 시작하세요.
      </div>

      <div v-else class="shelf-list">
        <div
          v-for="shelf in visibleShelves"
          :key="shelf.id"
          class="shelf-row"
        >
          <div class="shelf-main">
            <div class="shelf-title-line">
              <span class="shelf-name">{{ shelf.name || shelf.id }}</span>
              <span v-if="shelf.name && shelf.name !== shelf.id" class="shelf-id mono">({{ shelf.id }})</span>
              <span v-if="shelf.role" class="shelf-role">{{ shelf.role }}</span>
            </div>
            <div class="shelf-files">
              <button
                v-if="shelf.hasRule && shelf.rulePath"
                type="button"
                class="file-pill is-rule"
                :title="`규칙 파일 미리보기: ${shelf.rulePath}`"
                @click="openFilePreview(shelf, shelf.rulePath)"
              >
                규칙: {{ shortFileName(shelf.rulePath) }}
              </button>
              <button
                v-for="hf in getShelfHandoverFiles(shelf)"
                :key="hf.path"
                type="button"
                class="file-pill is-handover"
                :title="`인수인계서 미리보기: ${hf.path}`"
                @click="openFilePreview(shelf, hf.path)"
              >
                인수인계: {{ hf.name }}
              </button>
              <span v-if="!shelf.hasRule && getShelfHandoverFiles(shelf).length === 0" class="no-file-text">
                연결된 규칙·인수인계서 없음
              </span>
            </div>

            <!-- 트랙별 인수인계서 선택 또는 신규 트랙 생성 -->
            <div class="shelf-track-row">
              <select
                :value="getSelectedTrack(shelf)"
                class="track-select"
                aria-label="인수인계서 트랙 선택"
                @change="setSelectedTrack(shelf.id, $event.target.value)"
              >
                <option
                  v-for="hf in getShelfHandoverFiles(shelf)"
                  :key="hf.path"
                  :value="hf.path"
                >
                  {{ hf.trackLabel }}
                </option>
                <option value="__NONE__">인수인계서 없이 시작</option>
                <option value="__NEW__">+ 새 트랙 인수인계서 생성</option>
              </select>
              <input
                v-if="getSelectedTrack(shelf) === '__NEW__'"
                :value="newTrackNameByShelf[shelf.id] || ''"
                type="text"
                class="track-input"
                placeholder="트랙명 (예: 상면, 전사, global)"
                @input="newTrackNameByShelf[shelf.id] = $event.target.value"
              />
            </div>
          </div>

          <div class="shelf-actions">
            <button
              type="button"
              class="btn btn-xs btn-primary"
              :disabled="rosterData.loading"
              title="현재 열려 있는 세션 탭에 이 서재 영역의 자료를 배치합니다"
              @click="placeOnDesk(shelf.id, false)"
            >
              현재 탭에 배치
            </button>
            <button
              type="button"
              class="btn btn-xs"
              :disabled="rosterData.loading"
              title="새 세션 탭을 열고 이 서재 영역을 배치합니다"
              @click="placeOnDesk(shelf.id, true)"
            >
              새 탭으로 열기
            </button>
            <button
              v-if="shelf.source === 'custom'"
              type="button"
              class="btn btn-xs btn-remove"
              title="서재 목록에서 제거 (디스크 파일은 유지)"
              :disabled="rosterData.loading"
              @click="removeCustomAgent(shelf.id)"
            >
              제거
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 2A. 단일 프로젝트: 새 서재 영역 만들기 -->
    <section v-if="showCreateForm && !isMultiProject" class="section-block create-box">
      <div class="section-head">
        <span class="section-title">새 서재 영역 만들기</span>
      </div>

      <div class="create-grid">
        <div class="form-field">
          <label class="field-label">영역 ID (영문/숫자/_/-)</label>
          <input
            v-model="newShelf.id"
            type="text"
            class="text-input mono"
            placeholder="예: DX_Transfer"
          />
        </div>
        <div class="form-field">
          <label class="field-label">설명 (선택)</label>
          <input
            v-model="newShelf.role"
            type="text"
            class="text-input"
            placeholder="예: DX 팀 인사이동 준비 및 인수인계"
          />
        </div>
      </div>

      <div class="form-field">
        <label class="field-label">초기 규칙 내용 (선택 · RULE.md에 저장)</label>
        <textarea
          v-model="newShelf.ruleContent"
          rows="4"
          class="text-input textarea-input"
          placeholder="이 영역에서 AI가 따라야 할 목적, 원칙, 출력 형식을 적어두세요."
        ></textarea>
      </div>

      <div class="create-footer">
        <span class="path-preview mono">생성 경로: {{ newShelfPreviewPath }}</span>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="!canSubmitShelf || rosterData.loading"
          @click="submitNewShelf"
        >
          영역 생성
        </button>
      </div>
    </section>

    <!-- 2B. 다중 프로젝트: 하위 프로젝트 폴더 연결 -->
    <section v-if="showCreateForm && isMultiProject" class="section-block create-box">
      <div class="section-head">
        <span class="section-title">하위 프로젝트 폴더 연결</span>
      </div>

      <div class="create-grid">
        <div class="form-field">
          <label class="field-label">미연결 하위 폴더 선택</label>
          <select
            v-model="selectedCandidatePath"
            class="text-input mono"
            @change="onSelectCandidateProject"
          >
            <option value="">직접 경로 입력...</option>
            <option
              v-for="proj in (rosterData.candidateProjects || [])"
              :key="proj.path"
              :value="proj.path"
            >
              {{ proj.name }}
            </option>
          </select>
        </div>
        <div class="form-field">
          <label class="field-label">프로젝트 폴더 경로</label>
          <input
            v-model="newProject.projectPath"
            type="text"
            class="text-input mono"
            placeholder="예: E:\github\my-app"
          />
        </div>
      </div>

      <div class="create-grid-3">
        <div class="form-field">
          <label class="field-label">영역 ID (영문/숫자/_/-)</label>
          <input
            v-model="newProject.id"
            type="text"
            class="text-input mono"
            placeholder="예: my-app"
          />
        </div>
        <div class="form-field">
          <label class="field-label">설명 (선택)</label>
          <input
            v-model="newProject.role"
            type="text"
            class="text-input"
            placeholder="비우면 README/AGENTS.md에서 자동 추출"
          />
        </div>
        <div class="form-field">
          <label class="field-label">지침 파일 생성</label>
          <select v-model="newProject.multiRuleFormat" class="text-input">
            <option value="none">생성 안 함 (연결만)</option>
            <option value="agents-md">AGENTS.md 생성</option>
            <option value="gemini-rule">.gemini/rules/&lt;id&gt;.md 생성</option>
            <option value="agents-rule">.agents/rules/&lt;id&gt;.md 생성</option>
          </select>
        </div>
      </div>

      <div class="create-footer">
        <span class="path-preview mono">대상 경로: {{ normalizedPreviewPath }}</span>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="!canSubmitProject || rosterData.loading"
          @click="submitProjectLink"
        >
          폴더 연결
        </button>
      </div>
    </section>

    <template #footer>
      <div class="footer-status">
        <span v-if="rosterData.error" class="err-text">{{ rosterData.error }}</span>
      </div>
      <div class="footer-btns">
        <button type="button" class="btn btn-sm" @click="closeModal">닫기</button>
      </div>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue';
import BaseModal from '@/components/BaseModal.vue';

const RULES_PRESETS = [
  { label: '.agents/rules', value: '.agents/rules' },
  { label: '.gemini/rules', value: '.gemini/rules' },
  { label: 'Rules/Personal', value: 'Rules/Personal' },
  { label: 'rules', value: 'rules' }
];

const props = defineProps({
  visible: {
    type: Boolean,
    default: false
  },
  rosterData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);

const showRuleHelp = ref(false);
const showCreateForm = ref(false);
const draftRulesDir = ref('.agents/rules');
const selectedCandidatePath = ref('');

const newShelf = reactive({
  id: '',
  role: '',
  ruleContent: ''
});

const newProject = reactive({
  id: '',
  role: '',
  projectPath: '',
  multiRuleFormat: 'none'
});

const isMultiProject = computed(() => props.rosterData.workspaceMode === 'multi-project');

function normalizeWsKey(p) {
  return String(p || '').trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

function isShelfWithinWorkspace(shelf, targetWs) {
  const baseKey = normalizeWsKey(targetWs);
  if (!baseKey) return true;
  const shelfKey = normalizeWsKey(shelf && shelf.workspacePath);
  if (!shelfKey) return true;
  return shelfKey === baseKey || shelfKey.startsWith(`${baseKey}/`);
}

// 현재 워크스페이스 범위 내 실제 파일/사용자 정의가 있는 서재 영역만 표시 (타 경로·전역 CLI 차단)
const visibleShelves = computed(() => {
  const all = Array.isArray(props.rosterData.allAgents) ? props.rosterData.allAgents : [];
  const targetWs = props.rosterData && props.rosterData.targetWorkspace;
  return all.filter(a => (
    a &&
    a.source !== 'cli' &&
    isShelfWithinWorkspace(a, targetWs) &&
    (a.source !== 'preset' || a.hasRule || a.hasHandover)
  ));
});

watch(
  () => props.visible,
  isOpen => {
    if (isOpen) {
      draftRulesDir.value = props.rosterData.rulesDir || '.agents/rules';
      showCreateForm.value = false;
    }
  }
);

watch(
  () => props.rosterData.rulesDir,
  dir => {
    if (dir) draftRulesDir.value = dir;
  }
);

function emitAction(type, payload) {
  emit('action', { type, payload });
}

function closeModal() {
  emitAction('CLOSE_MODAL');
}

function scanRulesDir(dir) {
  draftRulesDir.value = dir;
  emitAction('SCAN_RULES_DIR', { rulesDir: dir });
}

function shortFileName(relPath) {
  if (!relPath) return '';
  const parts = String(relPath).replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || relPath;
}

function openFilePreview(shelf, relPath) {
  if (!relPath) return;
  const baseWs = (shelf && shelf.workspacePath) || props.rosterData.targetWorkspace || '';
  const fullPath = /^[a-zA-Z]:[\\/]|^\//.test(relPath)
    ? relPath
    : (baseWs ? `${baseWs.replace(/[\\/]+$/, '')}/${relPath.replace(/^\/+/, '')}` : relPath);
  emitAction('OPEN_FILE_PREVIEW', { path: fullPath });
}

const selectedTrackByShelf = reactive({});
const newTrackNameByShelf = reactive({});

function getShelfHandoverFiles(shelf) {
  if (!shelf) return [];
  if (Array.isArray(shelf.handoverFiles) && shelf.handoverFiles.length > 0) {
    return shelf.handoverFiles;
  }
  if (shelf.hasHandover && shelf.handoverPath) {
    return [{
      path: shelf.handoverPath,
      name: shortFileName(shelf.handoverPath),
      trackLabel: shortFileName(shelf.handoverPath),
      isDefault: true
    }];
  }
  return [];
}

function getSelectedTrack(shelf) {
  if (!shelf) return '__NONE__';
  if (selectedTrackByShelf[shelf.id] !== undefined) {
    return selectedTrackByShelf[shelf.id];
  }
  const files = getShelfHandoverFiles(shelf);
  return files.length > 0 ? files[0].path : '__NONE__';
}

function setSelectedTrack(shelfId, val) {
  selectedTrackByShelf[shelfId] = val;
}

function placeOnDesk(shelfId, createNewDesk) {
  const shelf = visibleShelves.value.find(s => s && s.id === shelfId);
  const chosen = getSelectedTrack(shelf);
  if (chosen === '__NEW__') {
    const trackName = String(newTrackNameByShelf[shelfId] || '').trim();
    if (!trackName) {
      window.alert('새 트랙 이름을 입력해 주세요 (예: 상면, 전사, global).');
      return;
    }
    emitAction('BIND_SHELF_TO_DESK', {
      shelfId,
      createNewDesk,
      newTrackName: trackName
    });
    newTrackNameByShelf[shelfId] = '';
    selectedTrackByShelf[shelfId] = undefined;
    return;
  }
  emitAction('BIND_SHELF_TO_DESK', {
    shelfId,
    createNewDesk,
    handoverPath: chosen === '__NONE__' ? '' : chosen
  });
}

function removeCustomAgent(id) {
  emitAction('REMOVE_AGENT', { agentId: id });
}

const newShelfPreviewPath = computed(() => {
  const cleanId = newShelf.id.trim() || '<영역ID>';
  const dir = (draftRulesDir.value || '.agents/rules').replace(/\/+$/, '');
  return `${dir}/${cleanId}/RULE.md`;
});

const canSubmitShelf = computed(() => Boolean(newShelf.id.trim()));

function submitNewShelf() {
  if (!canSubmitShelf.value) return;
  const cleanId = newShelf.id.trim();
  emitAction('CREATE_AGENT', {
    id: cleanId,
    name: cleanId,
    role: newShelf.role.trim() || `${cleanId} 작업 영역`,
    rulesDir: draftRulesDir.value || '.agents/rules',
    ruleFormat: 'folder',
    instructions: newShelf.ruleContent.trim()
  });
  newShelf.id = '';
  newShelf.role = '';
  newShelf.ruleContent = '';
  showCreateForm.value = false;
}

function onSelectCandidateProject() {
  const pathVal = selectedCandidatePath.value;
  if (!pathVal) return;
  newProject.projectPath = pathVal;
  const matched = (props.rosterData.candidateProjects || []).find(p => p.path === pathVal);
  if (matched && !newProject.id.trim()) {
    newProject.id = matched.name.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 32);
  }
}

const normalizedPreviewPath = computed(() => {
  const cleanId = newProject.id.trim() || '<id>';
  const p = newProject.projectPath.trim();
  if (!p) return '프로젝트 폴더 경로를 선택하거나 입력하세요.';
  if (newProject.multiRuleFormat === 'agents-md') return `${p}/AGENTS.md`;
  if (newProject.multiRuleFormat === 'gemini-rule') return `${p}/.gemini/rules/${cleanId}.md`;
  if (newProject.multiRuleFormat === 'agents-rule') return `${p}/.agents/rules/${cleanId}.md`;
  return `${p} (연결만)`;
});

const canSubmitProject = computed(() =>
  Boolean(newProject.projectPath.trim() && newProject.id.trim())
);

function submitProjectLink() {
  if (!canSubmitProject.value) return;
  emitAction('CREATE_AGENT', {
    id: newProject.id.trim(),
    role: newProject.role.trim(),
    projectPath: newProject.projectPath.trim(),
    ruleFormat: newProject.multiRuleFormat
  });
  newProject.id = '';
  newProject.role = '';
  newProject.projectPath = '';
  newProject.multiRuleFormat = 'none';
  selectedCandidatePath.value = '';
  showCreateForm.value = false;
}
</script>

<style lang="scss" scoped>
.rule-help-box {
  padding: 10px 12px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 5px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rule-help-title {
  font-size: 12px;
  font-weight: 700;
  color: $text-primary;
}

.rule-help-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  color: $text-secondary;

  strong {
    color: $term-blue;
    font-size: 11.5px;
  }
}

.rule-help-sub {
  font-size: 11px;
  color: $text-muted;
}

.rule-help-note {
  padding-top: 6px;
  border-top: 1px solid $border-subtle;
  font-size: 11px;
  color: $text-secondary;

  strong {
    color: $text-primary;
  }
}

.workspace-meta-box {
  padding: 10px 12px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 5px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.meta-key {
  font-size: 11px;
  font-weight: 700;
  color: $text-secondary;
  min-width: 68px;
}

.meta-val {
  font-size: 11.5px;
  color: $text-primary;
  word-break: break-all;
}

.meta-desc {
  font-size: 11.5px;
  color: $text-muted;
}

.mode-pill {
  padding: 2px 7px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;

  &.mode-multi {
    background-color: $bg-elevated;
    color: $term-blue;
    border: 1px solid $border-strong;
  }

  &.mode-single {
    background-color: $bg-elevated;
    color: $text-secondary;
    border: 1px solid $border-subtle;
  }
}

.preset-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.create-box {
  padding: 12px;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 5px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-title {
  font-size: 12.5px;
  font-weight: 700;
  color: $text-primary;
}

.empty-shelves {
  padding: 16px 14px;
  background-color: $bg-input;
  border: 1px dashed $border-subtle;
  border-radius: 5px;
  font-size: 12px;
  color: $text-muted;
  line-height: 1.5;

  strong {
    color: $text-primary;
  }
}

.shelf-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 360px;
  overflow-y: auto;
}

.shelf-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 5px;
  flex-wrap: wrap;

  &:hover {
    border-color: $border-strong;
  }
}

.shelf-main {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

.shelf-title-line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.shelf-name {
  font-size: 13px;
  font-weight: 700;
  color: $text-primary;
}

.shelf-id {
  font-size: 11px;
  color: $text-muted;
}

.shelf-role {
  font-size: 11.5px;
  color: $text-secondary;
}

.shelf-files {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.shelf-track-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  flex-wrap: wrap;
}

.track-select,
.track-input {
  height: 24px;
  padding: 0 7px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-primary;
  font-size: 11px;
}

.track-select {
  max-width: 210px;
}

.track-input {
  width: 170px;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.file-pill {
  padding: 2px 7px;
  border-radius: 3px;
  font-size: 10.5px;
  font-family: $font-mono;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  cursor: pointer;

  &.is-rule {
    color: $term-blue;
  }

  &.is-handover {
    color: $term-green;
  }

  &:hover {
    background-color: $bg-hover;
  }
}

.no-file-text {
  font-size: 11px;
  color: $text-muted;
}

.shelf-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.create-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.create-grid-3 {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 10px;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
}

.text-input {
  flex: 1;
  min-width: 140px;
  padding: 6px 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12px;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.textarea-input {
  resize: vertical;
  font-family: $font-sans;
  line-height: 1.5;
}

.create-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.path-preview {
  font-size: 11px;
  color: $text-muted;
  word-break: break-all;
}

.footer-status {
  flex: 1;
  min-width: 0;
}

.err-text {
  font-size: 11.5px;
  color: $term-danger;
}

.footer-btns {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn {
  padding: 5px 10px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11.5px;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
    color: $text-primary;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.btn-sm {
  padding: 5px 10px;
  font-size: 11.5px;
}

.btn-xs {
  padding: 3px 8px;
  font-size: 11px;
}

.btn-primary {
  background-color: $navy-accent;
  border-color: $navy-border;
  color: $text-primary;
  font-weight: 600;

  &:hover:not(:disabled) {
    background-color: $navy-accent-hover;
    color: $text-primary;
  }
}

.btn-remove {
  color: $term-danger;
  border-color: $border-strong;
}

.is-active-preset {
  border-color: $state-working;
  color: $text-primary;
}

.mono {
  font-family: $font-mono;
}
</style>
