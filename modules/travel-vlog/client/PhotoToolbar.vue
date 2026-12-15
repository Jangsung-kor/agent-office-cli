<template>
  <div class="tv-toolbar">
    <div class="tv-row">
      <input
        v-model="folderPath"
        type="text"
        class="tv-input mono"
        :disabled="isBusy || scanning"
        placeholder="여행 사진 폴더 경로 (예: E:\Photos\경주여행)"
        @keydown.enter="scanFolder"
      />
      <button
        type="button"
        class="tv-btn is-primary"
        :disabled="isBusy || scanning || !folderPath.trim()"
        @click="scanFolder"
      >
        {{ scanning ? '스캔 중...' : '폴더 스캔' }}
      </button>
      <button
        v-if="attachments.length > 1"
        type="button"
        class="tv-btn"
        :disabled="isBusy || scanning"
        title="첨부된 사진의 EXIF 촬영 시각을 읽어 시간순 정렬"
        @click="sortAttachedPhotos"
      >
        시각순 정렬
      </button>
    </div>
    <div v-if="statusMsg || errorMsg" class="tv-status-row">
      <span v-if="errorMsg" class="tv-err">{{ errorMsg }}</span>
      <span v-else class="tv-ok">{{ statusMsg }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { readJsonResponse } from '@/utils/http';

const props = defineProps({
  agentId: {
    type: String,
    default: ''
  },
  attachments: {
    type: Array,
    default: () => []
  },
  maxPhotos: {
    type: Number,
    default: 30
  },
  isBusy: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(['action']);
const folderPath = ref('');
const scanning = ref(false);
const statusMsg = ref('');
const errorMsg = ref('');

async function runScan(bodyPayload) {
  scanning.value = true;
  errorMsg.value = '';
  statusMsg.value = '';
  try {
    const res = await fetch('/api/modules/travel-vlog/scan-photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload)
    });
    const data = await readJsonResponse(res, '여행 사진 스캔');
    if (!res.ok || !data.ok) {
      errorMsg.value = (data && data.error) || '사진 스캔 실패';
      return;
    }
    const photos = Array.isArray(data.photos) ? data.photos : [];
    if (photos.length === 0) {
      errorMsg.value = '이미지 파일을 찾지 못했습니다.';
      return;
    }
    emit('action', {
      type: 'SET_WORKFLOW_PHOTOS',
      payload: {
        agentId: props.agentId,
        photos
      }
    });
    statusMsg.value = `${photos.length}장 (${data.dayCount || 1}일차) 촬영 시각순 정렬 완료`;
  } catch (err) {
    errorMsg.value = (err && err.message) || '사진 스캔 중 오류 발생';
  } finally {
    scanning.value = false;
  }
}

function scanFolder() {
  const clean = folderPath.value.trim();
  if (!clean || scanning.value || props.isBusy) return;
  runScan({ folderPath: clean });
}

function sortAttachedPhotos() {
  const paths = (props.attachments || []).map(p => p && p.path).filter(Boolean);
  if (paths.length === 0 || scanning.value || props.isBusy) return;
  runScan({ paths });
}
</script>

<style lang="scss" scoped>
.tv-toolbar {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 8px;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 4px;
}

.tv-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.tv-input {
  flex: 1;
  min-width: 180px;
  padding: 5px 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11.5px;

  &:focus {
    outline: none;
    border-color: $state-working;
  }
}

.tv-btn {
  padding: 5px 9px;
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

.tv-status-row {
  font-size: 11px;
}

.tv-ok {
  color: $term-green;
}

.tv-err {
  color: $term-danger;
}

.mono {
  font-family: $font-mono;
}
</style>
