<template>
  <div class="ig-preview-card">
    <div class="ig-head">
      <span class="ig-title-tag">인스타 미리보기</span>
      <span :class="['ig-stats', 'mono', { 'is-over': draft.isOverLimit }]">
        {{ draft.captionCharCount.toLocaleString() }} / {{ draft.captionLimit.toLocaleString() }}자
        · 태그 {{ draft.hashtagCount }}개
        · 사진 {{ draft.slideCount }}장
      </span>
      <div class="ig-copy-actions">
        <button
          v-if="draft.captionText"
          type="button"
          class="ig-btn-sub"
          @click="copyText('caption', draft.captionText)"
        >
          {{ copiedKind === 'caption' ? '캡션 복사됨' : '캡션 복사' }}
        </button>
        <button
          v-if="draft.hashtagText"
          type="button"
          class="ig-btn-sub"
          @click="copyText('hashtag', draft.hashtagText)"
        >
          {{ copiedKind === 'hashtag' ? '태그 복사됨' : '태그 복사' }}
        </button>
        <button
          v-if="draft.fullText"
          type="button"
          class="ig-btn-primary-sm"
          @click="copyText('full', draft.fullText)"
        >
          {{ copiedKind === 'full' ? '전체 복사됨' : '전체 복사' }}
        </button>
      </div>
    </div>

    <div v-if="draft.slides.length > 0" class="ig-section">
      <div class="ig-sec-label">사진 순서 ({{ draft.slides.length }}/10)</div>
      <div class="ig-slides-strip">
        <div v-for="slide in draft.slides" :key="`s-${slide.order}-${slide.fileName}`" class="ig-slide-item">
          <div class="ig-slide-thumb-wrap">
            <img
              v-if="slide.path && slide.isImage"
              :src="buildImageUrl(slide.path)"
              :alt="slide.fileName"
              class="ig-slide-thumb"
              loading="lazy"
            />
            <div v-else class="ig-slide-placeholder mono">{{ slide.order }}</div>
            <span :class="['ig-slide-badge', 'mono', { 'is-cover': slide.isCover }]">
              {{ slide.isCover ? '1 커버' : slide.order }}
            </span>
          </div>
          <div class="ig-slide-name mono" :title="slide.fileName">{{ slide.fileName }}</div>
          <div v-if="slide.note" class="ig-slide-note" :title="slide.note">{{ slide.note }}</div>
        </div>
      </div>
    </div>

    <div v-if="draft.checks.length > 0" class="ig-section">
      <div class="ig-sec-label">체크리스트</div>
      <ul class="ig-check-list">
        <li v-for="(item, idx) in draft.checks" :key="`chk-${idx}`">{{ item }}</li>
      </ul>
    </div>

    <div v-if="draft.captionText" class="ig-section">
      <div class="ig-sec-label">캡션</div>
      <div class="ig-caption-box">{{ draft.captionText }}</div>
    </div>

    <div v-if="draft.hashtagText" class="ig-section">
      <div class="ig-sec-label">해시태그</div>
      <div class="ig-hashtag-box mono">{{ draft.hashtagText }}</div>
    </div>

    <div class="ig-revision-row">
      <input
        v-model="revisionInput"
        type="text"
        class="ig-revision-input"
        :disabled="isBusy"
        placeholder="수정 요청 (예: 첫 줄 훅 더 짧게, 해시태그 8개로 줄여줘)"
        @keydown.enter="submitRevision"
      />
      <button
        type="button"
        class="ig-btn-primary"
        :disabled="isBusy || !revisionInput.trim()"
        @click="submitRevision"
      >
        수정 요청
      </button>
    </div>

    <div class="ig-chrome-bar">
      <div class="ig-chrome-status">
        <span v-if="igState.error" class="ig-status-err">{{ igState.error }}</span>
        <span v-else-if="igState.message" class="ig-status-ok">{{ igState.message }}</span>
      </div>
      <div class="ig-chrome-actions">
        <button
          v-if="igState.needsLogin"
          type="button"
          class="ig-btn-sub"
          :disabled="igState.loading"
          @click="openInstagramLogin"
        >
          인스타 로그인 창 열기
        </button>
        <button
          type="button"
          class="ig-btn-upload"
          :disabled="igState.loading || isBusy || resolvedPhotoPaths.length === 0"
          :title="resolvedPhotoPaths.length === 0 ? '업로드할 사진 파일을 1장 이상 첨부해 주세요' : 'Chrome에서 사진·캡션 입력까지만 자동 준비 (최종 공유는 직접 클릭)'"
          @click="prepareInstagramPost"
        >
          {{ igState.loading ? '업로드 준비 중...' : '인스타 업로드 준비' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { readJsonResponse } from '@/utils/http';
import { buildInstagramRevisionPrompt } from './parser';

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
  },
  attachments: {
    type: Array,
    default: () => []
  }
});

const emit = defineEmits(['action']);

const revisionInput = ref('');
const copiedKind = ref('');
const igState = ref({
  loading: false,
  message: '',
  error: '',
  needsLogin: false
});

watch(
  () => props.agentId,
  () => {
    igState.value = { loading: false, message: '', error: '', needsLogin: false };
  }
);

