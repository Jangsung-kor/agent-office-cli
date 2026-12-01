<template>
  <BaseModal
    :visible="visible"
    title="팀원 및 에이전트 구성"
    max-width="860px"
    max-height="90vh"
    body-gap="14px"
    @close="closeModal"
  >
    <template #header-actions>
      <button
        type="button"
        class="btn btn-sm"
        :disabled="rosterData.loading"
        @click="emitAction('FETCH_AGENTS', { refresh: true })"
      >
        {{ rosterData.loading ? '스캔 중...' : '전체 목록 새로고침' }}
      </button>
    </template>
        <!-- 대상 프로젝트 및 규칙 경로 설정 -->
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
            <span class="meta-desc">하위 프로젝트별 규칙(.gemini/rules, AGENTS.md 등) 및 CLI 이력을 자동 감지합니다.</span>
          </div>

          <template v-else>
            <div class="meta-row">
              <label class="meta-key" for="rulesDirInput">규칙 하위 경로</label>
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
                경로 적용 · 재스캔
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

        <!-- 1. 현재 존재하는 모든 에이전트 목록 + 함께 일할 팀원 선택 -->
        <section class="section-block">
          <div class="section-head">
            <span class="section-title">
              존재하는 모든 에이전트 ({{ rosterData.allAgents.length }}종) — 선택 {{ draftSelectedIds.length }}명
            </span>
            <div class="head-btns">
              <button type="button" class="btn btn-xs" @click="selectAllWorkspace">프로젝트/CLI 전체 선택</button>
            </div>
          </div>

          <div class="agent-catalog-list">
            <div
              v-for="ag in rosterData.allAgents"
              :key="ag.id"
              :class="['catalog-row', { 'is-checked': isSelected(ag.id) }]"
              :title="ag.workspacePath || ag.domainPath"
              @click="toggleAgent(ag.id)"
            >
              <input
                type="checkbox"
                :checked="isSelected(ag.id)"
                @click.stop
                @change="toggleAgent(ag.id)"
              />
              <span :class="['source-badge', `src-${ag.source}`]">{{ sourceLabel(ag.source) }}</span>
              <span class="ag-id mono">
                {{ ag.name || ag.id }}
                <span v-if="ag.name && ag.name !== ag.id" class="ag-sub-id">({{ ag.id }})</span>
              </span>
              <span class="ag-role">{{ ag.role }}</span>
              <span class="ag-path mono">{{ ag.domainPath }}</span>
              <button
                v-if="ag.source === 'custom'"
                type="button"
                class="btn btn-xs btn-remove"
                title="오피스 목록에서 제거 (디스크 파일은 유지)"
                :disabled="rosterData.loading"
                @click.stop="removeCustomAgent(ag.id)"
              >
                제거
              </button>
              <span v-else class="row-action-placeholder"></span>
            </div>
          </div>
        </section>

        <!-- 1-2. 팀 일괄 구성 (빠른 구성 / 고급 구성 분리) -->
        <section v-if="!isMultiProject || canInitEmptyWorkspace" class="section-block">
          <div class="section-head">
            <div class="batch-mode-tabs">
              <button
                type="button"
                :class="['batch-mode-tab', { 'is-active': batchMode === 'quick' }]"
                @click="switchBatchMode('quick')"
              >
                빠른 구성
              </button>
              <button
                type="button"
                :class="['batch-mode-tab', { 'is-active': batchMode === 'advanced' }]"
                @click="switchBatchMode('advanced')"
              >
                고급 구성
              </button>
            </div>
            <div class="head-btns">
              <button
                type="button"
                class="btn btn-xs"
                :disabled="!rosterData.currentTeamExport"
                @click="copyCurrentTeamJson"
              >
                {{ teamCopied ? '복사됨' : '현재 팀 JSON 복사' }}
              </button>
              <button
                v-if="batchDraftAgents.length > 0"
                type="button"
                class="btn btn-xs"
                @click="clearBatchDraft"
              >
                초기화
              </button>
            </div>
          </div>

          <!-- 빠른 구성: 콘텐츠 / 소프트웨어 / 리서치 / 팀 불러오기 (4개 버튼) -->
          <template v-if="batchMode === 'quick'">
            <div class="quick-option-grid">
              <button
                v-for="preset in (rosterData.presets || [])"
                :key="preset.id"
                type="button"
                :class="['quick-option-btn', { 'is-selected': selectedPresetId === preset.id }]"
                @click="selectQuickPreset(preset.id)"
              >
                <span class="quick-opt-title">{{ preset.title }}</span>
                <span class="quick-opt-count">{{ preset.agents.length }}명</span>
              </button>
              <button
                type="button"
                :class="['quick-option-btn', { 'is-selected': selectedPresetId === '__import__' }]"
                @click="selectQuickPreset('__import__')"
              >
                <span class="quick-opt-title">팀 불러오기</span>
                <span class="quick-opt-count">JSON</span>
              </button>
            </div>

            <div v-if="selectedPresetId === '__import__'" class="json-import-box">
              <textarea
                v-model="jsonImportText"
                class="text-area mono"
                rows="3"
                placeholder='{"agents":[...]}'
              ></textarea>
              <div class="create-footer-row">
                <span v-if="jsonImportError" class="preset-err">{{ jsonImportError }}</span>
                <span v-else class="preview-note"></span>
                <button type="button" class="btn btn-xs btn-primary" @click="loadJsonToDraft">
                  불러오기
                </button>
              </div>
            </div>
          </template>

          <!-- 고급 구성: 사용자 정의 (Enter 키 또는 버튼 클릭 시에만 아래 목록 업데이트) -->
          <template v-else>
            <div class="custom-team-box">
              <div class="custom-head-row">
                <span class="custom-mode-badge">사용자 정의</span>
                <label class="field-label" for="customTeamNameInput">
                  팀 이름·목적을 입력한 뒤 Enter 키 또는 [팀원 구성하기] 버튼을 누르세요.
                </label>
              </div>
              <div class="preset-picker-row">
                <input
                  id="customTeamNameInput"
                  v-model="customTeamName"
                  type="text"
                  class="text-input"
                  placeholder="예: 블로그 체험단 운영팀, 쇼핑몰 고객응대팀, 유튜브 쇼츠 제작팀, 가계부 관리"
                  @keydown.enter.prevent="generateCustomTeam"
                />
                <button
                  type="button"
                  class="btn btn-xs btn-primary"
                  :disabled="!customTeamName.trim()"
                  @click="generateCustomTeam"
                >
                  팀원 구성하기
                </button>
              </div>
            </div>

            <div v-if="selectedPresetDesc" class="preset-desc">{{ selectedPresetDesc }}</div>
          </template>

          <div v-if="batchDraftAgents.length > 0" class="batch-editor">
            <div v-for="(item, idx) in batchDraftAgents" :key="idx" class="batch-row">
              <div class="batch-row-main">
                <input
                  v-model="item.id"
                  type="text"
                  class="text-input mono batch-id"
                  placeholder="영문 ID"
                  title="내부 식별자 (영문/숫자/_/-)"
                />
                <input
                  v-model="item.name"
                  type="text"
                  class="text-input batch-name"
                  placeholder="표시 이름 (한글 가능)"
                />
                <input
                  v-model="item.role"
                  type="text"
                  class="text-input batch-role"
                  placeholder="역할 요약 (입력 시 아래 지침·예시가 자동 생성됩니다)"
                  @input="onBatchRoleInput(item)"
                />
                <button
                  type="button"
                  class="btn btn-xs btn-remove"
                  @click="removeBatchRow(idx)"
                >
                  삭제
                </button>
              </div>

              <div class="batch-details-grid">
                <div class="batch-detail-col">
                  <div class="batch-detail-head">
                    <span class="field-label">핵심 업무 지침</span>
                  </div>
                  <textarea
                    v-model="item.instructionsText"
                    class="text-area batch-quick"
                    rows="2"
                    placeholder="담당자의 업무 지침 (역할 요약 입력 시 자동 채워지며 직접 수정 가능)"
                    @input="onBatchDetailsManualInput(item)"
                  ></textarea>
                </div>
                <div class="batch-detail-col">
                  <div class="batch-detail-head">
                    <span class="field-label">자주 쓰는 작업 예시 (줄바꿈 구분)</span>
                    <button
                      v-if="item.role && item.role.trim()"
                      type="button"
                      class="btn-link-reset"
                      title="현재 역할 요약을 기준으로 지침과 예시 작업을 다시 채웁니다"
                      @click="refillDetailsFromRole(item)"
                    >
                      역할 기준 다시 채우기
                    </button>
                  </div>
                  <textarea
                    v-model="item.quickPromptsText"
                    class="text-area batch-quick"
                    rows="2"
                    placeholder="자주 쓰는 작업 예시 (줄바꿈으로 구분, 최대 5개)"
                    @input="onBatchDetailsManualInput(item)"
                  ></textarea>
                </div>
              </div>
            </div>

            <div class="create-footer-row">
              <label class="checkbox-label">
                <input v-model="batchOverwrite" type="checkbox" />
                <span>기존 규칙 파일이 있으면 덮어쓰기</span>
              </label>
              <div class="head-btns">
                <button type="button" class="btn btn-xs" @click="addBatchRow">+ 행 추가</button>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  :disabled="batchDraftAgents.length === 0 || rosterData.presetApplying || rosterData.loading"
                  @click="submitBatchApply"
                >
                  {{ rosterData.presetApplying ? '생성 중...' : `팀 일괄 생성 및 적용 (${batchDraftAgents.length}명)` }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 2. 새 에이전트 추가 (다중 프로젝트: 폴더 연결 / 단일 프로젝트: 규칙 파일 생성) -->
        <section class="section-block">
          <div class="section-head">
            <span class="section-title">
              {{ isMultiProject ? '새 프로젝트 에이전트 연결' : '새 에이전트 추가' }} ({{ normalizedPreviewPath }})
            </span>
          </div>

          <template v-if="isMultiProject">
            <div class="create-grid">
              <div class="form-field">
                <label class="field-label">미연결 하위 폴더 빠른 선택</label>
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
                <label class="field-label">프로젝트 폴더 경로 (필수)</label>
                <input
                  v-model="newAgent.projectPath"
                  type="text"
                  class="text-input mono"
                  placeholder="예: C:\vue3\riding-project"
                />
              </div>
            </div>

            <div class="create-grid-3">
              <div class="form-field">
                <label class="field-label">에이전트 ID (영문/숫자/_/-)</label>
                <input
                  v-model="newAgent.id"
                  type="text"
                  class="text-input mono"
                  placeholder="예: riding-project"
                />
              </div>
              <div class="form-field">
                <label class="field-label">역할 설명</label>
                <input
                  v-model="newAgent.role"
                  type="text"
                  class="text-input"
                  placeholder="비우면 README/AGENTS.md에서 자동 추출"
                />
              </div>
              <div class="form-field">
                <label class="field-label">지침 파일 생성</label>
                <select v-model="newAgent.multiRuleFormat" class="text-input">
                  <option value="none">생성 안 함 (오피스 연결만)</option>
                  <option value="agents-md">AGENTS.md 생성</option>
                  <option value="gemini-rule">.gemini/rules/&lt;id&gt;.md 생성</option>
                  <option value="agents-rule">.agents/rules/&lt;id&gt;.md 생성</option>
                </select>
              </div>
            </div>

            <div v-if="newAgent.multiRuleFormat !== 'none'" class="form-field">
              <label class="field-label">초기 지침 내용 (기존 파일이 있으면 덮어쓰지 않음)</label>
              <textarea
                v-model="newAgent.instructions"
                class="text-area"
                rows="2"
                placeholder="예: 이 프로젝트의 설계·구현·테스트 검증을 수행합니다."
              ></textarea>
            </div>
          </template>

          <template v-else>
            <div class="create-grid-4">
              <div class="form-field">
                <label class="field-label">에이전트 ID (영문/숫자/_/-)</label>
                <input
                  v-model="newAgent.id"
                  type="text"
                  class="text-input mono"
                  placeholder="예: reviewer"
                />
              </div>
              <div class="form-field">
                <label class="field-label">표시 이름 (한글 가능)</label>
                <input
                  v-model="newAgent.name"
                  type="text"
                  class="text-input"
                  placeholder="예: 리뷰 담당"
                />
              </div>
              <div class="form-field">
                <label class="field-label">역할 설명</label>
                <input
                  v-model="newAgent.role"
                  type="text"
                  class="text-input"
                  placeholder="예: 코드 리뷰 및 테스트 담당"
                />
              </div>
              <div class="form-field">
                <label class="field-label">규칙 파일 형식</label>
                <select v-model="newAgent.singleRuleFormat" class="text-input">
                  <option value="md">단일 파일 (&lt;id&gt;.md · CLI 표준)</option>
                  <option value="folder">폴더형 (&lt;id&gt;/RULE.md · 기존 호환)</option>
                  <option value="none">생성 안 함 (오피스 등록만)</option>
                </select>
              </div>
            </div>

            <div v-if="newAgent.singleRuleFormat !== 'none'" class="form-field">
              <label class="field-label">초기 업무 지침 (기존 파일이 있으면 덮어쓰지 않음)</label>
              <textarea
                v-model="newAgent.instructions"
                class="text-area"
                rows="2"
                placeholder="예: 담당 영역의 설계·구현·검증을 수행합니다."
              ></textarea>
            </div>
          </template>

          <div class="create-footer-row">
            <span class="preview-note mono">{{ normalizedPreviewPath }}</span>
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="!canSubmitNewAgent || rosterData.loading"
              @click="submitNewAgent"
            >
              추가 및 팀 편입
            </button>
          </div>
        </section>

        <div v-if="rosterData.error" class="error-box">{{ rosterData.error }}</div>

    <template #footer>
      <button
        type="button"
        class="btn btn-primary"
        :disabled="draftSelectedIds.length === 0 || rosterData.loading"
        @click="saveRoster"
      >
        선택 팀원 적용 ({{ draftSelectedIds.length }}명)
      </button>
      <button type="button" class="btn" @click="closeModal">닫기</button>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue';
import BaseModal from '@/components/BaseModal.vue';
import { buildTeamFromTitle, buildDetailsFromRole } from '../../shared/teamBuilder.mjs';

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

const RULES_PRESETS = [
  { label: '.agents/rules', value: '.agents/rules' },
  { label: '.gemini/rules', value: '.gemini/rules' },
  { label: 'Rules/Personal', value: 'Rules/Personal' },
  { label: 'rules', value: 'rules' },
  { label: '자동 감지', value: '' }
];

const isMultiProject = computed(() => props.rosterData.workspaceMode === 'multi-project');
const canInitEmptyWorkspace = computed(
  () => isMultiProject.value && (props.rosterData.candidateProjects || []).length === 0
);

const draftSelectedIds = ref([]);
const draftRulesDir = ref('.agents/rules');
const selectedCandidatePath = ref('');
const batchMode = ref('quick');
const selectedPresetId = ref('');
const customTeamName = ref('');
const generatedCustomTeamName = ref('');
const batchDraftAgents = ref([]);
const batchOverwrite = ref(false);
const jsonImportText = ref('');
const jsonImportError = ref('');
const teamCopied = ref(false);

const newAgent = reactive({
  id: '',
  name: '',
  role: '',
  instructions: '',
  projectPath: '',
  multiRuleFormat: 'none',
  singleRuleFormat: 'md'
});

const selectedPresetDesc = computed(() => {
  if (batchMode.value === 'advanced') {
    return generatedCustomTeamName.value
      ? `"${generatedCustomTeamName.value}" 기준으로 구성된 팀원입니다. 각 행의 ID·이름·역할 요약과 아래 설명을 자유롭게 수정하세요.`
      : '팀 이름·목적을 입력한 뒤 Enter 또는 [팀원 구성하기]를 누르면 필요한 인원과 역할이 생성됩니다.';
  }
  if (selectedPresetId.value === '__import__') {
    return '다른 프로젝트나 PC에서 복사한 팀 JSON 구성을 붙여넣어 그대로 불러옵니다.';
  }
  const found = (props.rosterData.presets || []).find(p => p.id === selectedPresetId.value);
  return found ? found.description : '';
});

function toBatchDraftRow(item) {
  const quickList = Array.isArray(item.quickPrompts) ? item.quickPrompts : [];
  const rawInst = Array.isArray(item.instructions)
    ? item.instructions.join('\n')
    : (typeof item.instructions === 'string' ? item.instructions : '');
  const autoDetails = (!rawInst.trim() || quickList.length === 0) && item.role
    ? buildDetailsFromRole(item.role, item.name || item.id)
    : null;
  return {
    id: item.id || '',
    name: item.name || item.id || '',
    role: item.role || '',
    instructionsText: rawInst.trim() || (autoDetails ? autoDetails.instructions.join('\n') : ''),
    quickPromptsText: (quickList.length > 0 ? quickList : (autoDetails ? autoDetails.quickPrompts : [])).join('\n'),
    detailsManuallyEdited: false
  };
}

function switchBatchMode(nextMode) {
  if (batchMode.value === nextMode) return;
  batchMode.value = nextMode;
  jsonImportError.value = '';
  if (nextMode === 'quick') {
    loadPresetToDraft();
  } else {
    batchDraftAgents.value = generatedCustomTeamName.value
      ? buildTeamFromTitle(generatedCustomTeamName.value).map(toBatchDraftRow)
      : [];
  }
}

function selectQuickPreset(id) {
  selectedPresetId.value = id;
  loadPresetToDraft();
}

function loadPresetToDraft() {
  jsonImportError.value = '';
  if (selectedPresetId.value === '__import__') {
    batchDraftAgents.value = [];
    return;
  }
  const found = (props.rosterData.presets || []).find(p => p.id === selectedPresetId.value);
  if (!found) {
    batchDraftAgents.value = [];
    return;
  }
  batchDraftAgents.value = (found.agents || []).map(toBatchDraftRow);
}

function generateCustomTeam() {
  const clean = customTeamName.value.trim();
  if (!clean) return;
  generatedCustomTeamName.value = clean;
  batchDraftAgents.value = buildTeamFromTitle(clean).map(toBatchDraftRow);
}

function onBatchRoleInput(item) {
  if (!item || item.detailsManuallyEdited) return;
  const details = buildDetailsFromRole(item.role, item.name || item.id);
  item.instructionsText = details.instructions.join('\n');
  item.quickPromptsText = details.quickPrompts.join('\n');
}

function onBatchDetailsManualInput(item) {
  if (item) item.detailsManuallyEdited = true;
}

function refillDetailsFromRole(item) {
  if (!item) return;
  const details = buildDetailsFromRole(item.role, item.name || item.id);
  item.instructionsText = details.instructions.join('\n');
  item.quickPromptsText = details.quickPrompts.join('\n');
  item.detailsManuallyEdited = false;
}

function clearBatchDraft() {
  selectedPresetId.value = '';
  customTeamName.value = '';
  generatedCustomTeamName.value = '';
  jsonImportError.value = '';
  batchDraftAgents.value = [];
}

function addBatchRow() {
  batchDraftAgents.value = batchDraftAgents.value.concat({
    id: '',
    name: '',
    role: '',
    instructionsText: '',
    quickPromptsText: '',
    detailsManuallyEdited: false
  });
}

function removeBatchRow(idx) {
  batchDraftAgents.value = batchDraftAgents.value.filter((_, i) => i !== idx);
}

async function copyCurrentTeamJson() {
  const data = props.rosterData.currentTeamExport;
  if (!data) return;
  try {
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    teamCopied.value = true;
    setTimeout(() => {
      teamCopied.value = false;
    }, 1500);
  } catch (_) {}
}

function loadJsonToDraft() {
  jsonImportError.value = '';
  try {
    const parsed = JSON.parse(jsonImportText.value || '');
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed && parsed.agents) ? parsed.agents : null);
    if (!list || list.length === 0) {
      jsonImportError.value = '유효한 agents 배열이 포함되어 있지 않습니다.';
      return;
    }
    selectedPresetId.value = '';
    batchDraftAgents.value = list.map(toBatchDraftRow);
  } catch (e) {
    jsonImportError.value = `JSON 파싱 오류: ${e.message}`;
  }
}

