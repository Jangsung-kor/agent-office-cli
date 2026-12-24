<template>
  <BaseModal
    :visible="Boolean(modalData.visible)"
    :title="modalTitle"
    max-width="820px"
    max-height="88vh"
    body-gap="12px"
    @close="closeModal"
  >
    <div class="cleanup-choices">
      <button
        type="button"
        class="choice-card"
        :disabled="!hasConvId || modalData.loading"
        @click="generateHandover"
      >
        <span class="choice-title">{{ modalData.loading ? '인수인계서 생성 중...' : '인수인계서 생성' }}</span>
        <span class="choice-desc">
          {{ shelfReturnHint }}
        </span>
      </button>

      <button
        type="button"
        class="choice-card is-archive"
        :disabled="modalData.loading"
        @click="archiveAndClearDesk"
      >
        <span class="choice-title">세션 보관</span>
        <span class="choice-desc">현재 세션을 보관하고 탭을 정리</span>
      </button>
    </div>

    <div v-if="modalData.handover" class="handover-result">
      <div class="path-box">{{ modalData.handover.filePath }}</div>
      <div class="section-label">문서 내용</div>
      <pre class="doc-pre">{{ modalData.handover.content }}</pre>
    </div>

    <div v-if="copyFeedback" class="copy-feedback">{{ copyFeedback }}</div>

    <template #footer>
      <template v-if="modalData.handover">
        <button type="button" class="btn btn-warn" @click="copyText(modalData.handover.agentRefinePrompt, '보완 지시문')">
          보완 지시문 복사
        </button>
        <button type="button" class="btn btn-primary" @click="copyText(modalData.handover.bootstrapPrompt, '새 세션 프롬프트')">
          새 세션 프롬프트 복사
        </button>
      </template>
      <button type="button" class="btn" @click="closeModal">닫기</button>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, computed } from 'vue';
import BaseModal from '@/components/BaseModal.vue';

const props = defineProps({
  modalData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);
const copyFeedback = ref('');

const agent = computed(() => (props.modalData && props.modalData.agent) || {});
const isTaskDesk = computed(() => Boolean(agent.value && agent.value.isTaskDesk));
const hasConvId = computed(() => Boolean(agent.value && agent.value.convId));
const shelfReturnHint = computed(() => {
  const shelfName = agent.value && (agent.value.shelfName || agent.value.shelfId);
  const rawHp = (agent.value && agent.value.handoverPath) || '';
  const targetFile = rawHp ? String(rawHp).replace(/\\/g, '/').split('/').pop() : 'HANDOVER.md';
  if (shelfName) {
    return `서재 '${shelfName}' 영역의 ${targetFile}로 반납`;
  }
  return `현재 대화를 ${targetFile}로 요약 저장`;
});

const modalTitle = computed(() => {
  const name = agent.value.name || agent.value.id || '책상';
  const h = props.modalData && props.modalData.handover;
  if (h) {
    return `세션 정리 — ${name} (${h.healthLabel}, ${h.fileSizeMB}MB)`;
  }
  return `세션 정리 — ${name}`;
});

function closeModal() {
  copyFeedback.value = '';
  emit('action', { type: 'CLOSE_MODAL' });
}

function generateHandover() {
  if (!hasConvId.value || props.modalData.loading) return;
  copyFeedback.value = '';
  emit('action', {
    type: 'GENERATE_HANDOVER',
    payload: {
      agentId: agent.value.id,
      convId: agent.value.convId
    }
  });
}

function archiveAndClearDesk() {
  if (props.modalData.loading) return;
  const name = agent.value.name || agent.value.id || '책상';
  if (props.modalData.isWorking && !window.confirm(`'${name}' 작업이 실행 중입니다. 중단하고 정리할까요?`)) {
    return;
  }

  if (isTaskDesk.value) {
    emit('action', {
      type: 'CLEAR_TASK_DESK',
      payload: { deskId: agent.value.id, archiveSession: true }
    });
    emit('action', { type: 'CLOSE_MODAL' });
    return;
  }

  const targetConvId = (props.modalData.handover && props.modalData.handover.convId) || agent.value.convId;
  if (targetConvId) {
    emit('action', {
      type: 'UPDATE_SESSION_META',
      payload: { convId: targetConvId, archived: true }
    });
  }
  emit('action', {
    type: 'START_NEW_SESSION_ON_DESK',
    payload: { agentId: agent.value.id }
  });
  emit('action', { type: 'CLOSE_MODAL' });
}

async function copyText(text, label) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copyFeedback.value = `${label}이(가) 클립보드에 복사되었습니다.`;
  } catch (_) {
    copyFeedback.value = '클립보드 복사 권한을 확인해 주세요.';
  }
}
</script>

<style lang="scss" scoped>
.cleanup-choices {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.choice-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px 14px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 6px;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
    border-color: $state-working;
  }

  &.is-archive:hover:not(:disabled) {
    border-color: $navy-border;
    background-color: $navy-accent;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.choice-title {
  font-size: 13px;
  font-weight: 700;
  color: $text-primary;
}

.choice-desc {
  font-size: 11.5px;
  color: $text-secondary;
}

.handover-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.path-box {
  padding: 8px 11px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-left: 3px solid $state-done;
  border-radius: 4px;
  font-family: $font-mono;
  font-size: 11.5px;
  color: $term-green;
  word-break: break-all;
}

.section-label {
  font-size: 11px;
  font-weight: 600;
  color: $text-secondary;
}

.doc-pre {
  background-color: $term-bg;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  padding: 10px 12px;
  font-family: $font-mono;
  font-size: 11.5px;
  line-height: 1.55;
  color: $text-primary;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 320px;
  overflow-y: auto;
}

.copy-feedback {
  font-size: 12px;
  color: $term-green;
}

.btn {
  padding: 6px 13px;
  border-radius: 4px;
  border: 1px solid $border-strong;
  background-color: $bg-elevated;
  color: $text-primary;
  font-size: 12px;
  cursor: pointer;
}

.btn-primary {
  background-color: $navy-accent;
  border-color: $navy-border;
}

.btn-warn {
  background-color: rgba(180, 83, 9, 0.22);
  border-color: $term-warn;
  color: $term-yellow;
}
</style>
