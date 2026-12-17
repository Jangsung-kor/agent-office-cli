<template>
  <div class="ca-card">
    <div class="ca-head">
      <div class="ca-head-left">
        <span class="ca-badge">체험단 신청 멘트</span>
        <span class="ca-meta mono">{{ activePitchText.length }}자</span>
      </div>
      <div class="ca-head-actions">
        <button type="button" class="ca-btn" @click="copyPitch">
          {{ copied ? '복사됨' : '멘트 복사' }}
        </button>
        <button type="button" class="ca-btn" :disabled="savingTracker" @click="saveToTracker('applied')">
          {{ savingTracker ? '저장 중...' : '신청완료로 트래커 저장' }}
        </button>
      </div>
    </div>

    <div v-if="draft.summary.length > 0" class="ca-section">
      <div class="ca-sec-label">공고 핵심 요약</div>
      <ul class="ca-list">
        <li v-for="(line, idx) in draft.summary" :key="`sum-${idx}`">{{ line }}</li>
      </ul>
    </div>

    <div class="ca-section">
      <div class="ca-sec-label">맞춤 신청 멘트 (선택 후 직접 수정 가능)</div>
      <div v-if="editablePitches.length > 1" class="ca-pitch-tabs">
        <button
          v-for="(p, idx) in editablePitches"
          :key="`pt-${idx}`"
          type="button"
          :class="['ca-pitch-tab', { 'is-active': selectedPitchIdx === idx }]"
          @click="selectedPitchIdx = idx"
        >
          {{ p.label }}
        </button>
      </div>
      <textarea
        v-if="editablePitches[selectedPitchIdx]"
        v-model="editablePitches[selectedPitchIdx].text"
        class="ca-pitch-textarea"
        rows="5"
        placeholder="신청 멘트를 직접 다듬을 수 있습니다"
      ></textarea>
    </div>

    <div v-if="draft.checkpoints.length > 0" class="ca-section">
      <div class="ca-sec-label">당첨 시 체크포인트</div>
      <ul class="ca-list">
        <li v-for="(line, idx) in draft.checkpoints" :key="`chk-${idx}`">{{ line }}</li>
      </ul>
    </div>

    <!-- 로컬 Chrome 반자동 신청 준비 바 (SPEC-06, SPEC-07, SPEC-08) -->
    <div class="ca-chrome-bar">
      <div class="ca-chrome-status">
        <span v-if="chromeState.error" class="ca-err">{{ chromeState.error }}</span>
        <span v-else-if="chromeState.message" class="ca-ok">{{ chromeState.message }}</span>
        <span v-else class="ca-muted">최종 [신청/등록] 버튼은 Chrome 창에서 직접 클릭하세요.</span>
      </div>
      <div class="ca-chrome-actions">
        <button
          v-if="chromeState.needsLogin"
          type="button"
          class="ca-btn"
          :disabled="chromeState.loading"
          @click="openLoginWindow"
        >
          네이버 로그인 창 열기
        </button>
        <button
          type="button"
          class="ca-btn is-primary"
          :disabled="chromeState.loading || isBusy || !targetUrl"
          :title="targetUrl ? 'Chrome에서 공고를 열고 신청 입력칸까지만 자동으로 채웁니다' : '상단에 체험단 공고 URL을 입력해 주세요'"
          @click="fillFormInChrome"
        >
          {{ chromeState.loading ? '폼 채우는 중...' : 'Chrome 신청 폼 채우기' }}
        </button>
      </div>
    </div>

    <!-- 한 줄 수정 요청 (SPEC-05) -->
    <div class="ca-revise-row">
      <input
        v-model="revisionInput"
        type="text"
        class="ca-revise-input"
        :disabled="isBusy"
        placeholder="수정 요청 (예: 150자 이내로 줄이고 주말 방문 가능 문구 넣어줘)"
        @keydown.enter="submitRevision"
      />
      <button
        type="button"
        class="ca-btn is-primary"
        :disabled="isBusy || !revisionInput.trim()"
        @click="submitRevision"
      >
        수정 요청
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { readJsonResponse } from '@/utils/http';
import { buildCampaignRevisionPrompt } from './parser';

const props = defineProps({
  draft: {
    type: Object,
    required: true
  },
  formDraft: {
    type: Object,
    default: () => ({})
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

const selectedPitchIdx = ref(0);
const editablePitches = ref([]);
const revisionInput = ref('');
const copied = ref(false);
const savingTracker = ref(false);
const chromeState = ref({
  loading: false,
  message: '',
  error: '',
  needsLogin: false
});

watch(
  () => props.draft && props.draft.pitches,
  (list) => {
    editablePitches.value = Array.isArray(list) ? list.map(p => ({ ...p })) : [];
    selectedPitchIdx.value = 0;
  },
  { immediate: true }
);

const activePitchText = computed(() =>
  (editablePitches.value[selectedPitchIdx.value] && editablePitches.value[selectedPitchIdx.value].text) || ''
);

const targetUrl = computed(() =>
  String((props.formDraft && props.formDraft.campaignUrl) || '').trim()
);

async function copyPitch() {
  const text = activePitchText.value.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1400);
  } catch (_) {}
}

async function openLoginWindow() {
  chromeState.value = { loading: true, message: '네이버 로그인 창 여는 중...', error: '', needsLogin: false };
  try {
    const res = await fetch('/api/modules/campaign-apply/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://nid.naver.com/nidlogin.login' })
    });
    const data = await readJsonResponse(res, '네이버 로그인 창 열기');
    if (!res.ok || !data.ok) {
      chromeState.value = { loading: false, message: '', error: (data && data.error) || '로그인 창 열기 실패', needsLogin: true };
      return;
    }
    chromeState.value = { loading: false, message: data.message || '로그인 후 다시 시도해 주세요.', error: '', needsLogin: false };
  } catch (err) {
    chromeState.value = { loading: false, message: '', error: (err && err.message) || '로그인 창 열기 오류', needsLogin: true };
  }
}