function submitBatchApply() {
  if (batchDraftAgents.value.length === 0) return;
  const payloadAgents = batchDraftAgents.value.map(row => ({
    id: (row.id || '').trim(),
    name: (row.name || '').trim(),
    role: (row.role || '').trim(),
    instructions: String(row.instructionsText || '')
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean),
    quickPrompts: String(row.quickPromptsText || '')
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean)
  }));
  emitAction('APPLY_TEAM_BATCH', {
    agents: payloadAgents,
    overwrite: batchOverwrite.value,
    rulesDir: draftRulesDir.value
  });
  draftSelectedIds.value = payloadAgents.map(a => a.id).filter(Boolean);
}

watch(
  () => props.visible,
  (isVisible, wasVisible) => {
    // 모달이 닫혀 있다가 열리는 순간에만 서버 상태를 draft로 복사 (열린 상태의 SSE 갱신으로 사용자 편집이 덮어써지는 문제 방지)
    if (isVisible && !wasVisible) {
      draftSelectedIds.value = [...(props.rosterData.activeAgentIds || [])];
      draftRulesDir.value = props.rosterData.rulesDir || '.agents/rules';
      newAgent.singleRuleFormat = /^Rules\//i.test(draftRulesDir.value) ? 'folder' : 'md';
      selectedCandidatePath.value = '';
      newAgent.projectPath = '';
    }
  },
  { immediate: true }
);

