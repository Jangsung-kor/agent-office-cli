<template>
  <div class="workflow-form-scroll">
    <div class="wf-top-row">
      <template v-if="allTemplates.length > 0">
        <label class="wf-select-group">
          <span class="wf-label">템플릿</span>
          <select v-model="selectedTemplate" class="wf-select" :disabled="formData.isBusy">
            <option v-for="tpl in allTemplates" :key="tpl.id" :value="tpl.id">
              {{ tpl.label }}
            </option>
          </select>
        </label>

        <label class="wf-select-group">
          <span class="wf-label">말투</span>
          <select v-model="selectedTone" class="wf-select" :disabled="formData.isBusy">
            <option v-for="t in toneOptions" :key="t.id" :value="t.id">
              {{ t.label }}
            </option>
          </select>
        </label>
      </template>

      <div v-if="installedModules.length > 0" class="wf-module-wrap">
        <button
          type="button"
          :class="['wf-btn-sub', { 'is-active': showModuleMenu }]"
          title="설치된 확장 모듈 ON/OFF"
          @click="showModuleMenu = !showModuleMenu"
        >
          모듈 ({{ enabledModuleCount }}/{{ installedModules.length }})
        </button>
        <div v-if="showModuleMenu" class="wf-module-popover">
          <label
            v-for="mod in installedModules"
            :key="mod.id"
            class="wf-module-item"
          >
            <input
              type="checkbox"
              :checked="mod.enabled"
              @change="toggleModule(mod.id, $event.target.checked)"
            />
            <span class="wf-module-name">{{ mod.name }}</span>
          </label>
        </div>
      </div>
    </div>

    <div v-if="allTemplates.length === 0" class="wf-empty-modules">
      활성화된 모듈이 없습니다. 우측 상단 <strong>모듈</strong> 버튼에서 필요한 기능을 켜주세요.
    </div>

    <template v-else>
    <div class="wf-skill-bar">
      <span v-if="isSkillInstalledInWorkspace" class="wf-skill-ok mono">
        스킬 &lt;{{ selectedTemplate }}&gt; 설치됨
      </span>
      <template v-else>
        <span class="wf-skill-warn">
          현재 작업 폴더에 &lt;{{ selectedTemplate }}&gt; 스킬 미설치
        </span>
        <button
          type="button"
          class="wf-btn-sub"
          :disabled="formData.isBusy"
          @click="installTemplateSkill"
        >
          현재 폴더에 설치
        </button>
      </template>
    </div>

    <component
      :is="activeModule.TopToolbar"
      v-if="activeModule && activeModule.TopToolbar"
      :agent-id="formData.agentId"
      :form-draft="draft"
      :is-busy="formData.isBusy"
      @action="onPreviewAction"
    />

    <div class="wf-field">
      <label class="wf-field-label" for="wf-guideline">{{ currentTemplateMeta.guidelineLabel }}</label>
      <textarea
        id="wf-guideline"
        v-model="guideline"
        class="wf-textarea"
        rows="5"
        :disabled="formData.isBusy"
        :placeholder="currentTemplateMeta.guidelinePlaceholder"
      ></textarea>
    </div>

    <div v-if="!currentTemplateMeta.hidePhotos" class="wf-field">
      <div class="wf-field-head">
        <span class="wf-field-label">{{ currentTemplateMeta.photosLabel }} ({{ attachments.length }}/{{ maxWorkflowPhotos }})</span>
        <div class="wf-photo-actions">
          <button
            type="button"
            class="wf-btn-sub"
            :disabled="formData.isBusy || formData.uploadingAttachments || attachments.length >= maxWorkflowPhotos"
            @click="triggerPhotoPicker"
          >
            {{ formData.uploadingAttachments ? '업로드 중...' : '사진 추가' }}
          </button>
          <button
            type="button"
            class="wf-btn-sub"
            :disabled="formData.isBusy || attachments.length >= maxWorkflowPhotos"
            title="아이폰 카메라로 QR을 스캔해 Wi-Fi로 사진 바로 올리기"
            @click="openMobileQrUpload"
          >
            폰에서 올리기 (QR)
          </button>
          <button
            v-if="attachments.length > 0"
            type="button"
            class="wf-btn-sub"
            :disabled="formData.isBusy"
            @click="clearAllPhotos"
          >
            초기화
          </button>
        </div>
      </div>

      <div v-if="attachments.length > maxWorkflowPhotos" class="wf-photo-over-warn">
        현재 템플릿은 최대 {{ maxWorkflowPhotos }}장까지 반영됩니다. 앞쪽 {{ maxWorkflowPhotos }}장 기준으로 작성됩니다.
      </div>

      <input
        ref="photoInputRef"
        type="file"
        accept="image/*"
        multiple
        class="wf-hidden-input"
        @change="onPhotoInputChange"
      />

      <component
        :is="activeModule.PhotoToolbar"
        v-if="activeModule && activeModule.PhotoToolbar"
        :agent-id="formData.agentId"
        :attachments="attachments"
        :max-photos="maxWorkflowPhotos"
        :is-busy="formData.isBusy"
        @action="onPreviewAction"
      />

      <div
        :class="['wf-dropzone', { 'is-dragging': isDragging }]"
        @dragenter.prevent="isDragging = true"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onPhotoDrop"
      >
        <div v-if="attachments.length === 0" class="wf-drop-empty">
          사진을 드래그하거나 [사진 추가]로 첨부 (최대 {{ maxWorkflowPhotos }}장)
        </div>
        <div v-else class="wf-photo-chips">
          <span v-for="(file, idx) in attachments" :key="file.path" class="wf-photo-chip">
            <img
              v-if="file.isImage && file.path"
              :src="buildThumbUrl(file.path)"
              :alt="file.name"
              class="wf-chip-thumb"
              loading="lazy"
            />
            <span class="wf-chip-idx mono">{{ idx + 1 }}</span>
            <span v-if="file.dayIndex" class="wf-chip-day mono">D{{ file.dayIndex }}</span>
            <span class="wf-chip-name" :title="file.name">{{ file.name }}</span>
            <button
              type="button"
              class="wf-chip-rm"
              :disabled="formData.isBusy"
              @click="removePhoto(file.path)"
            >
              ×
            </button>
          </span>
        </div>
      </div>
    </div>

    <div class="wf-field">
      <label class="wf-field-label" for="wf-memo">{{ currentTemplateMeta.memoLabel }}</label>
      <input
        id="wf-memo"
        v-model="memo"
        type="text"
        class="wf-input"
        :disabled="formData.isBusy"
        :placeholder="currentTemplateMeta.memoPlaceholder"
      />
    </div>

    <div class="wf-footer">
      <button
        v-if="formData.isBusy"
        type="button"
        class="wf-btn-danger"
        @click="stopWorkflow"
      >
        중단
      </button>
      <button
        v-else
        type="button"
        class="wf-btn-primary"
        :disabled="!canSubmit"
        @click="submitWorkflow"
      >
        초안 작성 시작
      </button>
    </div>

    <component
      :is="activeModule.PreviewCard"
      v-if="activeModule && activeModule.PreviewCard && formData.latestModuleDraft && formData.latestModuleDraft.templateId === selectedTemplate"
      :draft="formData.latestModuleDraft.draft"
      :form-draft="draft"
      :agent-id="formData.agentId"
      :is-busy="formData.isBusy"
      :attachments="attachments"
      @action="onPreviewAction"
    />
    </template>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import {
  getEnabledClientModules,
  findEnabledModuleByTemplateId
} from '@/modules/registry';

