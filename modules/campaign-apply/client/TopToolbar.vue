<template>
  <div class="ca-toolbar">
    <!-- 공고 URL 입력 및 자동 추출 바 (SPEC-02) -->
    <div class="ca-url-row">
      <input
        v-model="urlInput"
        type="text"
        class="ca-input mono"
        :disabled="isBusy || extracting"
        placeholder="네이버 체험단 공고 URL 붙여넣기 (스마트스토어·카페·블로그·네이버 폼 등)"
        @keydown.enter="extractFromUrl"
      />
      <button
        type="button"
        class="ca-btn is-primary"
        :disabled="isBusy || extracting || !urlInput.trim()"
        @click="extractFromUrl"
      >
        {{ extracting ? '불러오는 중...' : '공고 불러오기' }}
      </button>
      <button
        type="button"
        class="ca-btn"
        :disabled="loginBusy"
        title="전용 로컬 Chrome 프로필로 네이버 로그인 창 열기"
        @click="openLoginWindow"
      >
        {{ loginBusy ? '여는 중...' : '네이버 로그인' }}
      </button>
    </div>

    <div class="ca-sub-bar">
      <button
        type="button"
        :class="['ca-tab-pill', { 'is-active': showProfile }]"
        @click="showProfile = !showProfile"
      >
        블로거 프로필 {{ hasProfile ? '(설정됨)' : '(미설정)' }}
      </button>
      <button
        type="button"
        :class="['ca-tab-pill', { 'is-active': showTracker, 'is-urgent': urgentCount > 0 }]"
        @click="showTracker = !showTracker"
      >
        신청·마감 트래커 ({{ campaigns.length }})<template v-if="urgentCount > 0"> · 임박 {{ urgentCount }}</template>
      </button>
      <span v-if="statusMsg" class="ca-ok">{{ statusMsg }}</span>
      <span v-else-if="errorMsg" class="ca-err">{{ errorMsg }}</span>
    </div>

    <!-- 블로거 프로필 설정 드로어 (SPEC-01) -->
    <div v-if="showProfile" class="ca-panel">
      <div class="ca-panel-head">
        <span class="ca-panel-title">블로거 기본 프로필 (비밀번호 미저장 · 로컬 전용)</span>
        <button type="button" class="ca-btn is-primary" :disabled="savingProfile" @click="saveProfile">
          {{ savingProfile ? '저장 중...' : '프로필 저장' }}
        </button>
      </div>
      <div class="ca-grid">
        <label class="ca-field">
          <span>블로그 URL</span>
          <input v-model="profileForm.blogUrl" type="text" class="ca-input mono" placeholder="https://blog.naver.com/..." />
        </label>
        <label class="ca-field">
          <span>닉네임</span>
          <input v-model="profileForm.nickname" type="text" class="ca-input" placeholder="블로그 닉네임" />
        </label>
        <label class="ca-field">
          <span>주력 카테고리</span>
          <input v-model="profileForm.categories" type="text" class="ca-input" placeholder="예: 맛집, 카페, 뷰티, 여행" />
        </label>
        <label class="ca-field">
          <span>선호 방문 시간</span>
          <input v-model="profileForm.visitTimes" type="text" class="ca-input" placeholder="예: 평일 저녁 / 주말 점심" />
        </label>
        <label class="ca-field is-full">
          <span>강점 · 촬영 스타일</span>
          <input v-model="profileForm.strengths" type="text" class="ca-input" placeholder="예: 고화질 음식·인테리어 사진, 클립 짧은 영상 촬영 가능, 마감 준수" />
        </label>
      </div>
    </div>

    <!-- 신청·당첨·마감 트래커 (SPEC-09, SPEC-10, SPEC-11) -->
    <div v-if="showTracker" class="ca-panel">
      <div class="ca-panel-head">
        <div class="ca-filter-group">
          <button
            v-for="f in FILTER_TABS"
            :key="f.id"
            type="button"
            :class="['ca-filter-btn', { 'is-active': filterStatus === f.id }]"
            @click="filterStatus = f.id"
          >
            {{ f.label }}
          </button>
        </div>
        <button type="button" class="ca-btn" @click="loadState">새로고침</button>
      </div>

      <div v-if="filteredCampaigns.length === 0" class="ca-empty">
        저장된 체험단 내역이 없습니다.
      </div>
      <div v-else class="ca-tracker-list">
        <div
          v-for="item in filteredCampaigns"
          :key="item.id"
          :class="['ca-tracker-row', { 'is-urgent': item.isUrgent }]"
        >
          <div class="ca-tr-top">
            <span class="ca-tr-site mono">{{ item.siteName }}</span>
            <span class="ca-tr-title" :title="item.title">{{ item.title }}</span>
            <span v-if="item.reviewDday !== null" :class="['ca-dday', 'mono', { 'is-urgent': item.isUrgent }]">
              리뷰 {{ formatDday(item.reviewDday) }}
            </span>
            <span v-else-if="item.announceDday !== null" class="ca-dday mono">
              발표 {{ formatDday(item.announceDday) }}
            </span>
          </div>

          <div class="ca-tr-controls">
            <select
              :value="item.status"
              class="ca-select"
              aria-label="진행 상태"
              @change="updateItem(item, { status: $event.target.value })"
            >
              <option value="preparing">준비중</option>
              <option value="applied">신청완료</option>
              <option value="won">당첨</option>
              <option value="reviewed">리뷰완료</option>
              <option value="rejected">미선정</option>
            </select>

            <label class="ca-date-field">
              <span>발표</span>
              <input
                :value="item.announceDate"
                type="date"
                class="ca-date-input mono"
                @change="updateItem(item, { announceDate: $event.target.value })"
              />
            </label>

            <label class="ca-date-field">
              <span>마감</span>
              <input
                :value="item.reviewDeadline"
                type="date"
                class="ca-date-input mono"
                @change="updateItem(item, { reviewDeadline: $event.target.value })"
              />
            </label>

            <button
              v-if="item.status === 'won'"
              type="button"
              class="ca-btn is-primary"
              title="당첨된 공고 정보를 네이버 체험단 포스팅 작업 폼으로 넘깁니다"
              @click="sendToBlogForm(item)"
            >
              블로그 글쓰기로 보내기
            </button>

            <button
              type="button"
              class="ca-btn is-danger"
              title="트래커 항목 삭제"
              @click="removeItem(item.id)"
            >
              삭제
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { readJsonResponse } from '@/utils/http';

