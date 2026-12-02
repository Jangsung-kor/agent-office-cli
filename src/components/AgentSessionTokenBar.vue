<template>
  <div v-if="barData.convId && sessionTokenStats" class="session-token-bar">
    <div class="token-stats-group mono">
      <span class="token-badge is-total">누적 {{ formatTokens(sessionTokenStats.totalTokens) }}</span>
      <span class="token-item">입력 {{ formatTokens(sessionTokenStats.inputTokens) }}</span>
      <span class="token-item c-green">
        캐시 {{ formatTokens(sessionTokenStats.cacheReadTokens) }} ({{ sessionCacheHitPct }}%)
      </span>
      <span class="token-item c-blue">출력 {{ formatTokens(sessionTokenStats.outputTokens) }}</span>
      <span v-if="sessionTokenStats.lastContextTokens > 0" class="token-item">
        컨텍스트 {{ formatTokens(sessionTokenStats.lastContextTokens) }}<template v-if="sessionTokenStats.contextWindow"> / {{ formatTokens(sessionTokenStats.contextWindow) }}</template>
      </span>
      <span v-if="sessionPeriodLabel" class="token-item">기간 {{ sessionPeriodLabel }}</span>
    </div>
    <button type="button" class="token-detail-btn" @click="emit('action', { type: 'OPEN_TOKEN_MODAL' })">
      전체 토큰 보기
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { formatTokens, formatPeriodRange } from '@/utils/formatters';

const props = defineProps({
  barData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);

const sessionTokenStats = computed(() => {
  const u = props.barData.sessionUsage || props.barData.agentTokenUsage || null;
  if (!u || !u.totalTokens) return null;
  return u;
});

const sessionCacheHitPct = computed(() => {
  const u = sessionTokenStats.value;
  if (!u) return 0;
  const denom = (Number(u.inputTokens) || 0) + (Number(u.cacheReadTokens) || 0);
  if (denom <= 0) return 0;
  return Math.round(((Number(u.cacheReadTokens) || 0) / denom) * 100);
});

const sessionPeriodLabel = computed(() => {
  const u = sessionTokenStats.value;
  const startIso = (u && u.startedAtIso) || props.barData.startedAtIso || '';
  const endIso = (u && u.lastActiveIso) || props.barData.lastActiveIso || '';
  const durationMs = (u && u.durationMs) || props.barData.durationMs || 0;
  if (!startIso && !endIso) return '';
  return formatPeriodRange(startIso, endIso, durationMs);
});
</script>

<style lang="scss" scoped>
.session-token-bar {
  padding: 5px 12px;
  background-color: $bg-surface;
  border-bottom: 1px solid $border-subtle;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.token-stats-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 11px;
  color: $text-secondary;
}

.token-badge {
  padding: 1px 6px;
  border-radius: 3px;
  background-color: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.35);
  color: $term-blue;
  font-weight: 700;
}

.token-detail-btn {
  padding: 2px 7px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 10.5px;
  cursor: pointer;

  &:hover {
    color: $text-primary;
    background-color: $bg-hover;
  }
}

.c-green { color: $term-green; }
.c-blue { color: $term-blue; }
</style>
