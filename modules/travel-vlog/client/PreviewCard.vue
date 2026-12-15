<template>
  <div class="tv-card">
    <div class="tv-head">
      <div class="tv-head-left">
        <span class="tv-badge">브이로그 스토리보드</span>
        <span class="tv-meta mono">{{ editableCuts.length }}컷 · 약 {{ formatDuration(totalDurationSec) }}</span>
      </div>
      <div class="tv-head-actions">
        <button type="button" class="tv-btn" :disabled="rendering" @click="downloadSrt">
          .srt 자막
        </button>
        <button type="button" class="tv-btn" @click="copyText('board', draft.rawText)">
          {{ copiedKind === 'board' ? '복사됨' : '스토리보드 복사' }}
        </button>
        <button
          v-if="draft.descriptionText"
          type="button"
          class="tv-btn"
          @click="copyText('desc', draft.descriptionText)"
        >
          {{ copiedKind === 'desc' ? '복사됨' : '설명·태그 복사' }}
        </button>
      </div>
    </div>

    <!-- 브라우저 내장 동영상 편집·생성 패널 -->
    <div class="tv-render-box">
      <div class="tv-render-controls">
        <select v-model="aspectRatio" class="tv-select" :disabled="rendering" aria-label="영상 비율">
          <option value="16:9">16:9 유튜브 (1280x720)</option>
          <option value="9:16">9:16 쇼츠 (720x1280)</option>
        </select>

        <label class="tv-chk">
          <input v-model="enableZoom" type="checkbox" :disabled="rendering" />
          <span>줌인</span>
        </label>

        <label class="tv-chk">
          <input v-model="burnSubtitles" type="checkbox" :disabled="rendering" />
          <span>자막</span>
        </label>

        <input
          ref="bgmInputRef"
          type="file"
          accept="audio/*"
          class="tv-hidden-input"
          @change="onBgmSelected"
        />
        <button
          type="button"
          class="tv-btn"
          :disabled="rendering"
          @click="triggerBgmPicker"
        >
          {{ bgmFile ? `BGM: ${shortName(bgmFile.name)}` : 'BGM 추가' }}
        </button>
        <button
          v-if="bgmFile && !rendering"
          type="button"
          class="tv-btn"
          title="선택한 BGM 해제"
          @click="clearBgm"
        >
          해제
        </button>

        <button
          v-if="!rendering"
          type="button"
          class="tv-btn is-primary tv-render-go"
          :disabled="editableCuts.length === 0"
          @click="startVideoRender"
        >
          동영상 만들기
        </button>
        <button
          v-else
          type="button"
          class="tv-btn is-danger tv-render-go"
          @click="cancelVideoRender"
        >
          중단
        </button>
      </div>

      <div v-if="rendering" class="tv-progress-wrap">
        <div class="tv-progress-track">
          <div class="tv-progress-fill" :style="{ width: `${renderProgress.percent}%` }"></div>
        </div>
        <div class="tv-progress-meta mono">
          <span>{{ renderProgress.stage }}</span>
          <span>{{ renderProgress.percent }}%<template v-if="renderProgress.remainingSec > 0"> · 약 {{ renderProgress.remainingSec }}초 남음</template></span>
        </div>
      </div>

      <div v-if="renderError" class="tv-render-err">{{ renderError }}</div>

      <div v-if="renderedVideo" class="tv-video-result">
        <video
          :src="renderedVideo.url"
          class="tv-video-player"
          controls
          playsinline
        ></video>
        <div class="tv-video-bar">
          <span class="tv-meta mono">
            {{ renderedVideo.ext.toUpperCase() }} · {{ renderedVideo.width }}x{{ renderedVideo.height }} · {{ formatDuration(renderedVideo.durationSec) }} · {{ formatSizeMb(renderedVideo.sizeBytes) }}
          </span>
          <button type="button" class="tv-btn is-primary" @click="downloadRenderedVideo">
            동영상 다운로드 (.{{ renderedVideo.ext }})
          </button>
        </div>
      </div>
    </div>

    <div v-if="draft.titles.length > 0" class="tv-section">
      <div class="tv-sec-label">영상 제목 후보</div>
      <div class="tv-titles">
        <label
          v-for="(title, idx) in draft.titles"
          :key="idx"
          :class="['tv-title-opt', { 'is-selected': selectedTitleIdx === idx }]"
        >
          <input v-model="selectedTitleIdx" type="radio" :value="idx" />
          <span>{{ title }}</span>
        </label>
      </div>
    </div>

    <div v-if="draft.summaryLines.length > 0" class="tv-section">
      <div class="tv-sec-label">구성 요약</div>
      <ul class="tv-summary-list">
        <li v-for="(line, idx) in draft.summaryLines" :key="idx">{{ line }}</li>
      </ul>
    </div>

    <div class="tv-section">
      <div class="tv-sec-label">컷별 타임라인 ({{ editableCuts.length }}컷 · 초수·자막 직접 수정 가능)</div>
      <div class="tv-cut-list">
        <div v-for="(cut, cIdx) in editableCuts" :key="`${cut.index}-${cut.fileName}-${cIdx}`" class="tv-cut-row">
          <img
            v-if="cut.path"
            :src="buildThumbUrl(cut.path)"
            :alt="cut.fileName"
            class="tv-cut-thumb"
            loading="lazy"
          />
          <div v-else class="tv-cut-thumb is-empty mono">NO IMG</div>

          <div class="tv-cut-body">
            <div class="tv-cut-top">
              <span class="tv-cut-idx mono">컷 {{ cut.index }}</span>
              <label class="tv-sec-edit mono">
                <input
                  v-model.number="cut.durationSec"
                  type="number"
                  min="1"
                  max="20"
                  step="1"
                  class="tv-sec-input mono"
                  :disabled="rendering"
                />
                <span>초</span>
              </label>
              <span v-if="cut.dayIndex" class="tv-cut-day mono">Day {{ cut.dayIndex }}<template v-if="cut.timeLabel"> {{ cut.timeLabel }}</template></span>
              <span class="tv-cut-file mono">{{ cut.fileName }}</span>
            </div>
            <input
              v-model="cut.caption"
              type="text"
              class="tv-caption-input"
              :disabled="rendering"
              placeholder="화면 자막 입력"
            />
            <div v-if="cut.note" class="tv-cut-note">{{ cut.note }}</div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="draft.descriptionText" class="tv-section">
      <div class="tv-sec-label">유튜브 설명 및 태그</div>
      <pre class="tv-desc-pre">{{ draft.descriptionText }}</pre>
    </div>

    <div class="tv-revise-row">
      <input
        v-model="revisionInput"
        type="text"
        class="tv-revise-input"
        :disabled="isBusy"
        placeholder="수정 요청 입력 (예: 컷 3~5번 자막을 더 잔잔하게 다듬고 러닝타임을 1분대로 줄여줘)"
        @keydown.enter="submitRevision"
      />
      <button
        type="button"
        class="tv-btn is-primary"
        :disabled="isBusy || !revisionInput.trim()"
        @click="submitRevision"
      >
        수정 요청
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { buildSrtFromCuts, buildTravelRevisionPrompt } from './parser';
import { renderVlogVideo } from './videoRenderer';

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