watch(
  () => props.rosterData.rulesDir,
  nextDir => {
    if (props.visible && nextDir) {
      draftRulesDir.value = nextDir;
      newAgent.singleRuleFormat = /^Rules\//i.test(nextDir) ? 'folder' : 'md';
    }
  }
);

const canSubmitNewAgent = computed(() => {
  if (!newAgent.id.trim()) return false;
  if (isMultiProject.value && !newAgent.projectPath.trim()) return false;
  return true;
});

const normalizedPreviewPath = computed(() => {
  const id = (newAgent.id || '<AgentId>').trim();
  if (isMultiProject.value) {
    const p = (newAgent.projectPath || '<프로젝트 경로>').trim().replace(/[\\/]+$/, '');
    if (newAgent.multiRuleFormat === 'agents-md') return `${p}/AGENTS.md`;
    if (newAgent.multiRuleFormat === 'gemini-rule') return `${p}/.gemini/rules/${id}.md`;
    if (newAgent.multiRuleFormat === 'agents-rule') return `${p}/.agents/rules/${id}.md`;
    return `${p} (파일 생성 없이 연결)`;
  }
  const dir = (draftRulesDir.value || '.agents/rules').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (newAgent.singleRuleFormat === 'folder') return `${dir}/${id}/RULE.md`;
  if (newAgent.singleRuleFormat === 'md') return `${dir}/${id}.md`;
  return `${id} (파일 생성 없이 등록)`;
});