async function fillFormInChrome() {
  if (!targetUrl.value || chromeState.value.loading) return;
  chromeState.value = { loading: true, message: 'Chrome에서 공고 열기 및 신청 폼 채우는 중...', error: '', needsLogin: false };
  try {
    const res = await fetch('/api/modules/campaign-apply/fill-form', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: targetUrl.value,
        pitchText: activePitchText.value
      })
    });
    const data = await readJsonResponse(res, 'Chrome 신청 폼 채우기');
    if (!res.ok || !data.ok) {
      chromeState.value = {
        loading: false,
        message: '',
        error: (data && data.error) || '신청 폼 채우기 실패',
        needsLogin: Boolean(data && data.needsLogin)
      };
      return;
    }
    if (data.fallbackClipboard) {
      await copyPitch();
    }
    chromeState.value = {
      loading: false,
      message: data.message || '입력 완료. Chrome에서 확인 후 최종 신청 버튼을 클릭해 주세요.',
      error: '',
      needsLogin: false
    };
  } catch (err) {
    chromeState.value = {
      loading: false,
      message: '',
      error: (err && err.message) || 'Chrome 연동 중 오류 발생',
      needsLogin: false
    };
  }
}

async function saveToTracker(status = 'applied') {
  savingTracker.value = true;
  try {
    const res = await fetch('/api/modules/campaign-apply/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: (props.formDraft && props.formDraft.campaignTitle) || (props.draft.summary[0] || '네이버 체험단'),
        url: targetUrl.value,
        siteName: (props.formDraft && props.formDraft.campaignSiteName) || '네이버 체험단',
        benefit: (props.formDraft && props.formDraft.campaignBenefit) || '',
        guideline: (props.formDraft && props.formDraft.guideline) || '',
        pitchText: activePitchText.value,
        announceDate: (props.formDraft && props.formDraft.campaignDetectedDate) || '',
        status
      })
    });
    const data = await readJsonResponse(res, '트래커 저장');
    if (res.ok && data.ok) {
      chromeState.value = {
        ...chromeState.value,
        error: '',
        message: '신청·마감 트래커에 저장했습니다.'
      };
      emit('action', {
        type: 'UPDATE_WORKFLOW_FORM',
        payload: {
          agentId: props.agentId,
          patch: { trackerRefreshTick: Date.now() }
        }
      });
    }
  } finally {
    savingTracker.value = false;
  }
}

function submitRevision() {
  const prompt = buildCampaignRevisionPrompt(revisionInput.value);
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
</script>

<style lang="scss" scoped>
.ca-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 5px;
}

.ca-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ca-head-left,
.ca-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ca-badge {
  padding: 2px 7px;
  border-radius: 3px;
  background-color: $navy-accent;
  border: 1px solid $navy-border;
  color: $text-primary;
  font-size: 11px;
  font-weight: 700;
}

.ca-meta {
  font-size: 11px;
  color: $text-secondary;
}

.ca-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ca-sec-label {
  font-size: 11px;
  font-weight: 700;
  color: $text-secondary;
}

.ca-list {
  margin: 0;
  padding-left: 16px;
  font-size: 12px;
  color: $text-secondary;
  line-height: 1.5;
}

.ca-pitch-tabs {
  display: flex;
  gap: 6px;
}

.ca-pitch-tab {
  padding: 4px 10px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11.5px;
  cursor: pointer;

  &.is-active {
    border-color: $state-working;
    background-color: $bg-elevated;
    color: $text-primary;
    font-weight: 600;
  }
}

.ca-pitch-textarea {
  width: 100%;
  padding: 8px 10px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-family: $font-sans;
  font-size: 12.5px;
  line-height: 1.55;
  resize: vertical;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.ca-chrome-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
}

.ca-chrome-status {
  flex: 1;
  min-width: 150px;
  font-size: 11.5px;
}

.ca-chrome-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ca-revise-row {
  display: flex;
  gap: 6px;
}

.ca-revise-input {
  flex: 1;
  min-width: 0;
  padding: 6px 9px;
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

.ca-btn {
  padding: 4px 10px;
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

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.ca-ok {
  color: $term-green;
}

.ca-err {
  color: $term-danger;
}

.ca-muted {
  color: $text-muted;
}

.mono {
  font-family: $font-mono;
}
</style>