const editableCuts = ref([]);
const aspectRatio = ref('16:9');
const enableZoom = ref(true);
const burnSubtitles = ref(true);
const bgmFile = ref(null);
const bgmInputRef = ref(null);

const rendering = ref(false);
const renderError = ref('');
const renderProgress = ref({ percent: 0, stage: '', remainingSec: 0 });
const renderedVideo = ref(null);
let renderAbortCtrl = null;

function revokeRenderedVideo() {
  if (renderedVideo.value && renderedVideo.value.url) {
    URL.revokeObjectURL(renderedVideo.value.url);
  }
  renderedVideo.value = null;
}

watch(
  () => props.draft && props.draft.cuts,
  (cuts) => {
    editableCuts.value = Array.isArray(cuts)
      ? cuts.map(c => ({ ...c, durationSec: Math.max(1, Math.min(20, Number(c.durationSec) || 3)) }))
      : [];
  },
  { immediate: true }
);

const totalDurationSec = computed(() =>
  editableCuts.value.reduce((acc, c) => acc + Math.max(1, Math.min(20, Number(c.durationSec) || 3)), 0)
);

function buildThumbUrl(absPath) {
  return `/api/file/raw?path=${encodeURIComponent(absPath)}`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}분 ${rem}초` : `${rem}초`;
}

function formatSizeMb(bytes) {
  const mb = (Number(bytes) || 0) / (1024 * 1024);
  return `${mb.toFixed(1)}MB`;
}

function shortName(name) {
  const s = String(name || '');
  return s.length > 16 ? `${s.slice(0, 14)}..` : s;
}

function triggerBgmPicker() {
  if (bgmInputRef.value) {
    bgmInputRef.value.value = '';
    bgmInputRef.value.click();
  }
}

function onBgmSelected(ev) {
  const file = ev && ev.target && ev.target.files && ev.target.files[0];
  if (file) bgmFile.value = file;
}

function clearBgm() {
  bgmFile.value = null;
  if (bgmInputRef.value) bgmInputRef.value.value = '';
}

async function startVideoRender() {
  if (rendering.value || editableCuts.value.length === 0) return;
  renderError.value = '';
  revokeRenderedVideo();
  rendering.value = true;
  renderProgress.value = { percent: 0, stage: '준비 중...', remainingSec: totalDurationSec.value };
  renderAbortCtrl = new AbortController();

  try {
    const result = await renderVlogVideo({
      cuts: editableCuts.value,
      aspectRatio: aspectRatio.value,
      enableZoom: enableZoom.value,
      burnSubtitles: burnSubtitles.value,
      bgmFile: bgmFile.value,
      buildImageUrl: buildThumbUrl,
      onProgress: (p) => {
        renderProgress.value = p;
      },
      signal: renderAbortCtrl.signal
    });
    renderedVideo.value = result;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      renderError.value = '동영상 생성이 중단되었습니다.';
    } else {
      renderError.value = (err && err.message) || '동영상 생성 중 오류가 발생했습니다.';
    }
  } finally {
    rendering.value = false;
    renderAbortCtrl = null;
  }
}

function cancelVideoRender() {
  if (renderAbortCtrl) {
    renderAbortCtrl.abort();
  }
}

function downloadRenderedVideo() {
  const vid = renderedVideo.value;
  if (!vid || !vid.url) return;
  const a = document.createElement('a');
  a.href = vid.url;
  a.download = `travel_vlog_${new Date().toISOString().slice(0, 10)}.${vid.ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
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

function downloadSrt() {
  const srt = buildSrtFromCuts(editableCuts.value);
  if (!srt) return;
  const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `travel_vlog_${new Date().toISOString().slice(0, 10)}.srt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function submitRevision() {
  const prompt = buildTravelRevisionPrompt(revisionInput.value);
  if (!prompt || props.isBusy) return;
  revisionInput.value = '';
  emit('action', {
    type: 'SEND_PROMPT',
    payload: {
      agentId: props.agentId,
      prompt,
      preferDirectExecution: true
    }
  });
}

onBeforeUnmount(() => {
  cancelVideoRender();
  revokeRenderedVideo();
});
</script>

<style lang="scss" scoped>
.tv-card {
  margin-top: 10px;
  padding: 12px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.tv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.tv-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tv-badge {
  padding: 2px 7px;
  border-radius: 3px;
  background-color: $navy-accent;
  border: 1px solid $navy-border;
  color: $text-primary;
  font-size: 11px;
  font-weight: 700;
}

.tv-meta {
  font-size: 11px;
  color: $text-secondary;
}

.tv-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.tv-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tv-sec-label {
  font-size: 11px;
  font-weight: 700;
  color: $text-secondary;
}

.tv-titles {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.tv-title-opt {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 9px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  font-size: 12px;
  color: $text-primary;
  cursor: pointer;

  &.is-selected {
    border-color: $state-working;
  }
}

.tv-summary-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: $text-secondary;
  line-height: 1.55;
}

.tv-cut-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 360px;
  overflow-y: auto;
}

.tv-cut-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 5px;
}

.tv-cut-thumb {
  width: 68px;
  height: 52px;
  object-fit: cover;
  border-radius: 4px;
  border: 1px solid $border-subtle;
  flex-shrink: 0;

  &.is-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: $bg-elevated;
    color: $text-muted;
    font-size: 9.5px;
  }
}

.tv-cut-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tv-cut-top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
}

.tv-cut-idx {
  color: $term-blue;
  font-weight: 700;
}

.tv-cut-sec {
  padding: 0 5px;
  background-color: $bg-elevated;
  border-radius: 3px;
  color: $text-secondary;
}

.tv-cut-day {
  color: $term-green;
}

.tv-cut-file {
  color: $text-muted;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tv-cut-caption {
  font-size: 12.5px;
  color: $text-primary;
  font-weight: 600;
  line-height: 1.45;
}

.tv-cut-note {
  font-size: 11px;
  color: $text-muted;
}

.tv-desc-pre {
  margin: 0;
  padding: 8px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-secondary;
  font-family: $font-sans;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}

.tv-revise-row {
  display: flex;
  gap: 6px;
}

.tv-revise-input {
  flex: 1;
  min-width: 0;
  padding: 6px 9px;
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

.tv-render-box {
  padding: 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 5px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tv-render-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.tv-select {
  padding: 4px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11px;
}

.tv-chk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: $text-secondary;
  cursor: pointer;
}

.tv-hidden-input {
  display: none;
}

.tv-render-go {
  margin-left: auto;
}

.tv-progress-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tv-progress-track {
  width: 100%;
  height: 6px;
  background-color: $bg-elevated;
  border-radius: 3px;
  overflow: hidden;
}

.tv-progress-fill {
  height: 100%;
  background-color: $state-working;
  transition: width 0.2s linear;
}

.tv-progress-meta {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  color: $text-secondary;
}

.tv-render-err {
  font-size: 11px;
  color: $term-danger;
}

.tv-video-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tv-video-player {
  width: 100%;
  max-height: 360px;
  border-radius: 5px;
  border: 1px solid $border-strong;
  background-color: $bg-base;
}

.tv-video-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.tv-sec-edit {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: $text-secondary;
}

.tv-sec-input {
  width: 44px;
  padding: 1px 4px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-primary;
  font-size: 11px;
  text-align: center;
}

.tv-caption-input {
  width: 100%;
  padding: 4px 7px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  font-size: 12px;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.tv-btn {
  padding: 4px 9px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11px;
  cursor: pointer;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
    color: $text-primary;
  }

  &.is-primary {
    background-color: $navy-accent;
    border-color: $navy-border;
    color: $text-primary;
    font-weight: 600;

    &:hover:not(:disabled) {
      background-color: $navy-accent-hover;
    }
  }

  &.is-danger {
    background-color: $bg-elevated;
    border-color: $state-danger;
    color: $term-danger;
    font-weight: 600;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.mono {
  font-family: $font-mono;
}
</style>