function onSelectCandidateProject() {
  const found = (props.rosterData.candidateProjects || []).find(p => p.path === selectedCandidatePath.value);
  if (!found) return;
  newAgent.projectPath = found.path;
  if (!newAgent.id.trim()) {
    newAgent.id = found.idSuggestion || '';
  }
}

function emitAction(type, payload) {
  emit('action', { type, payload });
}

function scanRulesDir(nextDir) {
  const clean = typeof nextDir === 'string' ? nextDir.trim() : '';
  draftRulesDir.value = clean;
  emitAction('SCAN_RULES_DIR', { rulesDir: clean });
}

function closeModal() {
  emitAction('CLOSE_MODAL');
}

function isSelected(id) {
  return draftSelectedIds.value.includes(id);
}

function toggleAgent(id) {
  if (isSelected(id)) {
    draftSelectedIds.value = draftSelectedIds.value.filter(x => x !== id);
  } else {
    draftSelectedIds.value = draftSelectedIds.value.concat(id);
  }
}

function selectAllWorkspace() {
  const wsIds = (props.rosterData.allAgents || [])
    .filter(a => a.source === 'workspace' || a.source === 'cli')
    .map(a => a.id);
  if (wsIds.length > 0) {
    draftSelectedIds.value = wsIds;
  }
}

