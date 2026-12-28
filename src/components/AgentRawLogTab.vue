<template>
  <div
    ref="rawScrollRef"
    class="terminal-scroll raw-console"
    :style="{ fontSize: `${Math.max(11, logData.fontSize - 1)}px` }"
    @scroll="onScrollContainer"
    @wheel.passive="onUserWheel"
    @touchmove.passive="onUserTouchMove"
  >
    <div class="log-section-head">도구 호출 이력 ({{ logData.totalToolCallCount }})</div>
    <div v-if="logData.toolHistoryEntries.length === 0" class="c-muted">
      기록된 도구 호출 이력이 없습니다.
    </div>
    <div v-else class="tool-history-list">
      <div v-for="entry in logData.toolHistoryEntries" :key="entry.id" class="tool-history-step">
        <div v-for="(tc, idx) in entry.toolCalls" :key="`${entry.id}-${idx}`" class="tool-detail-row">
          <span v-if="entry.timestamp" class="c-muted">[{{ formatClock(entry.timestamp) }}]</span>
          <span class="tool-name">{{ tc.name }}</span>
          <span v-if="tc.target" class="tool-target">{{ tc.target }}</span>
        </div>
      </div>
    </div>

    <div class="log-section-head summary-head">실시간 stream-json / stderr 출력 ({{ logData.rawStreamLogs.length }})</div>
    <div v-if="logData.rawStreamLogs.length === 0" class="c-muted">
      실시간 CLI 실행 시 수신되는 NDJSON 및 stderr 원문이 여기에 표시됩니다.
    </div>
    <div v-for="(entry, idx) in logData.rawStreamLogs" :key="`raw-${idx}`" class="raw-line">
      <span class="c-muted">[{{ entry.time }}]</span> {{ entry.line }}
    </div>

    <div class="log-section-head summary-head">요약 상태 로그 ({{ logData.agentLogs.length }})</div>
    <div v-if="logData.agentLogs.length === 0" class="c-muted">요약 로그 없음</div>
    <div
      v-for="(log, idx) in logData.agentLogs"
      :key="`sum-${idx}`"
      :class="['raw-line', log.level === 'warn' ? 'c-yellow' : (log.level === 'done' ? 'c-green' : 'c-text')]"
    >
      <span class="c-muted">[{{ log.time }}]</span> {{ log.message }}
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { toLocalDateKey } from '@/utils/formatters';

defineProps({
  logData: {
    type: Object,
    required: true
  }
});

const rawScrollRef = ref(null);
const isPinnedToBottom = ref(true);

function formatClock(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const time = d.toTimeString().slice(0, 8);
    const todayKey = toLocalDateKey(Date.now());
    const dateKey = toLocalDateKey(d.getTime());
    if (dateKey && dateKey !== todayKey) {
      return `${dateKey.slice(5).replace('-', '/')} ${time}`;
    }
    return time;
  } catch (_) {
    return '';
  }
}

function onUserWheel(ev) {
  if (ev && ev.deltaY < 0) {
    isPinnedToBottom.value = false;
  }
}

function onUserTouchMove() {
  const el = rawScrollRef.value;
  if (!el) return;
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  if (distanceFromBottom > 8) {
    isPinnedToBottom.value = false;
  }
}

function onScrollContainer() {
  const el = rawScrollRef.value;
  if (!el) return;
  if (el.scrollHeight <= el.clientHeight + 4) return;
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  isPinnedToBottom.value = distanceFromBottom <= 8;
}

function scrollToBottom(force = false) {
  if (force) {
    isPinnedToBottom.value = true;
  }
  const el = rawScrollRef.value;
  if (el && (force || isPinnedToBottom.value)) {
    el.scrollTop = el.scrollHeight;
  }
}

defineExpose({ scrollToBottom });
</script>

<style lang="scss" scoped>
.terminal-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 16px;
  font-family: $font-mono;
  line-height: 1.55;
}

.raw-console {
  line-height: 1.55;
}

.log-section-head {
  font-size: 11px;
  font-weight: 700;
  color: $term-blue;
  margin-bottom: 6px;

  &.summary-head {
    margin-top: 14px;
    padding-top: 10px;
    border-top: 1px solid $border-subtle;
  }
}

.tool-history-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 6px;
}

.tool-history-step {
  display: flex;
  flex-direction: column;
}

.tool-detail-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 11px;
  padding: 2px 0;
}

.tool-name {
  color: $term-blue;
  font-weight: 600;
  flex-shrink: 0;
}

.tool-target {
  color: $text-secondary;
  word-break: break-all;
}

.raw-line {
  margin-bottom: 3px;
  word-break: break-all;
  color: $text-secondary;
}

.c-muted { color: $text-muted; }
.c-text { color: $text-secondary; }
.c-green { color: $term-green; }
.c-yellow { color: $term-yellow; }
.c-blue { color: $term-blue; }
</style>
