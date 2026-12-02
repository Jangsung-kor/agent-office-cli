<template>
  <section class="prompt-console">
    <!-- 1줄 슬림 CLI 옵션 바 (--model, --effort, --mode) -->
    <div :class="['options-row', { 'two-cols': selectedModelHasBuiltInEffort }]">
      <div class="option-item field-model">
        <span class="field-label">모델</span>
        <select
          class="option-select"
          :value="selectedModelId"
          :disabled="isBusy"
          @change="onPrefChange('modelId', $event.target.value)"
        >
          <option v-for="m in modelOptions" :key="m.id" :value="m.id">
            {{ m.label }}
          </option>
        </select>
        <button
          type="button"
          class="guide-btn"
          title="AI 모델 안내 및 목록 새로고침"
          @click="emitAction('OPEN_MODEL_GUIDE')"
        >
          ?
        </button>
      </div>

      <div v-if="!selectedModelHasBuiltInEffort" class="option-item">
        <span class="field-label">강도</span>
        <select
          class="option-select"
          :value="selectedEffortId"
          :disabled="isBusy"
          @change="onPrefChange('effort', $event.target.value)"
        >
          <option v-for="eff in effortOptions" :key="eff.id" :value="eff.id">
            {{ eff.label }}
          </option>
        </select>
      </div>

      <div class="option-item">
        <span class="field-label">보안 등급</span>
        <select
          class="option-select"
          :value="selectedModeId"
          :disabled="isBusy"
          @change="onPrefChange('mode', $event.target.value)"
        >
          <option v-for="md in modeOptions" :key="md.id" :value="md.id">
            {{ md.label }}
          </option>
        </select>
      </div>
    </div>

    <!-- 담당자 역할 1줄 가이드 & 원클릭 예시 칩 바 (방식 1: 클릭 시 입력창 채우기 / Shift+클릭 즉시 전송) -->
    <div v-if="consoleData.agent && (consoleData.agent.role || quickPrompts.length > 0)" class="agent-guide-bar">
      <div class="agent-guide-head">
        <span class="guide-agent-name">{{ consoleData.agent.name || consoleData.agent.id }}</span>
        <span v-if="consoleData.agent.role" class="guide-agent-role">— {{ consoleData.agent.role }}</span>
      </div>
      <div v-if="quickPrompts.length > 0" class="quick-chips">
        <button
          v-for="(q, idx) in quickPrompts"
          :key="idx"
          type="button"
          class="quick-chip"
          :disabled="isBusy"
          title="클릭: 입력창에 채우기 / Shift+클릭: 바로 실행"
          @click="applyQuickPrompt(q, $event)"
        >
          {{ q }}
        </button>
      </div>
    </div>

    <!-- 입력 내용 기반 담당자 자동 추천 배너 -->
    <div v-if="recommendedMatch && !isBusy" class="route-recommend-bar">
      <div class="route-info">
        <span class="route-badge">추천 담당자</span>
        <span class="route-target">{{ recommendedMatch.agent.name || recommendedMatch.agent.id }}</span>
        <span v-if="recommendedMatch.matchedKeywords.length > 0" class="route-reason">
          ({{ recommendedMatch.matchedKeywords.join(', ') }})
        </span>
      </div>
      <div class="route-actions">
        <button type="button" class="route-btn" @click="moveToRecommendedAgent(false)">
          담당자로 이동
        </button>
        <button type="button" class="route-btn is-primary" @click="moveToRecommendedAgent(true)">
          바로 전달
        </button>
      </div>
    </div>

    <!-- 프롬프트 입력창 & 실행 버튼 (드래그앤드롭 / 이미지 붙여넣기 지원) -->
    <div
      :class="['input-wrap', { 'is-drag-over': isDragOver }]"
      @dragover.prevent="isDragOver = true"
      @dragleave.prevent="isDragOver = false"
      @drop.prevent="onFileDrop"
    >
      <textarea
        ref="promptTextareaRef"
        v-model="promptDraft"
        class="prompt-textarea"
        :disabled="isBusy"
        :placeholder="textareaPlaceholder"
        @keydown="onTextareaKeydown"
        @paste="onTextareaPaste"
      ></textarea>

      <!-- 첨부 파일 칩 목록 -->
      <div v-if="attachments.length > 0 || consoleData.uploadingAttachments" class="attachment-chips">
        <span v-for="att in attachments" :key="att.path" class="att-chip">
          <span class="att-name">{{ att.name }}</span>
          <span class="att-size mono">{{ formatFileSize(att.size) }}</span>
          <button
            type="button"
            class="att-remove"
            :disabled="isBusy"
            aria-label="첨부 제거"
            @click="removeAttachment(att.path)"
          >
            ×
          </button>
        </span>
        <span v-if="consoleData.uploadingAttachments" class="att-uploading">업로드 중...</span>
      </div>

      <input
        ref="fileInputRef"
        type="file"
        multiple
        class="hidden-file-input"
        @change="onFileSelect"
      />

      <div class="action-bar">
        <div class="action-status">
          <div v-if="consoleData.lastError" class="error-status-row">
            <span class="error-text" :title="consoleData.lastError">
              {{ displayLastErrorText }}
            </span>
            <button
              type="button"
              class="error-explain-btn"
              :disabled="lastErrorExplainLoading"
              title="기존 대화 세션과 분리해 원인 해석"
              @click="requestLastErrorExplain"
            >
              {{ lastErrorExplainLoading ? '해석 중...' : '원인 해석' }}
            </button>
          </div>
        </div>

        <div class="action-buttons">
          <div ref="skillWrapRef" class="skill-picker-wrap">
            <button
              type="button"
              :class="['btn', 'btn-attach', { 'is-active': showSkillMenu }]"
              :disabled="isBusy"
              title="사용 형식: <스킬명> 지시문"
              @click="showSkillMenu = !showSkillMenu"
            >
              스킬
            </button>
            <div v-if="showSkillMenu" class="skill-popover">
              <div class="skill-pop-head">호출 형식: &lt;스킬명&gt; 지시문</div>
              <div v-if="availableSkills.length === 0" class="skill-pop-empty">
                감지된 스킬이 없습니다. (서버 재시작 필요)
              </div>
              <button
                v-for="sk in availableSkills"
                :key="sk.name"
                type="button"
                class="skill-pop-item"
                @click="applySkillPrefix(sk.name)"
              >
                <span class="skill-pop-tag mono">&lt;{{ sk.name }}&gt;</span>
                <span class="skill-pop-desc">{{ sk.description }}</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-attach"
            :disabled="isBusy || consoleData.uploadingAttachments"
            title="파일 첨부 (드래그앤드롭 및 이미지 Ctrl+V 지원, 최대 100MB)"
            @click="triggerFilePicker"
          >
            첨부
          </button>
          <label v-if="consoleData.agent.convId" class="new-session-toggle">
            <input
              type="checkbox"
              :checked="consoleData.promptPrefs.createNewSession"
              :disabled="isBusy"
              @change="onPrefChange('createNewSession', $event.target.checked)"
            />
            <span>새 세션</span>
          </label>
          <button
            v-if="isBusy"
            type="button"
            class="btn btn-danger"
            @click="emitAction('STOP_PROMPT', { agentId: consoleData.agent.id, convId: consoleData.agent.convId || null })"
          >
            실행 중단
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="isBusy || consoleData.uploadingAttachments || (!promptDraft.trim() && attachments.length === 0)"
            @click="submitPrompt"
          >
            <span v-if="isBusy" class="btn-spinner"></span>
            <span>{{ isBusy ? '실행 중...' : '프롬프트 전달' }}</span>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { makeErrorKey, translateErrorByRules } from '@/utils/errorHints';