function sourceLabel(src) {
  if (src === 'workspace') return 'WORKSPACE';
  if (src === 'cli') return 'CLI';
  if (src === 'custom') return 'CUSTOM';
  return 'PRESET';
}

function saveRoster() {
  if (draftSelectedIds.value.length === 0) return;
  emitAction('SAVE_ROSTER', {
    activeAgentIds: [...draftSelectedIds.value],
    rulesDir: draftRulesDir.value
  });
}

function submitNewAgent() {
  const cleanId = (newAgent.id || '').trim();
  if (!cleanId) return;
  if (isMultiProject.value && !newAgent.projectPath.trim()) return;
  if (!draftSelectedIds.value.includes(cleanId)) {
    draftSelectedIds.value = draftSelectedIds.value.concat(cleanId);
  }
  const ruleFormat = isMultiProject.value ? newAgent.multiRuleFormat : newAgent.singleRuleFormat;
  emitAction('CREATE_AGENT', {
    id: cleanId,
    name: (newAgent.name || '').trim(),
    role: newAgent.role,
    instructions: newAgent.instructions,
    projectPath: isMultiProject.value ? newAgent.projectPath.trim() : '',
    ruleFormat,
    createRuleFile: ruleFormat !== 'none',
    rulesDir: draftRulesDir.value
  });
  newAgent.id = '';
  newAgent.name = '';
  newAgent.role = '';
  newAgent.instructions = '';
  newAgent.projectPath = '';
  selectedCandidatePath.value = '';
}