const props = defineProps({
  formData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);

const draft = computed(() => (props.formData && props.formData.draft) || {});

const patchDraft = (patch) => {
  const agentId = props.formData && props.formData.agentId;
  if (!agentId) return;
  emit('action', {
    type: 'UPDATE_WORKFLOW_FORM',
    payload: { agentId, patch }
  });
};

const showModuleMenu = ref(false);

const installedModules = computed(() =>
  Array.isArray(props.formData && props.formData.modules) ? props.formData.modules : []
);
const enabledModuleCount = computed(() =>
  installedModules.value.filter(m => m && m.enabled).length
);

const EMPTY_TEMPLATE_META = {
  id: '',
  label: '',
  maxPhotos: 30,
  tones: [],
  guidelineLabel: '가이드라인',
  guidelinePlaceholder: '',
  photosLabel: '사진',
  memoLabel: '메모',
  memoPlaceholder: ''
};

const allTemplates = computed(() =>
  getEnabledClientModules(installedModules.value).map(m => m.template)
);

function resolveTemplateMeta(templateId) {
  return allTemplates.value.find(t => t && t.id === templateId) || allTemplates.value[0] || EMPTY_TEMPLATE_META;
}

const selectedTemplate = computed({
  get: () => {
    const cur = draft.value.templateId;
    if (cur && allTemplates.value.some(t => t && t.id === cur)) return cur;
    return (allTemplates.value[0] && allTemplates.value[0].id) || '';
  },
  set: templateId => {
    const nextMeta = resolveTemplateMeta(templateId);
    const curTone = draft.value.tone;
    const tones = Array.isArray(nextMeta.tones) ? nextMeta.tones : [];
    const validTone = tones.some(t => t.id === curTone)
      ? curTone
      : ((tones[0] && tones[0].id) || '');
    patchDraft({ templateId, tone: validTone });
  }
});

const activeModule = computed(() =>
  findEnabledModuleByTemplateId(selectedTemplate.value, installedModules.value)
);
const currentTemplateMeta = computed(() => resolveTemplateMeta(selectedTemplate.value));
const toneOptions = computed(() => currentTemplateMeta.value.tones || []);
const maxWorkflowPhotos = computed(() => Number(currentTemplateMeta.value.maxPhotos) || 30);

function toggleModule(moduleId, enabled) {
  emit('action', {
    type: 'TOGGLE_MODULE',
    payload: { moduleId, enabled }
  });
}

const selectedTone = computed({
  get: () => {
    const cur = draft.value.tone;
    if (cur && toneOptions.value.some(t => t.id === cur)) return cur;
    return (toneOptions.value[0] && toneOptions.value[0].id) || 'friendly';
  },
  set: tone => patchDraft({ tone })
});

const guideline = computed({
  get: () => (typeof draft.value.guideline === 'string' ? draft.value.guideline : ''),
  set: value => patchDraft({ guideline: value })
});

const memo = computed({
  get: () => (typeof draft.value.memo === 'string' ? draft.value.memo : ''),
  set: value => patchDraft({ memo: value })
});

const isDragging = ref(false);
const photoInputRef = ref(null);

const attachments = computed(() =>
  Array.isArray(props.formData && props.formData.attachments) ? props.formData.attachments : []
);

const isSkillInstalledInWorkspace = computed(() => {
  const list = Array.isArray(props.formData && props.formData.skills) ? props.formData.skills : [];
  const found = list.find(s => s && s.name === selectedTemplate.value);
  return Boolean(found && found.inWorkspace);
});

function installTemplateSkill() {
  emit('action', {
    type: 'INSTALL_WORKSPACE_SKILL',
    payload: { skillName: selectedTemplate.value }
  });
}

const canSubmit = computed(() =>
  !props.formData.isBusy &&
  !props.formData.uploadingAttachments &&
  (guideline.value.trim().length > 0 || attachments.value.length > 0 || memo.value.trim().length > 0)
);

function triggerPhotoPicker() {
  if (photoInputRef.value) {
    photoInputRef.value.value = '';
    photoInputRef.value.click();
  }
}

function openMobileQrUpload() {
  const agentId = (props.formData && (props.formData.agentId || (props.formData.agent && props.formData.agent.id))) || '';
  emit('action', {
    type: 'OPEN_MOBILE_UPLOAD_QR',
    payload: {
      agentId,
      maxPhotos: maxWorkflowPhotos.value
    }
  });
}

function uploadPhotoFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (files.length === 0) return;
  emit('action', {
    type: 'UPLOAD_ATTACHMENTS',
    payload: {
      agentId: props.formData.agentId,
      target: 'workflow',
      files,
      maxFiles: maxWorkflowPhotos.value
    }
  });
}