const FILTER_TABS = [
  { id: 'all', label: '전체' },
  { id: 'applied', label: '신청완료' },
  { id: 'won', label: '당첨' }
];

const props = defineProps({
  agentId: {
    type: String,
    default: ''
  },
  formDraft: {
    type: Object,
    default: () => ({})
  },
  isBusy: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(['action']);

const urlInput = ref((props.formDraft && props.formDraft.campaignUrl) || '');
const extracting = ref(false);
const loginBusy = ref(false);
const savingProfile = ref(false);
const showProfile = ref(false);
const showTracker = ref(false);
const filterStatus = ref('all');
const statusMsg = ref('');
const errorMsg = ref('');

const profileForm = ref({
  blogUrl: '',
  nickname: '',
  categories: '',
  strengths: '',
  visitTimes: ''
});
const campaigns = ref([]);

const hasProfile = computed(() =>
  Boolean(profileForm.value.blogUrl || profileForm.value.nickname || profileForm.value.categories)
);

const urgentCount = computed(() =>
  campaigns.value.filter(c => c && c.isUrgent).length
);

const filteredCampaigns = computed(() => {
  if (filterStatus.value === 'all') return campaigns.value;
  return campaigns.value.filter(c => c && c.status === filterStatus.value);
});

watch(
  () => props.formDraft && props.formDraft.campaignUrl,
  (nextUrl) => {
    if (typeof nextUrl === 'string' && nextUrl !== urlInput.value) {
      urlInput.value = nextUrl;
    }
  }
);

watch(
  () => props.formDraft && props.formDraft.trackerRefreshTick,
  () => {
    loadState();
  }
);

function patchWorkflow(patch) {
  emit('action', {
    type: 'UPDATE_WORKFLOW_FORM',
    payload: {
      agentId: props.agentId,
      patch
    }
  });
}

function formatDday(num) {
  if (num === 0) return 'D-Day';
  return num > 0 ? `D-${num}` : `D+${Math.abs(num)}`;
}

async function loadState() {
  try {
    const res = await fetch('/api/modules/campaign-apply/state');
    const data = await readJsonResponse(res, '체험단 상태 조회');
    if (res.ok && data.ok) {
      if (data.profile) {
        profileForm.value = { ...profileForm.value, ...data.profile };
        patchWorkflow({ bloggerProfile: { ...data.profile } });
      }
      campaigns.value = Array.isArray(data.campaigns) ? data.campaigns : [];
    }
  } catch (_) {}
}

async function saveProfile() {
  savingProfile.value = true;
  errorMsg.value = '';
  statusMsg.value = '';
  try {
    const res = await fetch('/api/modules/campaign-apply/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profileForm.value)
    });
    const data = await readJsonResponse(res, '블로거 프로필 저장');
    if (!res.ok || !data.ok) {
      errorMsg.value = (data && data.error) || '프로필 저장 실패';
      return;
    }
    profileForm.value = { ...profileForm.value, ...data.profile };
    patchWorkflow({ bloggerProfile: { ...data.profile } });
    statusMsg.value = '블로거 프로필 저장 완료';
    showProfile.value = false;
  } catch (err) {
    errorMsg.value = (err && err.message) || '프로필 저장 오류';
  } finally {
    savingProfile.value = false;
  }
}

async function openLoginWindow() {
  loginBusy.value = true;
  errorMsg.value = '';
  statusMsg.value = '';
  try {
    const res = await fetch('/api/modules/campaign-apply/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://nid.naver.com/nidlogin.login' })
    });
    const data = await readJsonResponse(res, '네이버 로그인 창 열기');
    if (!res.ok || !data.ok) {
      errorMsg.value = (data && data.error) || '로그인 창 열기 실패';
      return;
    }
    statusMsg.value = data.message || 'Chrome 로그인 창을 열었습니다.';
  } catch (err) {
    errorMsg.value = (err && err.message) || '로그인 창 열기 오류';
  } finally {
    loginBusy.value = false;
  }
}

