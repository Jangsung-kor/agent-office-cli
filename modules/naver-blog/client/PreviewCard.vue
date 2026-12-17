<template>
  <div class="blog-preview-card">
    <div class="bp-head">
      <span class="bp-title-tag">미리보기</span>
      <span class="bp-stats mono">
        약 {{ draft.charCountNoSpaces.toLocaleString() }}자 · 사진 {{ draft.photoCount }}장
      </span>
      <div class="bp-copy-actions">
        <button
          v-if="selectedTitle"
          type="button"
          class="bp-btn-sub"
          @click="copyText('title', selectedTitle)"
        >
          {{ copiedKind === 'title' ? '제목 복사됨' : '제목 복사' }}
        </button>
        <button
          type="button"
          class="bp-btn-sub"
          @click="copyText('body', draft.plainText)"
        >
          {{ copiedKind === 'body' ? '본문 복사됨' : '본문 복사' }}
        </button>
      </div>
    </div>

    <div v-if="draft.titles.length > 0" class="bp-section">
      <div class="bp-sec-label">제목</div>
      <div class="bp-title-list">
        <button
          v-for="(t, idx) in draft.titles"
          :key="`t-${idx}`"
          type="button"
          :class="['bp-title-opt', { 'is-selected': selectedTitleIdx === idx }]"
          @click="selectedTitleIdx = idx"
        >
          {{ t }}
        </button>
      </div>
    </div>

    <div v-if="draft.checks.length > 0" class="bp-section">
      <div class="bp-sec-label">가이드 체크</div>
      <ul class="bp-check-list">
        <li v-for="(item, idx) in draft.checks" :key="`chk-${idx}`">{{ item }}</li>
      </ul>
    </div>

    <div class="bp-section">
      <div class="bp-sec-label">본문 구성</div>
      <div class="bp-blocks">
        <template v-for="(blk, idx) in draft.blocks" :key="`blk-${idx}`">
          <div v-if="blk.type === 'text'" class="bp-text-block">{{ blk.content }}</div>
          <div v-else class="bp-photo-block">
            <img
              v-if="blk.path && blk.isImage"
              :src="buildImageUrl(blk.path)"
              :alt="blk.fileName"
              class="bp-photo-thumb"
              loading="lazy"
            />
            <span class="bp-photo-caption mono">[사진] {{ blk.fileName }}</span>
          </div>
        </template>
      </div>
    </div>

    <div class="bp-revision-row">
      <input
        v-model="revisionInput"
        type="text"
        class="bp-revision-input"
        :disabled="isBusy"
        placeholder="수정 요청 (예: 도입부 짧게, 사진 2번 제외)"
        @keydown.enter="submitRevision"
      />
      <button
        type="button"
        class="bp-btn-primary"
        :disabled="isBusy || !revisionInput.trim()"
        @click="submitRevision"
      >
        수정 요청
      </button>
    </div>

    <div class="bp-naver-bar">
      <div class="bp-naver-status">
        <span v-if="naverState.error" class="bp-status-err">{{ naverState.error }}</span>
        <span v-else-if="naverState.message" class="bp-status-ok">{{ naverState.message }}</span>
      </div>
      <div class="bp-naver-actions">
        <button
          v-if="naverState.needsLogin"
          type="button"
          class="bp-btn-sub"
          :disabled="naverState.loading"
          @click="openNaverLogin"
        >
          네이버 로그인 창 열기
        </button>
        <button
          type="button"
          class="bp-btn-naver"
          :disabled="naverState.loading || isBusy"
          @click="exportToNaverDraft"
        >
          {{ naverState.loading ? '임시저장 중...' : '네이버 임시저장' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { readJsonResponse } from '@/utils/http';
import { buildBlogRevisionPrompt } from './parser';

const props = defineProps({
  draft: {
    type: Object,
    required: true
  },
  agentId: {
    type: String,
    default: ''
  },
  isBusy: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(['action']);

const selectedTitleIdx = ref(0);
const revisionInput = ref('');
const copiedKind = ref('');
const naverState = ref({
  loading: false,
  message: '',
  error: '',
  needsLogin: false
});

const selectedTitle = computed(() =>
  (props.draft && Array.isArray(props.draft.titles) && props.draft.titles[selectedTitleIdx.value]) || ''
);

watch(
  () => props.draft && props.draft.titles && props.draft.titles.length,
  () => {
    selectedTitleIdx.value = 0;
  }
);

watch(
  () => props.agentId,
  () => {
    naverState.value = { loading: false, message: '', error: '', needsLogin: false };
  }
);

function buildImageUrl(absPath) {
  return `/api/file/raw?path=${encodeURIComponent(absPath)}`;
}

async function copyText(kind, text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copiedKind.value = kind;
    setTimeout(() => {
      if (copiedKind.value === kind) copiedKind.value = '';
    }, 1400);
  } catch (_) {}
}

function submitRevision() {
  const prompt = buildBlogRevisionPrompt(revisionInput.value);
  if (!prompt || props.isBusy) return;
  revisionInput.value = '';
  emit('action', {
    type: 'SEND_PROMPT',
    payload: {
      agentId: props.agentId,
      preferDirectExecution: true,
      prompt
    }
  });
}

async function openNaverLogin() {
  if (naverState.value.loading) return;
  naverState.value = { loading: true, message: '네이버 로그인 창 여는 중...', error: '', needsLogin: false };
  try {
    const res = await fetch('/api/modules/naver-blog/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await readJsonResponse(res, '네이버 로그인 창 열기');
    if (!res.ok || !data.ok) {
      naverState.value = { loading: false, message: '', error: (data && data.error) || '로그인 창 열기 실패', needsLogin: true };
      return;
    }
    naverState.value = { loading: false, message: data.message || '로그인 완료 후 다시 임시저장을 눌러주세요.', error: '', needsLogin: false };
  } catch (err) {
    naverState.value = { loading: false, message: '', error: (err && err.message) || '로그인 창 열기 오류', needsLogin: true };
  }
}

async function exportToNaverDraft() {
  if (naverState.value.loading || props.isBusy) return;
  naverState.value = { loading: true, message: '네이버 임시저장 준비 중...', error: '', needsLogin: false };
  try {
    const res = await fetch('/api/modules/naver-blog/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: selectedTitle.value,
        blocks: (props.draft && props.draft.blocks) || []
      })
    });
    const data = await readJsonResponse(res, '네이버 임시저장');
    if (!res.ok || !data.ok) {
      naverState.value = {
        loading: false,
        message: '',
        error: (data && data.error) || '임시저장 실패',
        needsLogin: Boolean(data && data.needsLogin)
      };
      return;
    }
    naverState.value = {
      loading: false,
      message: data.message || '네이버 블로그 임시저장 완료',
      error: '',
      needsLogin: false
    };
  } catch (err) {
    naverState.value = {
      loading: false,
      message: '',
      error: (err && err.message) || '임시저장 중 오류 발생',
      needsLogin: false
    };
  }
}
</script>

<style lang="scss" scoped>
.blog-preview-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 4px;
}