function onPhotoInputChange(ev) {
  uploadPhotoFiles(ev.target && ev.target.files);
}

function onPhotoDrop(ev) {
  isDragging.value = false;
  uploadPhotoFiles(ev.dataTransfer && ev.dataTransfer.files);
}

function removePhoto(path) {
  emit('action', {
    type: 'REMOVE_ATTACHMENT',
    payload: { agentId: props.formData.agentId, target: 'workflow', path }
  });
}

function clearAllPhotos() {
  emit('action', {
    type: 'CLEAR_ATTACHMENTS',
    payload: { agentId: props.formData.agentId, target: 'workflow' }
  });
}

function stopWorkflow() {
  emit('action', {
    type: 'STOP_PROMPT',
    payload: { agentId: props.formData.agentId }
  });
}

function buildThumbUrl(absPath) {
  return `/api/file/raw?path=${encodeURIComponent(absPath)}`;
}

function onPreviewAction(action) {
  if (action && action.type) {
    emit('action', {
      type: action.type,
      payload: {
        ...(action.payload || {}),
        agentId: (action.payload && action.payload.agentId) || (props.formData && props.formData.agentId)
      }
    });
  }
}

function submitWorkflow() {
  if (!canSubmit.value) return;
  const mod = activeModule.value;
  if (!mod || typeof mod.buildPrompt !== 'function') return;
  const prompt = mod.buildPrompt({
    guideline: guideline.value,
    tone: selectedTone.value,
    memo: memo.value,
    attachments: attachments.value,
    formDraft: draft.value
  });
  emit('action', {
    type: 'SEND_PROMPT',
    payload: {
      agentId: props.formData.agentId,
      preferDirectExecution: true,
      prompt
    }
  });
}
</script>