async function extractFromUrl() {
  const cleanUrl = urlInput.value.trim();
  if (!cleanUrl || extracting.value) return;
  extracting.value = true;
  errorMsg.value = '';
  statusMsg.value = '';
  try {
    const res = await fetch('/api/modules/campaign-apply/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleanUrl })
    });
    const data = await readJsonResponse(res, '공고 불러오기');
    if (!res.ok || !data.ok) {
      errorMsg.value = (data && data.error) || '공고 불러오기 실패 (본문을 직접 붙여넣어 진행할 수 있습니다)';
      patchWorkflow({ campaignUrl: cleanUrl });
      return;
    }
    const cmp = data.campaign || {};
    patchWorkflow({
      campaignUrl: cmp.url || cleanUrl,
      campaignTitle: cmp.title || '',
      campaignSiteName: cmp.siteName || '네이버 체험단',
      campaignBenefit: cmp.benefit || '',
      campaignDetectedDate: cmp.detectedDate || '',
      guideline: cmp.guidelineText || ''
    });
    statusMsg.value = `${cmp.siteName || '공고'} 불러오기 완료: ${cmp.title || ''}`;
  } catch (err) {
    errorMsg.value = (err && err.message) || '공고 추출 중 오류 발생';
    patchWorkflow({ campaignUrl: cleanUrl });
  } finally {
    extracting.value = false;
  }
}

async function updateItem(item, patch) {
  try {
    const res = await fetch('/api/modules/campaign-apply/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, ...patch })
    });
    const data = await readJsonResponse(res, '트래커 갱신');
    if (res.ok && data.ok && Array.isArray(data.campaigns)) {
      campaigns.value = data.campaigns;
    }
  } catch (_) {}
}

async function removeItem(id) {
  try {
    const res = await fetch(`/api/modules/campaign-apply/campaigns/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    const data = await readJsonResponse(res, '트래커 삭제');
    if (res.ok && data.ok && Array.isArray(data.campaigns)) {
      campaigns.value = data.campaigns;
    }
  } catch (_) {}
}

function sendToBlogForm(item) {
  const parts = [];
  if (item.title) parts.push(`[공고명] ${item.title}`);
  if (item.benefit) parts.push(`[제공 내역] ${item.benefit}`);
  if (item.reviewDeadline) parts.push(`[리뷰 마감일] ${item.reviewDeadline}`);
  if (item.guideline) parts.push('', item.guideline);

  patchWorkflow({
    templateId: 'naver-experience-blog',
    guideline: parts.join('\n').trim()
  });
}

onMounted(() => {
  loadState();
});
</script>

<style lang="scss" scoped>
.ca-toolbar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 5px;
}

.ca-url-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ca-sub-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
}

.ca-tab-pill {
  padding: 3px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11px;
  cursor: pointer;

  &.is-active {
    border-color: $state-working;
    color: $text-primary;
  }

  &.is-urgent {
    border-color: $term-warn;
    color: $term-yellow;
  }
}

.ca-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 9px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.ca-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ca-panel-title {
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
}

.ca-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.ca-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
  color: $text-muted;

  &.is-full {
    grid-column: 1 / -1;
  }
}

.ca-input {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11.5px;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.ca-filter-group {
  display: flex;
  gap: 4px;
}

.ca-filter-btn {
  padding: 2px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 11px;
  cursor: pointer;

  &.is-active {
    background-color: $navy-accent;
    border-color: $navy-border;
    color: $text-primary;
  }
}

.ca-empty {
  font-size: 11.5px;
  color: $text-muted;
  padding: 8px 4px;
}

.ca-tracker-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 240px;
  overflow-y: auto;
}

.ca-tracker-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 8px;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 4px;

  &.is-urgent {
    border-color: $term-warn;
  }
}

.ca-tr-top {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
}

.ca-tr-site {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 3px;
  background-color: $bg-elevated;
  color: $term-blue;
  flex-shrink: 0;
}

.ca-tr-title {
  flex: 1;
  min-width: 0;
  color: $text-primary;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ca-dday {
  font-size: 10.5px;
  color: $text-secondary;
  flex-shrink: 0;

  &.is-urgent {
    color: $term-danger;
    font-weight: 700;
  }
}

.ca-tr-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ca-select,
.ca-date-input {
  padding: 3px 6px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-primary;
  font-size: 11px;
}

.ca-date-field {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: $text-muted;
}

.ca-btn {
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
  }

  &.is-danger {
    border-color: $border-error-box;
    color: $term-danger;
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

.mono {
  font-family: $font-mono;
}
</style>