.bp-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.bp-title-tag {
  font-size: 11px;
  font-weight: 700;
  color: $term-green;
}

.bp-stats {
  font-size: 11px;
  color: $text-muted;
}

.bp-copy-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.bp-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.bp-sec-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
}

.bp-title-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bp-title-opt {
  text-align: left;
  padding: 6px 9px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 12.5px;
  cursor: pointer;

  &.is-selected {
    border-color: $state-working;
    color: $text-primary;
    background-color: $bg-elevated;
  }
}

.bp-check-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  color: $text-secondary;
}

.bp-blocks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.bp-text-block {
  font-size: 12.5px;
  line-height: 1.6;
  color: $text-primary;
  white-space: pre-wrap;
  word-break: break-word;
}

.bp-photo-block {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 6px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.bp-photo-thumb {
  max-width: 240px;
  max-height: 160px;
  object-fit: cover;
  border-radius: 3px;
  border: 1px solid $border-strong;
}

.bp-photo-caption {
  font-size: 11px;
  color: $term-blue;
}

.bp-revision-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
}

.bp-revision-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 9px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }
}

.bp-btn-sub {
  padding: 3px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 11px;
  cursor: pointer;

  &:hover {
    color: $text-primary;
    background-color: $bg-hover;
  }
}

.bp-btn-primary {
  height: 30px;
  padding: 0 12px;
  background-color: $navy-accent;
  border: 1px solid $navy-border;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    background-color: $navy-accent-hover;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.bp-naver-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
}

.bp-naver-status {
  font-size: 11.5px;
  flex: 1;
  min-width: 140px;
}

.bp-status-ok {
  color: $term-green;
}

.bp-status-err {
  color: $term-danger;
}

.bp-naver-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.bp-btn-naver {
  height: 30px;
  padding: 0 13px;
  background-color: $bg-stream;
  border: 1px solid $border-stream;
  border-radius: 4px;
  color: $term-green;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}
</style>
