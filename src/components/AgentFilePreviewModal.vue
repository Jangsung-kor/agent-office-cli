<template>
  <BaseModal
    :visible="filePreview.open"
    max-width="860px"
    max-height="86vh"
    body-gap="0px"
    @close="closeFilePreview"
  >
    <template #header>
      <div class="file-preview-meta">
        <span class="file-preview-name">{{ filePreview.name || '문서 미리보기' }}</span>
        <span v-if="filePreview.path" class="file-preview-path mono" :title="filePreview.path">{{ filePreview.path }}</span>
      </div>
    </template>
    <template #header-actions>
      <button v-if="filePreview.path" type="button" class="tool-btn" @click="copyPreviewPath">
        {{ previewCopied ? '복사됨' : '경로 복사' }}
      </button>
    </template>
    <div v-if="filePreview.loading" class="c-muted">문서를 불러오는 중입니다...</div>
    <div v-else-if="filePreview.error" class="friendly-err">{{ filePreview.error }}</div>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div
      v-else-if="filePreview.isMarkdown"
      class="markdown-body"
      v-html="renderMarkdown(filePreview.content)"
    ></div>
    <pre v-else class="file-preview-pre">{{ filePreview.content }}</pre>
  </BaseModal>
</template>

<script setup>
import { ref } from 'vue';
import BaseModal from '@/components/BaseModal.vue';
import { renderMarkdown } from '@/utils/markdown';

const props = defineProps({
  filePreview: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);
const previewCopied = ref(false);

function closeFilePreview() {
  previewCopied.value = false;
  emit('action', { type: 'CLOSE_FILE_PREVIEW' });
}

async function copyPreviewPath() {
  if (!props.filePreview.path) return;
  try {
    await navigator.clipboard.writeText(props.filePreview.path);
    previewCopied.value = true;
    setTimeout(() => {
      previewCopied.value = false;
    }, 1200);
  } catch (_) {}
}
</script>

<style lang="scss" scoped>
.file-preview-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.file-preview-name {
  font-size: 13px;
  font-weight: 700;
  color: $text-primary;
}

.file-preview-path {
  font-size: 11px;
  color: $text-muted;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-preview-pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: $font-mono;
  font-size: 12px;
  color: $text-secondary;
}

.tool-btn {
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

.c-muted { color: $text-muted; }
.friendly-err { color: $term-danger; font-size: 12px; }
</style>