function removeCustomAgent(id) {
  draftSelectedIds.value = draftSelectedIds.value.filter(x => x !== id);
  emitAction('REMOVE_AGENT', { agentId: id });
}
</script>

<style lang="scss" scoped>

.workspace-meta-box {
  padding: 10px 12px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.meta-row {
  display: flex;
  align-items: center;
  gap: 10px;

  .text-input {
    width: auto;
    flex: 1;
    min-width: 0;
  }
}

.meta-key {
  width: 96px;
  flex-shrink: 0;
  font-size: 11.5px;
  color: $text-secondary;
}

.meta-val {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: $text-primary;
  word-break: break-all;
}

.meta-desc {
  flex: 1;
  font-size: 11.5px;
  color: $text-secondary;
}

.mode-pill {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;

  &.mode-multi {
    background-color: rgba(56, 189, 248, 0.14);
    color: $term-blue;
    border: 1px solid rgba(56, 189, 248, 0.3);
  }

  &.mode-single {
    background-color: rgba(16, 185, 129, 0.14);
    color: $term-green;
    border: 1px solid rgba(16, 185, 129, 0.3);
  }
}

.preset-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.is-active-preset {
  border-color: $term-blue;
  color: $term-blue;
}

.section-block {
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-title {
  font-size: 12px;
  font-weight: 700;
  color: $term-blue;
}

.agent-catalog-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 240px;
  overflow-y: auto;
}

.catalog-row {
  display: grid;
  grid-template-columns: 18px 82px 122px 1.3fr 1fr 48px;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  cursor: pointer;

  &:hover {
    background-color: $bg-hover;
  }

  &.is-checked {
    border-color: $navy-border;
    background-color: rgba(30, 39, 97, 0.35);
  }
}

.btn-remove {
  color: $term-danger;
  border-color: rgba(225, 29, 72, 0.4);
  padding: 2px 6px;
}

.row-action-placeholder {
  width: 48px;
}

.source-badge {
  padding: 2px 6px;
  border-radius: 3px;
  font-family: $font-mono;
  font-size: 10px;
  font-weight: 700;
  text-align: center;
  border: 1px solid $border-subtle;
  color: $text-secondary;

  &.src-workspace {
    color: $term-green;
    border-color: $state-done;
  }

  &.src-cli {
    color: $term-blue;
    border-color: $state-working;
  }

  &.src-custom {
    color: $term-yellow;
    border-color: $term-warn;
  }
}

.ag-id {
  font-size: 12px;
  font-weight: 700;
  color: $text-primary;
}

.ag-sub-id {
  font-size: 10.5px;
  font-weight: 400;
  color: $text-muted;
}

.ag-role {
  font-size: 12px;
  color: $text-secondary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ag-path {
  font-size: 11px;
  color: $text-muted;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.create-grid {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
}

.create-grid-3 {
  display: grid;
  grid-template-columns: 1fr 1.2fr 1.2fr;
  gap: 10px;
}

.create-grid-4 {
  display: grid;
  grid-template-columns: 1fr 1fr 1.2fr 1.2fr;
  gap: 10px;
}

.quick-option-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.quick-option-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 9px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11.5px;
  cursor: pointer;

  &:hover {
    border-color: $state-working;
    color: $text-primary;
  }

  &.is-selected {
    background-color: $navy-accent;
    border-color: $navy-border;
    color: $text-primary;
  }
}

.quick-opt-title {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.quick-opt-count {
  font-family: $font-mono;
  font-size: 10px;
  color: $text-muted;
  flex-shrink: 0;
}

.preset-picker-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.preset-desc {
  font-size: 11.5px;
  color: $text-secondary;
}

.batch-mode-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.batch-mode-tab {
  padding: 4px 10px;
  border-radius: 4px;
  border: 1px solid $border-strong;
  background-color: $bg-input;
  color: $text-secondary;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    color: $text-primary;
  }

  &.is-active {
    background-color: $navy-accent;
    border-color: $navy-border;
    color: $text-primary;
  }
}

.custom-head-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.custom-mode-badge {
  padding: 2px 7px;
  border-radius: 3px;
  background-color: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.35);
  color: $term-blue;
  font-size: 10.5px;
  font-weight: 700;
}

.custom-team-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.json-import-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preset-err {
  font-size: 11px;
  color: $term-danger;
}

.batch-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.batch-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-bottom: 8px;
  border-bottom: 1px solid $border-subtle;

  &:last-of-type {
    padding-bottom: 2px;
    border-bottom: none;
  }
}