<style lang="scss" scoped>
.workflow-form-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: $font-sans;
  color: $text-primary;
}

.wf-top-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.wf-skill-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  font-size: 11.5px;
}

.wf-skill-ok {
  color: $term-green;
}

.wf-skill-warn {
  color: $term-yellow;
}

.wf-select-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wf-label,
.wf-field-label {
  font-size: 11.5px;
  font-weight: 600;
  color: $text-secondary;
}

.wf-select,
.wf-input,
.wf-textarea {
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-family: $font-sans;
  font-size: 12.5px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.wf-select {
  height: 28px;
  padding: 0 8px;
}

.wf-input {
  height: 32px;
  padding: 0 10px;
  width: 100%;
}

.wf-textarea {
  width: 100%;
  padding: 8px 10px;
  resize: vertical;
  line-height: 1.5;
}

.wf-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.wf-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wf-photo-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wf-hidden-input {
  display: none;
}

.wf-dropzone {
  min-height: 68px;
  padding: 10px;
  background-color: $bg-surface;
  border: 1px dashed $border-strong;
  border-radius: 4px;

  &.is-dragging {
    border-color: $state-working;
    background-color: $bg-elevated;
  }
}

.wf-drop-empty {
  font-size: 12px;
  color: $text-muted;
  text-align: center;
  padding: 12px 0;
}

.wf-photo-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.wf-photo-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  font-size: 11.5px;
  max-width: 200px;
}

.wf-chip-thumb {
  width: 20px;
  height: 20px;
  object-fit: cover;
  border-radius: 2px;
  flex-shrink: 0;
}

.wf-chip-idx {
  color: $term-blue;
  font-size: 10.5px;
  font-weight: 700;
}

.wf-chip-day {
  padding: 0 4px;
  border-radius: 3px;
  background-color: $bg-elevated;
  color: $term-green;
  font-size: 10px;
  font-weight: 700;
}

.wf-module-wrap {
  position: relative;
  margin-left: auto;
}

.wf-module-popover {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 30;
  min-width: 190px;
  padding: 6px 8px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 5px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.wf-module-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: $text-primary;
  cursor: pointer;
}

.wf-module-name {
  white-space: nowrap;
}

.wf-chip-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: $text-primary;
}

.wf-chip-rm {
  background: transparent;
  border: none;
  color: $text-muted;
  cursor: pointer;
  padding: 0 2px;
  font-size: 13px;
  line-height: 1;

  &:hover {
    color: $term-danger;
  }
}

.wf-footer {
  display: flex;
  justify-content: flex-end;
  padding-top: 4px;
}

.wf-btn-sub {
  padding: 3px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 11px;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: $text-primary;
    background-color: $bg-hover;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.wf-btn-primary {
  padding: 7px 16px;
  background-color: $navy-accent;
  border: 1px solid $navy-border;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $navy-accent-hover;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.wf-photo-over-warn {
  font-size: 11px;
  color: $term-yellow;
}

.wf-btn-danger {
  padding: 7px 16px;
  background-color: $bg-error-box;
  border: 1px solid $border-error-box;
  border-radius: 4px;
  color: $term-danger;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.wf-empty-modules {
  padding: 20px 14px;
  background-color: $bg-input;
  border: 1px dashed $border-strong;
  border-radius: 6px;
  color: $text-secondary;
  font-size: 12px;
  text-align: center;
  line-height: 1.5;

  strong {
    color: $text-primary;
  }
}
</style>