const resolvedPhotoPaths = computed(() => {
  const fromSlides = Array.isArray(props.draft && props.draft.slides)
    ? props.draft.slides.map(s => s && s.path).filter(Boolean)
    : [];
  if (fromSlides.length > 0) return fromSlides.slice(0, 10);
  return (Array.isArray(props.attachments) ? props.attachments : [])
    .filter(a => a && a.isImage && a.path)
    .map(a => a.path)
    .slice(0, 10);
});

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
  const prompt = buildInstagramRevisionPrompt(revisionInput.value);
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

async function openInstagramLogin() {
  if (igState.value.loading) return;
  igState.value = { loading: true, message: '인스타그램 로그인 창 여는 중...', error: '', needsLogin: false };
  try {
    const res = await fetch('/api/modules/instagram-post/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await readJsonResponse(res, '인스타그램 로그인 창 열기');
    if (!res.ok || !data.ok) {
      igState.value = { loading: false, message: '', error: (data && data.error) || '로그인 창 열기 실패', needsLogin: true };
      return;
    }
    igState.value = { loading: false, message: data.message || '로그인 완료 후 다시 업로드 준비를 눌러주세요.', error: '', needsLogin: false };
  } catch (err) {
    igState.value = { loading: false, message: '', error: (err && err.message) || '로그인 창 열기 오류', needsLogin: true };
  }
}

async function prepareInstagramPost() {
  if (igState.value.loading || props.isBusy || resolvedPhotoPaths.value.length === 0) return;
  igState.value = { loading: true, message: '인스타그램 업로드 준비 중...', error: '', needsLogin: false };
  try {
    const res = await fetch('/api/modules/instagram-post/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        caption: (props.draft && props.draft.fullText) || '',
        photoPaths: resolvedPhotoPaths.value
      })
    });
    const data = await readJsonResponse(res, '인스타그램 업로드 준비');
    if (!res.ok || !data.ok) {
      igState.value = {
        loading: false,
        message: '',
        error: (data && data.error) || '업로드 준비 실패',
        needsLogin: Boolean(data && data.needsLogin)
      };
      return;
    }
    igState.value = {
      loading: false,
      message: data.message || '사진 및 캡션 입력 완료 (Chrome에서 최종 공유를 눌러주세요)',
      error: '',
      needsLogin: false
    };
  } catch (err) {
    igState.value = {
      loading: false,
      message: '',
      error: (err && err.message) || '업로드 준비 중 오류 발생',
      needsLogin: false
    };
  }
}
</script>

<style lang="scss" scoped>
.ig-preview-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 4px;
}

.ig-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ig-title-tag {
  font-size: 11px;
  font-weight: 700;
  color: $term-blue;
}

.ig-stats {
  font-size: 11px;
  color: $text-muted;

  &.is-over {
    color: $term-danger;
    font-weight: 700;
  }
}

.ig-copy-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ig-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ig-sec-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
}

.ig-slides-strip {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.ig-slide-item {
  width: 116px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.ig-slide-thumb-wrap {
  position: relative;
  width: 100%;
  height: 82px;
  border-radius: 3px;
  overflow: hidden;
  background-color: $bg-base;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ig-slide-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ig-slide-placeholder {
  font-size: 14px;
  font-weight: 700;
  color: $text-muted;
}

.ig-slide-badge {
  position: absolute;
  top: 4px;
  left: 4px;
  padding: 1px 5px;
  border-radius: 3px;
  background-color: rgba(15, 23, 42, 0.85);
  border: 1px solid $border-strong;
  color: $text-primary;
  font-size: 10px;
  font-weight: 700;

  &.is-cover {
    background-color: $navy-accent;
    border-color: $state-working;
  }
}

.ig-slide-name {
  font-size: 10.5px;
  color: $text-primary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ig-slide-note {
  font-size: 10.5px;
  color: $text-muted;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.ig-check-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  color: $text-secondary;
}

.ig-caption-box {
  padding: 10px 12px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.ig-hashtag-box {
  padding: 8px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $term-blue;
  font-size: 11.5px;
  line-height: 1.5;
  word-break: break-word;
}

.ig-revision-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ig-revision-input {
  flex: 1;
  height: 30px;
  padding: 0 9px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12px;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.ig-btn-sub,
.ig-btn-primary-sm,
.ig-btn-primary {
  height: 26px;
  padding: 0 9px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.ig-btn-sub {
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  color: $text-secondary;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
    color: $text-primary;
  }
}

.ig-btn-primary-sm {
  background-color: $navy-accent;
  border: 1px solid $navy-border;
  color: $text-primary;

  &:hover:not(:disabled) {
    background-color: $navy-accent-hover;
  }
}

.ig-btn-primary {
  height: 30px;
  padding: 0 12px;
  background-color: $navy-accent;
  border: 1px solid $navy-border;
  color: $text-primary;

  &:hover:not(:disabled) {
    background-color: $navy-accent-hover;
  }
}

.ig-chrome-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
  flex-wrap: wrap;
}

.ig-chrome-status {
  flex: 1;
  min-width: 140px;
  font-size: 11px;
  line-height: 1.4;
}

.ig-status-ok {
  color: $term-green;
}

.ig-status-err {
  color: $term-danger;
}

.ig-chrome-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ig-btn-upload {
  height: 28px;
  padding: 0 12px;
  border-radius: 4px;
  background-color: $navy-accent;
  border: 1px solid $state-working;
  color: $text-primary;
  font-size: 11.5px;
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

.mono {
  font-family: $font-mono;
}
</style>