.batch-row-main {
  display: grid;
  grid-template-columns: 110px 130px 1fr auto;
  gap: 6px;
  align-items: center;
}

.batch-quick {
  font-size: 11px;
}

.batch-details-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.batch-detail-col {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.batch-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.btn-link-reset {
  background: transparent;
  border: none;
  padding: 0;
  color: $term-blue;
  font-size: 10.5px;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.preview-note {
  font-size: 11px;
  color: $text-muted;
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-label {
  font-size: 11px;
  color: $text-secondary;
}

.text-input,
.text-area {
  width: 100%;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  padding: 6px 9px;
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }
}

.text-area {
  resize: vertical;
  font-family: $font-sans;
}

.create-footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: $text-secondary;
  cursor: pointer;
}

.error-box {
  padding: 8px 10px;
  background-color: rgba(168, 86, 86, 0.2);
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
  justify-content: center;
  gap: 8px;
}

.mono {
  font-family: $font-mono;
}

.btn {
  padding: 6px 13px;
  border-radius: 4px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-primary;
  font-size: 12px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.btn-sm {
  padding: 4px 9px;
  font-size: 11.5px;
}

.btn-xs {
  padding: 3px 8px;
  font-size: 11px;
}

.btn-primary {
  background-color: $navy-accent;
  border-color: $navy-border;
}
</style>