import { recommendAgentForPrompt } from '../../shared/teamBuilder.mjs';

const props = defineProps({
  consoleData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);

const promptDraft = ref('');
const promptTextareaRef = ref(null);
const fileInputRef = ref(null);
const skillWrapRef = ref(null);
const showSkillMenu = ref(false);
const isDragOver = ref(false);

const availableSkills = computed(() =>
  Array.isArray(props.consoleData && props.consoleData.skills)
    ? props.consoleData.skills
    : []
);

const attachments = computed(() =>
  Array.isArray(props.consoleData && props.consoleData.attachments)
    ? props.consoleData.attachments
    : []
);

const quickPrompts = computed(() => {
  const list = props.consoleData && props.consoleData.agent && props.consoleData.agent.quickPrompts;
  return Array.isArray(list) ? list.filter(Boolean).slice(0, 5) : [];
});

const recommendedMatch = computed(() => {
  const agents = (props.consoleData && props.consoleData.agents) || [];
  const curId = (props.consoleData && props.consoleData.agent && props.consoleData.agent.id) || '';
  return recommendAgentForPrompt(promptDraft.value, agents, curId);
});

watch(
  () => props.consoleData && props.consoleData.pendingPromptDraft && props.consoleData.pendingPromptDraft.nonce,
  () => {
    const pending = props.consoleData && props.consoleData.pendingPromptDraft;
    const curId = props.consoleData && props.consoleData.agent && props.consoleData.agent.id;
    if (!pending || !pending.text || pending.agentId !== curId) return;
    promptDraft.value = pending.text;
    nextTick(() => {
      if (promptTextareaRef.value) promptTextareaRef.value.focus();
    });
  },
  { immediate: true }
);

function moveToRecommendedAgent(executeNow) {
  if (!recommendedMatch.value || isBusy.value) return;
  const targetId = recommendedMatch.value.agent.id;
  const text = (promptDraft.value || '').trim();
  if (!targetId || !text) return;
  promptDraft.value = '';
  if (executeNow) {
    emitAction('DISPATCH_AGENT_TASK', {
      agentId: targetId,
      prompt: text,
      fromAgentId: props.consoleData.agent && props.consoleData.agent.id
    });
    return;
  }
  emitAction('STAGE_AGENT_PROMPT', { agentId: targetId, prompt: text });
}

const lastErrorAiEntry = computed(() => {
  const raw = props.consoleData.lastError;
  if (!raw) return null;
  const map = props.consoleData.errorExplanations || {};
  return map[makeErrorKey(raw)] || null;
});

const lastErrorExplainLoading = computed(() => Boolean(lastErrorAiEntry.value && lastErrorAiEntry.value.loading));

const displayLastErrorText = computed(() => {
  const raw = props.consoleData.lastError;
  if (!raw) return '';
  const entry = lastErrorAiEntry.value;
  if (entry && entry.aiExplanation) {
    return entry.aiExplanation.replace(/\s+/g, ' ').trim();
  }
  if (props.consoleData.errorExplainMode === 'friendly') {
    const hint = translateErrorByRules(raw);
    if (hint && hint.matched) return `${hint.title}: ${hint.summary}`;
  }
  return raw;
});

function requestLastErrorExplain() {
  const raw = props.consoleData.lastError;
  if (!raw) return;
  emitAction('EXPLAIN_ERROR', {
    errorText: raw,
    commandLine: '',
    agentId: props.consoleData.agent && props.consoleData.agent.id
  });
}

const DEFAULT_EFFORTS = [
  { id: 'auto', label: 'auto (기본)' },
  { id: 'low', label: 'low (최소)' },
  { id: 'medium', label: 'medium (보통)' },
  { id: 'high', label: 'high (권장)' },
  { id: 'xhigh', label: 'xhigh (최대)' },
  { id: 'max', label: 'max (최상한)' }
];

const DEFAULT_MODES = [
  { id: 'plan', label: 'plan (읽기/계획)' },
  { id: 'accept-edits', label: 'accept-edits (편집 허용)' },
  { id: 'auto', label: 'auto (자동 실행)' }
];

const FALLBACK_MODELS = [
  { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' }
];

const capabilities = computed(() => props.consoleData.capabilities || {});

const effortOptions = computed(() =>
  Array.isArray(capabilities.value.efforts) && capabilities.value.efforts.length > 0
    ? capabilities.value.efforts
    : DEFAULT_EFFORTS
);

const modeOptions = computed(() =>
  Array.isArray(capabilities.value.modes) && capabilities.value.modes.length > 0
    ? capabilities.value.modes
    : DEFAULT_MODES
);

const modelOptions = computed(() =>
  Array.isArray(props.consoleData.models) && props.consoleData.models.length > 0
    ? props.consoleData.models
    : FALLBACK_MODELS
);

const selectedModelId = computed(() => {
  const pref = props.consoleData.promptPrefs.modelId;
  if (modelOptions.value.some(m => m.id === pref)) return pref;
  const def = capabilities.value.defaultModelId;
  if (def && modelOptions.value.some(m => m.id === def)) return def;
  return modelOptions.value[0] ? modelOptions.value[0].id : 'gemini-4-hydrogen-high';
});

const selectedEffortId = computed(() => {
  const pref = props.consoleData.promptPrefs.effort;
  if (effortOptions.value.some(e => e.id === pref)) return pref;
  const def = capabilities.value.defaultEffort;
  if (def && effortOptions.value.some(e => e.id === def)) return def;
  return effortOptions.value[0] ? effortOptions.value[0].id : 'auto';
});

const selectedModeId = computed(() => {
  const pref = props.consoleData.promptPrefs.mode;
  if (modeOptions.value.some(m => m.id === pref)) return pref;
  const def = capabilities.value.defaultMode;
  if (def && modeOptions.value.some(m => m.id === def)) return def;
  return modeOptions.value[0] ? modeOptions.value[0].id : 'plan';
});

const selectedModelHasBuiltInEffort = computed(() => {
  const pattern = capabilities.value.builtInEffortRegex;
  if (!pattern) return false;
  try {
    return new RegExp(pattern, 'i').test(selectedModelId.value || '');
  } catch (_) {
    return false;
  }
});

const isBusy = computed(() => {
  const a = props.consoleData.agent;
  return Boolean(
    props.consoleData.isSubmitting
    || a.cliRunning
    || a.state === 'WORKING'
  );
});

const textareaPlaceholder = computed(() => {
  if (isBusy.value) {
    return '현재 CLI 작업이 진행 중입니다. 완료 또는 중단 후 다음 프롬프트를 입력할 수 있습니다.';
  }
  const targetLabel = (props.consoleData.agent && (props.consoleData.agent.name || props.consoleData.agent.id)) || 'Master';
  return `${targetLabel}에게 전달할 지시사항을 입력하세요 (Enter: 줄바꿈, Ctrl+Enter: 전달)`;
});

function applyQuickPrompt(text, ev) {
  if (!text || isBusy.value) return;
  promptDraft.value = text;
  if (ev && ev.shiftKey) {
    submitPrompt();
    return;
  }
  nextTick(() => {
    if (promptTextareaRef.value) {
      promptTextareaRef.value.focus();
    }
  });
}

/**
 * 상위 레이아웃으로 단일 액션 전달
 * @author Jangsung
 * @param {String} type
 * @param {Object} payload
 */
function emitAction(type, payload) {
  emit('action', { type, payload });
}

function onPrefChange(key, value) {
  emitAction('SET_PROMPT_PREF', { [key]: value });
}

function applySkillPrefix(skillName) {
  if (!skillName || isBusy.value) return;
  const cleaned = String(promptDraft.value || '').replace(/^<[a-z0-9_-]+>\s*/i, '');
  promptDraft.value = `<${skillName}> ${cleaned}`;
  showSkillMenu.value = false;
  nextTick(() => {
    if (promptTextareaRef.value) promptTextareaRef.value.focus();
  });
}

function onDocMouseDown(ev) {
  if (!showSkillMenu.value || !skillWrapRef.value) return;
  if (!skillWrapRef.value.contains(ev.target)) {
    showSkillMenu.value = false;
  }
}

onMounted(() => {
  document.addEventListener('mousedown', onDocMouseDown);
});

onUnmounted(() => {
  document.removeEventListener('mousedown', onDocMouseDown);
});

function formatFileSize(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)}MB`;
  if (b >= 1024) return `${Math.round(b / 1024)}KB`;
  return `${b}B`;
}

function triggerFilePicker() {
  if (fileInputRef.value) fileInputRef.value.click();
}

function uploadFileList(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (files.length === 0 || isBusy.value) return;
  emitAction('UPLOAD_ATTACHMENTS', {
    agentId: props.consoleData.agent && props.consoleData.agent.id,
    files
  });
}

function onFileSelect(ev) {
  const files = ev && ev.target && ev.target.files;
  uploadFileList(files);
  if (ev && ev.target) ev.target.value = '';
}

function onFileDrop(ev) {
  isDragOver.value = false;
  const files = ev && ev.dataTransfer && ev.dataTransfer.files;
  uploadFileList(files);
}

function onTextareaPaste(ev) {
  const items = ev && ev.clipboardData && ev.clipboardData.items;
  if (!items) return;
  const pastedFiles = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item && item.kind === 'file') {
      const f = item.getAsFile();
      if (f) {
        const ext = (f.type && f.type.split('/')[1]) || 'png';
        const named = f.name && f.name !== 'image.png'
          ? f
          : new File([f], `pasted-${Date.now()}.${ext}`, { type: f.type || 'image/png' });
        pastedFiles.push(named);
      }
    }
  }
  if (pastedFiles.length > 0) {
    ev.preventDefault();
    uploadFileList(pastedFiles);
  }
}

function removeAttachment(filePath) {
  emitAction('REMOVE_ATTACHMENT', {
    agentId: props.consoleData.agent && props.consoleData.agent.id,
    path: filePath
  });
}

function submitPrompt() {
  const clean = (promptDraft.value || '').trim();
  const hasAtt = attachments.value.length > 0;
  if ((!clean && !hasAtt) || isBusy.value) return;
  const finalPrompt = clean || '첨부한 파일을 확인하고 핵심 내용을 정리해줘.';
  const prefs = props.consoleData.promptPrefs;
  emitAction('SEND_PROMPT', {
    agentId: props.consoleData.agent.id,
    convId: prefs.createNewSession ? '' : (props.consoleData.agent.convId || ''),
    modelId: selectedModelId.value,
    effort: selectedModelHasBuiltInEffort.value ? 'auto' : selectedEffortId.value,
    mode: selectedModeId.value,
    skipPermissions: true,
    prompt: finalPrompt,
    attachments: [...attachments.value],
    createNew: Boolean(prefs.createNewSession)
  });
  promptDraft.value = '';
}

function onTextareaKeydown(ev) {
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
    ev.preventDefault();
    submitPrompt();
  }
}
</script>

<style lang="scss" scoped>
.prompt-console {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background-color: $bg-surface;
  overflow: auto;
}

.options-row {
  display: grid;
  grid-template-columns: 1.6fr 1fr 1fr;
  gap: 8px;
  align-items: center;

  &.two-cols {
    grid-template-columns: 1.6fr 1fr;
  }
}

.option-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.field-label {
  font-size: 11px;
  color: $text-secondary;
  flex-shrink: 0;
}

.guide-btn {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border-radius: 50%;
  border: 1px solid $border-strong;
  background-color: $bg-input;
  color: $text-secondary;
  font-family: $font-mono;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;

  &:hover {
    border-color: $state-working;
    color: $text-primary;
  }
}

.option-select {
  flex: 1;
  min-width: 0;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  padding: 4px 8px;
  font-family: $font-mono;
  font-size: 11.5px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.input-wrap {
  flex: 1;
  min-height: 92px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.prompt-textarea {
  flex: 1;
  min-height: 64px;
  width: 100%;
  resize: none;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  padding: 8px 10px;
  font-family: $font-sans;
  font-size: 12.5px;
  line-height: 1.5;
  outline: none;

  &:focus {
    border-color: $state-working;
  }

  &::placeholder {
    color: $text-muted;
  }

  &:disabled {
    background-color: $term-bg;
    color: $text-muted;
    opacity: 0.7;
    cursor: not-allowed;
  }
}

.action-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.action-status {
  min-width: 0;
  flex: 1;
}

.hint-text {
  font-size: 11px;
  color: $text-muted;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: block;
}

.error-status-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.error-text {
  font-size: 11.5px;
  color: $term-danger;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.error-explain-btn {
  flex-shrink: 0;
  padding: 1px 6px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 10.5px;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: $state-working;
    color: $text-primary;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.action-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.new-session-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: $text-secondary;
  cursor: pointer;
}

.btn {
  padding: 6px 12px;
  border-radius: 4px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-primary;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.btn-primary {
  background-color: $navy-accent;
  border-color: $navy-border;

  &:hover:not(:disabled) {
    background-color: $navy-accent-hover;
  }
}

.btn-danger {
  background-color: rgba(168, 86, 86, 0.25);
  border-color: $state-danger;
  color: $term-danger;

  &:hover {
    background-color: rgba(168, 86, 86, 0.4);
  }
}

.btn-spinner {
  display: inline-block;
  width: 11px;
  height: 11px;
  border: 2px solid rgba(255, 255, 255, 0.25);
  border-top-color: $text-primary;
  border-radius: 50%;
  animation: cli-spin 0.75s linear infinite;
  vertical-align: -1px;
  margin-right: 6px;
}

@keyframes cli-spin {
  to { transform: rotate(360deg); }
}

.agent-guide-bar {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.agent-guide-head {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11px;
  min-width: 0;
}

.guide-agent-name {
  color: $term-blue;
  font-weight: 700;
  flex-shrink: 0;
}

.guide-agent-role {
  color: $text-secondary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.quick-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.quick-chip {
  padding: 3px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 12px;
  color: $text-primary;
  font-size: 11px;
  cursor: pointer;
  text-align: left;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  &:hover:not(:disabled) {
    border-color: $state-working;
    background-color: $bg-hover;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.route-recommend-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  background-color: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.35);
  border-radius: 4px;
  flex-wrap: wrap;
}

.route-info {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11px;
}

.route-badge {
  padding: 1px 5px;
  background-color: rgba(59, 130, 246, 0.2);
  border-radius: 3px;
  color: $term-blue;
  font-weight: 700;
  flex-shrink: 0;
}

.route-target {
  color: $text-primary;
  font-weight: 700;
}

.route-reason {
  color: $text-muted;
  font-size: 10.5px;
}

.route-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.route-btn {
  padding: 2px 8px;
  border-radius: 3px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-primary;
  font-size: 11px;
  cursor: pointer;

  &:hover {
    border-color: $state-working;
  }

  &.is-primary {
    background-color: $navy-accent;
    border-color: $navy-border;
  }
}

.input-wrap.is-drag-over .prompt-textarea {
  border-color: $term-blue;
  background-color: rgba(56, 189, 248, 0.08);
}

.hidden-file-input {
  display: none;
}

.attachment-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}

.att-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  font-size: 11px;
  color: $text-primary;
}

.att-name {
  max-width: 180px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.att-size {
  font-size: 10px;
  color: $text-muted;
}

.att-remove {
  background: transparent;
  border: none;
  padding: 0 2px;
  color: $text-muted;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: $term-danger;
  }
}

.att-uploading {
  font-size: 11px;
  color: $term-blue;
}

.btn-attach {
  padding: 5px 9px;
  font-size: 11.5px;

  &.is-active {
    border-color: $state-working;
    color: $term-blue;
  }
}

.skill-picker-wrap {
  position: relative;
}

.skill-popover {
  position: absolute;
  bottom: calc(100% + 6px);
  right: 0;
  width: 310px;
  padding: 6px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 5px;
  z-index: 400;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.skill-pop-head {
  padding: 3px 6px 5px;
  border-bottom: 1px solid $border-subtle;
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 700;
  color: $term-blue;
}

.skill-pop-empty {
  padding: 8px 6px;
  font-size: 11px;
  color: $text-muted;
}

.skill-pop-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 7px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  text-align: left;
  cursor: pointer;

  &:hover {
    border-color: $state-working;
    background-color: $bg-hover;
  }
}

.skill-pop-tag {
  font-size: 11px;
  font-weight: 700;
  color: $term-green;
}

.skill-pop-desc {
  font-size: 10.5px;
  color: $text-secondary;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
