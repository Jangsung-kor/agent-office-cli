<template>
  <BaseModal
    :visible="Boolean(qrData.open)"
    title="폰에서 사진 올리기 (QR)"
    max-width="460px"
    max-height="86vh"
    body-gap="12px"
    @close="closeModal"
  >
    <div v-if="qrData.loading" class="qr-status-box">
      임시 업로드 서버를 준비하는 중입니다...
    </div>

    <div v-else-if="qrData.error" class="qr-error-box">
      {{ qrData.error }}
    </div>

    <div v-else class="qr-content">
      <div class="qr-img-wrap">
        <img
          v-if="qrData.qrDataUrl"
          :src="qrData.qrDataUrl"
          alt="모바일 사진 업로드 QR 코드"
          class="qr-img"
        />
      </div>

      <div class="qr-stats-row">
        <span class="stat-pill is-received">수신된 사진: {{ qrData.receivedCount || 0 }}장</span>
        <span class="stat-pill">{{ remainLabel }}</span>
      </div>

      <div v-if="ipCandidates.length > 1" class="ip-select-row">
        <label class="ip-label" for="mobileLanIpSelect">Wi-Fi IP</label>
        <select
          id="mobileLanIpSelect"
          class="ip-select mono"
          :value="qrData.lanIp"
          @change="onSwitchIp($event.target.value)"
        >
          <option v-for="cand in ipCandidates" :key="cand.ip" :value="cand.ip">
            {{ cand.ip }} ({{ cand.iface }})
          </option>
        </select>
      </div>

      <div v-if="qrData.url" class="url-box mono" :title="qrData.url">
        {{ qrData.url }}
      </div>

      <p class="qr-guide">
        아이폰 카메라로 QR 코드를 스캔하면 같은 Wi-Fi로 사진이 작업 폼에 바로 추가됩니다. 창을 닫으면 임시 서버가 즉시 종료됩니다.
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn btn-sm" @click="closeModal">닫기</button>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, computed, watch, onUnmounted } from 'vue';
import BaseModal from '@/components/BaseModal.vue';

const props = defineProps({
  qrData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);
const nowTick = ref(Date.now());
let timerId = null;

function startTicker() {
  stopTicker();
  nowTick.value = Date.now();
  timerId = setInterval(() => {
    nowTick.value = Date.now();
  }, 1000);
}

function stopTicker() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
}

watch(
  () => props.qrData && props.qrData.open,
  isOpen => {
    if (isOpen) startTicker();
    else stopTicker();
  },
  { immediate: true }
);

onUnmounted(() => stopTicker());

const ipCandidates = computed(() =>
  Array.isArray(props.qrData && props.qrData.candidates) ? props.qrData.candidates : []
);

const remainLabel = computed(() => {
  const iso = props.qrData && props.qrData.expiresAtIso;
  if (!iso) return '15분 유효';
  const remSec = Math.max(0, Math.floor((new Date(iso).getTime() - nowTick.value) / 1000));
  const m = Math.floor(remSec / 60);
  const s = String(remSec % 60).padStart(2, '0');
  return remSec > 0 ? `남은 시간 ${m}:${s}` : '만료됨';
});

function onSwitchIp(ip) {
  if (!ip) return;
  emit('action', {
    type: 'SWITCH_MOBILE_UPLOAD_IP',
    payload: { preferredIp: ip }
  });
}

function closeModal() {
  emit('action', { type: 'CLOSE_MOBILE_UPLOAD_QR' });
}
</script>

<style lang="scss" scoped>
.qr-status-box {
  padding: 24px 12px;
  text-align: center;
  font-size: 12px;
  color: $text-secondary;
}

.qr-error-box {
  padding: 12px;
  background-color: $bg-error-box;
  border: 1px solid $border-error-box;
  border-radius: 5px;
  font-size: 12px;
  color: $term-danger;
}

.qr-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.qr-img-wrap {
  padding: 10px;
  background-color: $text-primary;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.qr-img {
  width: 216px;
  height: 216px;
  display: block;
}

.qr-stats-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.stat-pill {
  padding: 3px 9px;
  border-radius: 4px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  font-size: 11.5px;
  color: $text-secondary;

  &.is-received {
    color: $term-green;
    border-color: $border-strong;
    font-weight: 700;
  }
}

.ip-select-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}

.ip-label {
  font-size: 11px;
  font-weight: 700;
  color: $text-secondary;
  flex-shrink: 0;
}

.ip-select {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  color: $text-primary;
  font-size: 11.5px;
}

.url-box {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 9px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  font-size: 11px;
  color: $text-muted;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qr-guide {
  margin: 0;
  font-size: 11.5px;
  color: $text-muted;
  line-height: 1.5;
  text-align: center;
}

.btn {
  padding: 5px 12px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 4px;
  color: $text-secondary;
  font-size: 11.5px;
  cursor: pointer;

  &:hover {
    background-color: $bg-hover;
    color: $text-primary;
  }
}

.mono {
  font-family: $font-mono;
}
</style>
