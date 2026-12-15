<template>
  <div :class="['chat-panel', { 'is-expanded': isExpanded }]">
    <!-- 상단 탭 & 상태 컨트롤 바 -->
    <div class="panel-toolbar">
      <div class="tab-group">
        <button
          type="button"
          :class="['tab-btn', { 'is-active': activeTab === 'chat' }]"
          @click="activeTab = 'chat'"
        >
          대화
        </button>
        <button
          type="button"
          :class="['tab-btn', { 'is-active': activeTab === 'raw' }]"
          @click="activeTab = 'raw'"
        >
          실행 로그
        </button>
        <button
          type="button"
          :class="['tab-btn', { 'is-active': activeTab === 'workflow' }]"
          @click="activeTab = 'workflow'"
        >
          작업 폼
        </button>
      </div>

      <div class="toolbar-actions">
        <div class="font-stepper" title="대화 및 로그 글자 크기 조절">
          <span class="font-size-val">{{ chatFontSize }}px</span>
          <div class="font-arrows">
            <button
              type="button"
              class="font-arrow-btn"
              :disabled="chatFontSize >= MAX_FONT_SIZE"
              aria-label="글자 크게"
              @click="adjustFontSize(1)"
            >
              ▲
            </button>
            <button
              type="button"
              class="font-arrow-btn"
              :disabled="chatFontSize <= MIN_FONT_SIZE"
              aria-label="글자 작게"
              @click="adjustFontSize(-1)"
            >
              ▼
            </button>
          </div>
        </div>

        <span class="meta-count">
          {{ panelData.agent.convId ? `세션 ${panelData.agent.convId.slice(0, 8)}` : '세션 미연결' }}
          · 대화 {{ chatMessages.length }} · 도구 {{ totalToolCallCount }}
        </span>
        <button
          type="button"
          class="tool-btn"
          :disabled="panelData.messagesLoading || !panelData.agent.convId"
          @click="emitAction('REFRESH_MESSAGES', { convId: panelData.agent.convId })"
        >
          {{ panelData.messagesLoading ? '로딩...' : '새로고침' }}
        </button>
        <button type="button" class="tool-btn" @click="scrollToBottom(true)">맨 아래</button>
        <button
          type="button"
          :class="['tool-btn', { 'is-expanded-btn': isExpanded }]"
          title="대화·실행 로그·작업 폼을 전체 화면으로 확대/축소 (Esc로 닫기)"
          @click="isExpanded = !isExpanded"
        >
          {{ isExpanded ? '축소' : '전체보기' }}
        </button>
      </div>
    </div>

    <!-- 현재 세션 토큰 사용량 요약 바 -->
    <AgentSessionTokenBar :bar-data="sessionTokenBarData" @action="onChildAction" />

    <!-- [탭 1] 대화 및 실시간 답변 스레드 (터미널 + 구조화 박스) -->
    <div
      v-show="activeTab === 'chat'"
      ref="chatScrollRef"
      class="terminal-scroll"
      :style="{ fontSize: `${chatFontSize}px` }"
      @scroll="onScrollContainer"
      @click="onMarkdownClick"
    >
      <div v-if="!panelData.agent.convId && !panelData.activeStream" class="empty-guide">
        <div class="c-muted">연결된 세션 없음</div>
      </div>

      <div v-else-if="panelData.messagesLoading && panelData.messages.length === 0" class="empty-guide">
        불러오는 중...
      </div>

      <!-- 과거 대화 스레드 (순수 USER / RESPONSE / ERROR 중심 표시) -->
      <div v-for="msg in chatMessages" :key="msg.id" class="thread-item">
        <!-- 사용자 요청 -->
        <div v-if="msg.role === 'user'" class="user-turn">
          <div class="turn-head">
            <span class="prompt-prefix">❯</span>
            <span class="turn-role c-blue">USER</span>
            <span v-if="msg.timestamp" class="turn-time">{{ formatClock(msg.timestamp) }}</span>
            <button
              v-if="isLongUserText(msg.content)"
              type="button"
              class="inline-toggle-btn"
              @click="toggleUserExpand(msg.id)"
            >
              {{ expandedUserIds.has(msg.id) ? '요약 보기' : '원문 펼치기' }}
            </button>
            <button
              type="button"
              class="inline-toggle-btn"
              title="프롬프트 원문 복사"
              @click="copyUserPrompt(msg)"
            >
              {{ copiedMsgId === msg.id ? '복사됨' : '복사' }}
            </button>
            <button
              type="button"
              class="inline-toggle-btn"
              title="하단 입력창으로 불러와 수정 후 재전송"
              @click="restorePromptToConsole(msg.content)"
            >
              수정
            </button>
          </div>
          <div class="user-prompt-box">
            {{ getUserDisplayText(msg) }}
          </div>
        </div>

        <!-- 에이전트 응답 -->
        <div v-else class="assistant-turn">
          <!-- 마크다운 본문 박스 -->
          <div v-if="msg.content" :class="['answer-box', { 'is-error': msg.isError }]">
            <div class="answer-meta">
              <span :class="msg.isError ? 'tag-error' : 'tag-done'">
                {{ msg.isError ? '[ERROR]' : '[RESPONSE]' }}
              </span>
              <span v-if="msg.timestamp" class="turn-time">{{ formatClock(msg.timestamp) }}</span>
              <button
                type="button"
                class="inline-toggle-btn"
                title="마크다운 원문과 서식 HTML을 함께 복사"
                @click="copyMessageResponse(msg)"
              >
                {{ copiedMsgId === msg.id ? '복사됨' : '복사' }}
              </button>
              <template v-if="msg.isError">
                <button
                  type="button"
                  class="inline-toggle-btn"
                  @click="toggleErrorFriendly(msg.content)"
                >
                  {{ isErrorFriendlyVisible(msg.content) ? '원문만 보기' : '쉬운 해석 보기' }}
                </button>
                <button
                  type="button"
                  class="inline-toggle-btn"
                  :disabled="isAiExplainLoading(msg.content)"
                  title="기존 대화 세션을 오염시키지 않는 단발 실행으로 AI 원인 해석 요청"
                  @click="requestAiExplain(msg.content, '')"
                >
                  {{ isAiExplainLoading(msg.content) ? 'AI 해석 중...' : 'AI 원인 해석' }}
                </button>
              </template>
              <span v-if="msg.usage" class="msg-token-chip mono">
                <template v-if="msg.usage.model">{{ msg.usage.model }} · </template>
                입력 {{ formatTokens(msg.usage.inputTokens) }} · 캐시 {{ formatTokens(msg.usage.cacheReadTokens) }} · 출력 {{ formatTokens(msg.usage.outputTokens) }} (합 {{ formatTokens(msg.usage.totalTokens) }})
              </span>
            </div>

            <!-- 쉬운 해석(사람의 언어) 영역 -->
            <div v-if="msg.isError && isErrorFriendlyVisible(msg.content)" class="error-friendly-box">
              <div class="friendly-head">
                <span class="friendly-title">{{ getErrorInfo(msg.content).ruleHint.title || '오류 안내' }}</span>
                <span v-if="getErrorInfo(msg.content).aiEntry && getErrorInfo(msg.content).aiEntry.modelUsed" class="friendly-meta mono">
                  {{ getErrorInfo(msg.content).aiEntry.modelUsed }} · {{ formatTokens(getErrorInfo(msg.content).aiEntry.tokensUsed) }} tok (세션 분리)
                </span>
              </div>
              <div v-if="getErrorInfo(msg.content).ruleHint.summary" class="friendly-summary">
                {{ getErrorInfo(msg.content).ruleHint.summary }}
              </div>
              <div v-if="getErrorInfo(msg.content).ruleHint.action" class="friendly-action">
                조치: {{ getErrorInfo(msg.content).ruleHint.action }}
              </div>

              <div v-if="getErrorInfo(msg.content).aiEntry && getErrorInfo(msg.content).aiEntry.loading" class="friendly-loading">
                경량 모델로 오류 로그를 해석 중입니다 (기존 대화 세션과 분리 실행)...
              </div>
              <div v-else-if="getErrorInfo(msg.content).aiEntry && getErrorInfo(msg.content).aiEntry.error" class="friendly-err">
                해석 실패: {{ getErrorInfo(msg.content).aiEntry.error }}
              </div>
              <div v-else-if="getErrorInfo(msg.content).aiEntry && getErrorInfo(msg.content).aiEntry.skippedReason" class="friendly-note">
                {{ getErrorInfo(msg.content).aiEntry.skippedReason }}
              </div>
              <!-- eslint-disable-next-line vue/no-v-html -->
              <div
                v-else-if="getErrorInfo(msg.content).aiEntry && getErrorInfo(msg.content).aiEntry.aiExplanation"
                class="friendly-ai markdown-body"
                v-html="renderMarkdownCached(`${msg.id}_ai`, getErrorInfo(msg.content).aiEntry.aiExplanation)"
              ></div>
            </div>

            <!-- eslint-disable-next-line vue/no-v-html -->
            <div
              v-if="!msg.isError || !isErrorFriendlyVisible(msg.content) || isRawInsideFriendlyVisible(msg.content)"
              class="markdown-body"
              v-html="renderMarkdownCached(msg.id, msg.content)"
            ></div>
            <button
              v-if="msg.isError && isErrorFriendlyVisible(msg.content)"
              type="button"
              class="inline-toggle-btn raw-toggle-btn"
              @click="toggleRawInsideFriendly(msg.content)"
            >
              {{ isRawInsideFriendlyVisible(msg.content) ? '원문 로그 숨기기' : '원문 로그 함께 보기' }}
            </button>

            <!-- Master 전략 응답 내 [위임: ID | 지시] 블록 원클릭 실행 카드 -->
            <div v-if="!msg.isError && getDelegationCards(msg).length > 0" class="delegation-cards">
              <div class="delegation-head">담당자 작업 위임 ({{ getDelegationCards(msg).length }}건)</div>
              <div v-for="card in getDelegationCards(msg)" :key="card.key" class="delegation-card">
                <div class="delegation-card-top">
                  <span class="delegation-target">{{ card.agentName }}</span>
                  <span class="delegation-id mono">({{ card.agentId }})</span>
                  <span v-if="card.agentRole" class="delegation-role">{{ card.agentRole }}</span>
                </div>
                <textarea
                  :value="getDelegationDraft(msg.id, card)"
                  class="delegation-input"
                  rows="2"
                  @input="setDelegationDraft(msg.id, card.key, $event.target.value)"
                ></textarea>
                <div class="delegation-actions">
                  <button
                    type="button"
                    class="inline-toggle-btn"
                    @click="stageDelegationTask(msg.id, card)"
                  >
                    입력창으로 보내기
                  </button>
                  <button
                    type="button"
                    class="inline-toggle-btn is-dispatch-primary"
                    @click="dispatchDelegationTask(msg.id, card)"
                  >
                    바로 실행
                  </button>
                </div>
              </div>
            </div>

            <!-- Master 신규 역할 증원 제안 카드 ([에이전트 추가: ID | 이름 | 역할 | 첫지시]) -->
            <div v-if="!msg.isError && getHireCards(msg).length > 0" class="delegation-cards">
              <div class="hire-head">신규 역할 추가 제안 ({{ getHireCards(msg).length }}건)</div>
              <div v-for="card in getHireCards(msg)" :key="card.key" class="delegation-card">
                <div class="hire-fields-grid">
                  <input
                    :value="getHireDraft(msg.id, card, 'id')"
                    type="text"
                    class="hire-input mono"
                    placeholder="영문 ID"
                    :disabled="card.alreadyExists"
                    @input="setHireDraft(msg.id, card.key, 'id', $event.target.value)"
                  />
                  <input
                    :value="getHireDraft(msg.id, card, 'name')"
                    type="text"
                    class="hire-input"
                    placeholder="표시 이름"
                    :disabled="card.alreadyExists"
                    @input="setHireDraft(msg.id, card.key, 'name', $event.target.value)"
                  />
                  <input
                    :value="getHireDraft(msg.id, card, 'role')"
                    type="text"
                    class="hire-input"
                    placeholder="역할 요약"
                    :disabled="card.alreadyExists"
                    @input="setHireDraft(msg.id, card.key, 'role', $event.target.value)"
                  />
                </div>
                <textarea
                  :value="getHireDraft(msg.id, card, 'prompt')"
                  class="delegation-input"
                  rows="2"
                  placeholder="추가 후 바로 실행할 첫 작업 지시문 (비워 두면 추가만 진행)"
                  @input="setHireDraft(msg.id, card.key, 'prompt', $event.target.value)"
                ></textarea>
                <div class="delegation-actions">
                  <span v-if="card.alreadyExists" class="hire-exists-badge">이미 등록된 팀원</span>
                  <template v-else>
                    <button
                      type="button"
                      class="inline-toggle-btn"
                      @click="hireSuggestedAgent(msg.id, card, false)"
                    >
                      팀에 추가
                    </button>
                    <button
                      v-if="getHireDraft(msg.id, card, 'prompt').trim()"
                      type="button"
                      class="inline-toggle-btn is-dispatch-primary"
                      @click="hireSuggestedAgent(msg.id, card, true)"
                    >
                      추가 후 바로 실행
                    </button>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 실시간 stream-json 스트리밍 응답 블록 -->
      <div v-if="panelData.activeStream" class="stream-turn">
        <div class="user-turn">
          <div class="turn-head">
            <span class="prompt-prefix">❯</span>
            <span class="cmd-echo">{{ panelData.activeStream.commandLine || `${panelData.cliCommand || 'agy'} stream` }}</span>
          </div>
          <div v-if="panelData.activeStream.prompt" class="user-prompt-box">
            {{ panelData.activeStream.prompt }}
          </div>
        </div>

        <div class="answer-box is-streaming">
          <div class="answer-meta">
            <span class="tag-stream">[STREAM]</span>
            <span class="c-muted">
              {{ panelData.activeStream.stepType || 'running' }}
              <template v-if="panelData.activeStream.usage && panelData.activeStream.usage.total_tokens">
                · tokens={{ panelData.activeStream.usage.total_tokens.toLocaleString() }}
              </template>
            </span>
          </div>

          <div v-if="panelData.activeStream.error" class="stream-error-wrap">
            <div class="stream-error-head">
              <span class="tag-error">[ERROR]</span>
              <button
                type="button"
                class="inline-toggle-btn"
                @click="toggleErrorFriendly(panelData.activeStream.error)"
              >
                {{ isErrorFriendlyVisible(panelData.activeStream.error) ? '원문만 보기' : '쉬운 해석 보기' }}
              </button>
              <button
                type="button"
                class="inline-toggle-btn"
                :disabled="isAiExplainLoading(panelData.activeStream.error)"
                @click="requestAiExplain(panelData.activeStream.error, panelData.activeStream.commandLine)"
              >
                {{ isAiExplainLoading(panelData.activeStream.error) ? 'AI 해석 중...' : 'AI 원인 해석' }}
              </button>
            </div>
            <div v-if="isErrorFriendlyVisible(panelData.activeStream.error)" class="error-friendly-box">
              <div class="friendly-head">
                <span class="friendly-title">{{ getErrorInfo(panelData.activeStream.error).ruleHint.title || '오류 안내' }}</span>
              </div>
              <div v-if="getErrorInfo(panelData.activeStream.error).ruleHint.summary" class="friendly-summary">
                {{ getErrorInfo(panelData.activeStream.error).ruleHint.summary }}
              </div>
              <div v-if="getErrorInfo(panelData.activeStream.error).ruleHint.action" class="friendly-action">
                조치: {{ getErrorInfo(panelData.activeStream.error).ruleHint.action }}
              </div>
              <div v-if="getErrorInfo(panelData.activeStream.error).aiEntry && getErrorInfo(panelData.activeStream.error).aiEntry.loading" class="friendly-loading">
                경량 모델로 오류 로그를 해석 중입니다...
              </div>
              <!-- eslint-disable-next-line vue/no-v-html -->
              <div
                v-else-if="getErrorInfo(panelData.activeStream.error).aiEntry && getErrorInfo(panelData.activeStream.error).aiEntry.aiExplanation"
                class="friendly-ai markdown-body"
                v-html="renderStreamMarkdown(getErrorInfo(panelData.activeStream.error).aiEntry.aiExplanation)"
              ></div>
            </div>
            <div class="stream-error">
              {{ panelData.activeStream.error }}
            </div>
          </div>

          <!-- eslint-disable-next-line vue/no-v-html -->
          <div
            v-if="panelData.activeStream.text"
            class="markdown-body"
            v-html="renderStreamMarkdown(panelData.activeStream.text)"
          ></div>
          <span v-else class="c-muted">CLI 응답 스트림 수신 대기 중...</span>
          <span class="cursor"></span>
        </div>
      </div>

      <!-- CLI 초기화 전 실행 중단 시 프롬프트·부분 응답 보존 블록 -->
      <div v-else-if="visibleAbortedTurn" class="stream-turn">
        <div class="user-turn">
          <div class="turn-head">
            <span class="prompt-prefix">❯</span>
            <span class="turn-role c-blue">USER</span>
            <span class="aborted-tag">[중단됨]</span>
            <span v-if="visibleAbortedTurn.timestamp" class="turn-time">{{ formatClock(visibleAbortedTurn.timestamp) }}</span>
            <button
              type="button"
              class="inline-toggle-btn"
              @click="copyUserPrompt({ id: 'aborted-user', content: visibleAbortedTurn.prompt })"
            >
              {{ copiedMsgId === 'aborted-user' ? '복사됨' : '복사' }}
            </button>
            <button
              type="button"
              class="inline-toggle-btn"
              @click="restorePromptToConsole(visibleAbortedTurn.prompt)"
            >
              수정
            </button>
          </div>
          <div class="user-prompt-box">
            {{ cleanUserDisplayContent(visibleAbortedTurn.prompt) }}
          </div>
        </div>
        <div v-if="visibleAbortedTurn.partialText" class="answer-box">
          <div class="answer-meta">
            <span class="aborted-tag">[ABORTED]</span>
          </div>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div class="markdown-body" v-html="renderStreamMarkdown(visibleAbortedTurn.partialText)"></div>
        </div>
      </div>
    </div>

    <!-- [탭 2] 도구 호출 이력 · Raw 스트림 · 요약 실행 로그 -->
    <AgentRawLogTab
      v-show="activeTab === 'raw'"
      ref="rawTabRef"
      :log-data="rawLogTabData"
    />

    <!-- [탭 3] 비개발자·반복 업무용 작업 폼 -->
    <AgentWorkflowFormTab
      v-show="activeTab === 'workflow'"
      :form-data="workflowFormData"
      @action="onWorkflowAction"
    />

    <!-- 문서·아티팩트(.md 등) 미리보기 모달 -->
    <AgentFilePreviewModal
      :file-preview="filePreview"
      @action="onChildAction"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import AgentSessionTokenBar from '@/components/AgentSessionTokenBar.vue';
import AgentRawLogTab from '@/components/AgentRawLogTab.vue';
import AgentFilePreviewModal from '@/components/AgentFilePreviewModal.vue';
import AgentWorkflowFormTab from '@/components/AgentWorkflowFormTab.vue';
import { renderMarkdown } from '@/utils/markdown';
import { formatTokens, toLocalDateKey } from '@/utils/formatters';
import { makeErrorKey, translateErrorByRules } from '@/utils/errorHints';
import { readNumberStorage, writeStorage } from '@/utils/storage';
import { parseBlogDraft } from '@/utils/blogDraftParser';
import { parseInstagramDraft } from '@/utils/instagramDraftParser';
import { getEnabledClientModules } from '@/modules/registry';
import { parseDelegationBlocks, parseAgentAdditionBlocks, buildDetailsFromRole } from '../../shared/teamBuilder.mjs';

const props = defineProps({
  panelData: {
    type: Object,
    required: true
  }
});

const emit = defineEmits(['action']);

const STORAGE_FONT_SIZE_KEY = 'agent_office_cli_chat_font_size';
const MIN_FONT_SIZE = 11;
const MAX_FONT_SIZE = 20;

const activeTab = computed({
  get: () => (props.panelData && props.panelData.activeTab)
    || (props.panelData && props.panelData.agent && props.panelData.agent.defaultTab)
    || 'chat',
  set: tab => emitAction('SET_AGENT_TAB', {
    agentId: props.panelData && props.panelData.agent && props.panelData.agent.id,
    tab
  })
});
const chatFontSize = ref(readNumberStorage(STORAGE_FONT_SIZE_KEY, 13, MIN_FONT_SIZE, MAX_FONT_SIZE));
const isExpanded = ref(false);
const chatScrollRef = ref(null);
const rawTabRef = ref(null);
const isPinnedToBottom = ref(true);

function adjustFontSize(delta) {
  const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, chatFontSize.value + delta));
  chatFontSize.value = next;
  writeStorage(STORAGE_FONT_SIZE_KEY, next);
}

const expandedUserIds = reactive(new Set());
const friendlyToggledErrorKeys = reactive(new Set());
const delegationDrafts = reactive({});
const hireDrafts = reactive({});
const copiedMsgId = ref('');

async function copyMessageResponse(msg) {
  if (!msg || !msg.content) return;
  const rawMarkdown = String(msg.content);
  let copied = false;
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
      const html = renderMarkdownCached(msg.id, rawMarkdown);
      const item = new ClipboardItem({
        'text/plain': new Blob([rawMarkdown], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' })
      });
      await navigator.clipboard.write([item]);
      copied = true;
    }
  } catch (_) {}
  if (!copied && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(rawMarkdown);
      copied = true;
    } catch (_) {}
  }
  if (copied) {
    copiedMsgId.value = msg.id;
    setTimeout(() => {
      if (copiedMsgId.value === msg.id) copiedMsgId.value = '';
    }, 1400);
  }
}

async function copyUserPrompt(msg) {
  if (!msg || !msg.content) return;
  const text = cleanUserDisplayContent(msg.content);
  if (!text || !navigator.clipboard || !navigator.clipboard.writeText) return;
  try {
    await navigator.clipboard.writeText(text);
    copiedMsgId.value = msg.id;
    setTimeout(() => {
      if (copiedMsgId.value === msg.id) copiedMsgId.value = '';
    }, 1400);
  } catch (_) {}
}

function restorePromptToConsole(rawText) {
  const text = cleanUserDisplayContent(rawText);
  const agentId = (props.panelData && props.panelData.agent && props.panelData.agent.id) || '';
  if (!text || !agentId) return;
  emitAction('STAGE_AGENT_PROMPT', {
    agentId,
    prompt: text,
    onlyIfEmpty: false
  });
}

function getDelegationCards(msg) {
  if (!msg || msg.isError || !msg.content) return [];
  if (props.panelData && props.panelData.agent && props.panelData.agent.isTaskDesk) return [];
  const agents = (props.panelData && props.panelData.agents) || [];
  return parseDelegationBlocks(msg.content, agents);
}

function getDelegationDraft(msgId, card) {
  const key = `${msgId}:${card.key}`;
  return delegationDrafts[key] !== undefined ? delegationDrafts[key] : card.prompt;
}

function setDelegationDraft(msgId, cardKey, value) {
  delegationDrafts[`${msgId}:${cardKey}`] = value;
}

function stageDelegationTask(msgId, card) {
  const prompt = (getDelegationDraft(msgId, card) || '').trim();
  if (!prompt) return;
  emitAction('STAGE_AGENT_PROMPT', { agentId: card.agentId, prompt });
}

function dispatchDelegationTask(msgId, card) {
  const prompt = (getDelegationDraft(msgId, card) || '').trim();
  if (!prompt) return;
  emitAction('DISPATCH_AGENT_TASK', {
    agentId: card.agentId,
    prompt,
    fromAgentId: (props.panelData && props.panelData.agent && props.panelData.agent.id) || 'Master'
  });
}

function getHireCards(msg) {
  if (!msg || msg.isError || !msg.content) return [];
  if (props.panelData && props.panelData.agent && props.panelData.agent.isTaskDesk) return [];
  const agents = (props.panelData && props.panelData.agents) || [];
  return parseAgentAdditionBlocks(msg.content, agents);
}

function getHireDraft(msgId, card, field) {
  const key = `${msgId}:${card.key}:${field}`;
  return hireDrafts[key] !== undefined ? hireDrafts[key] : (card[field] || '');
}

function setHireDraft(msgId, cardKey, field, value) {
  hireDrafts[`${msgId}:${cardKey}:${field}`] = value;
}

function hireSuggestedAgent(msgId, card, executeAfter) {
  const id = String(getHireDraft(msgId, card, 'id') || '').trim();
  const name = String(getHireDraft(msgId, card, 'name') || '').trim();
  const role = String(getHireDraft(msgId, card, 'role') || '').trim();
  const prompt = executeAfter ? String(getHireDraft(msgId, card, 'prompt') || '').trim() : '';
  if (!id) return;
  const details = buildDetailsFromRole(role, name || id);
  emitAction('HIRE_AND_DISPATCH_AGENT', {
    id,
    name: name || id,
    role,
    instructions: details.instructions,
    quickPrompts: details.quickPrompts,
    prompt,
    fromAgentId: (props.panelData && props.panelData.agent && props.panelData.agent.id) || 'Master'
  });
}

// 대화 탭에는 본문이 존재하는 USER / RESPONSE / ERROR 항목만 남겨 도구-전용 빈 스텝 여백을 방지함
const chatMessages = computed(() => {
  const list = Array.isArray(props.panelData && props.panelData.messages)
    ? props.panelData.messages
    : [];
  return list.filter(msg => msg && (msg.role === 'user' || Boolean(msg.content)));
});

const visibleAbortedTurn = computed(() => {
  const aborted = props.panelData && props.panelData.abortedTurn;
  if (!aborted || !aborted.prompt || (props.panelData && props.panelData.activeStream)) {
    return null;
  }
  const cleanAborted = cleanUserDisplayContent(aborted.prompt);
  if (!cleanAborted) return null;
  const users = chatMessages.value.filter(m => m && m.role === 'user');
  const lastUser = users[users.length - 1];
  if (lastUser && cleanUserDisplayContent(lastUser.content) === cleanAborted) {
    return null;
  }
  return aborted;
});

const toolHistoryEntries = computed(() => {
  const list = Array.isArray(props.panelData && props.panelData.messages)
    ? props.panelData.messages
    : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const msg = list[i];
    if (!msg || !Array.isArray(msg.toolCalls) || msg.toolCalls.length === 0) continue;
    out.push({
      id: msg.id || `tool-${i}`,
      timestamp: msg.timestamp || null,
      toolCalls: msg.toolCalls
    });
  }
  return out;
});

const totalToolCallCount = computed(() =>
  toolHistoryEntries.value.reduce((acc, entry) => acc + entry.toolCalls.length, 0)
);
const rawVisibleInsideFriendlyKeys = reactive(new Set());
const markdownCache = new Map();

const errorExplainMode = computed(() => props.panelData.errorExplainMode === 'friendly' ? 'friendly' : 'raw');

function getErrorInfo(rawText) {
  const key = makeErrorKey(rawText);
  const map = props.panelData.errorExplanations || {};
  return {
    key,
    ruleHint: translateErrorByRules(rawText),
    aiEntry: map[key] || null
  };
}

function isErrorFriendlyVisible(rawText) {
  const { key, aiEntry } = getErrorInfo(rawText);
  const hasAiState = Boolean(aiEntry && (aiEntry.loading || aiEntry.aiExplanation || aiEntry.error || aiEntry.skippedReason));
  if (errorExplainMode.value === 'friendly') {
    return !friendlyToggledErrorKeys.has(key);
  }
  return friendlyToggledErrorKeys.has(key) || hasAiState;
}

function toggleErrorFriendly(rawText) {
  const key = makeErrorKey(rawText);
  if (friendlyToggledErrorKeys.has(key)) friendlyToggledErrorKeys.delete(key);
  else friendlyToggledErrorKeys.add(key);
}

function isRawInsideFriendlyVisible(rawText) {
  return rawVisibleInsideFriendlyKeys.has(makeErrorKey(rawText));
}

function toggleRawInsideFriendly(rawText) {
  const key = makeErrorKey(rawText);
  if (rawVisibleInsideFriendlyKeys.has(key)) rawVisibleInsideFriendlyKeys.delete(key);
  else rawVisibleInsideFriendlyKeys.add(key);
}

function isAiExplainLoading(rawText) {
  const { aiEntry } = getErrorInfo(rawText);
  return Boolean(aiEntry && aiEntry.loading);
}

function requestAiExplain(rawText, commandLine) {
  if (!rawText) return;
  emitAction('EXPLAIN_ERROR', {
    errorText: rawText,
    commandLine: commandLine || '',
    agentId: props.panelData.agent && props.panelData.agent.id
  });
}

/**
 * 상위 레이아웃으로 단일 액션 전달
 * @author Jangsung
 * @param {String} type
 * @param {Object} payload
 */
function emitAction(type, payload) {
  emit('action', { type, payload });
}

function onChildAction(action) {
  if (action && action.type) {
    emit('action', action);
  }
}

function onWorkflowAction(action) {
  if (!action || !action.type) return;
  emit('action', action);
  if (action.type === 'SEND_PROMPT') {
    activeTab.value = 'chat';
    isPinnedToBottom.value = true;
    scrollToBottom(true);
  }
}

const latestBlogDraft = computed(() => {
  const list = chatMessages.value;
  const photos = (props.panelData && props.panelData.workflowPhotos) || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const msg = list[i];
    if (!msg || msg.role === 'user' || msg.isError || !msg.content) continue;
    const parsed = parseBlogDraft(msg.content, photos);
    if (parsed) return parsed;
  }
  return null;
});

const latestInstagramDraft = computed(() => {
  const list = chatMessages.value;
  const photos = (props.panelData && props.panelData.workflowPhotos) || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const msg = list[i];
    if (!msg || msg.role === 'user' || msg.isError || !msg.content) continue;
    const parsed = parseInstagramDraft(msg.content, photos);
    if (parsed) return parsed;
  }
  return null;
});

const latestModuleDraft = computed(() => {
  const serverModules = (props.panelData && props.panelData.modules) || [];
  const enabledMods = getEnabledClientModules(serverModules).filter(m => typeof m.parseDraft === 'function');
  if (enabledMods.length === 0) return null;
  const list = chatMessages.value;
  const photos = (props.panelData && props.panelData.workflowPhotos) || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const msg = list[i];
    if (!msg || msg.role === 'user' || msg.isError || !msg.content) continue;
    for (let j = 0; j < enabledMods.length; j++) {
      const mod = enabledMods[j];
      const parsed = mod.parseDraft(msg.content, photos);
      if (parsed) {
        return { moduleId: mod.id, templateId: mod.template.id, draft: parsed };
      }
    }
  }
  return null;
});

const workflowFormData = computed(() => ({
  agentId: (props.panelData.agent && props.panelData.agent.id) || '',
  draft: (props.panelData && props.panelData.workflowForm) || {},
  skills: (props.panelData && props.panelData.skills) || [],
  modules: (props.panelData && props.panelData.modules) || [],
  targetWorkspace: (props.panelData && props.panelData.targetWorkspace) || '',
  attachments: props.panelData.workflowPhotos || [],
  uploadingAttachments: Boolean(props.panelData.uploadingAttachments),
  isBusy: Boolean(props.panelData.isBusy),
  latestBlogDraft: latestBlogDraft.value,
  latestInstagramDraft: latestInstagramDraft.value,
  latestModuleDraft: latestModuleDraft.value,
  naverDraftState: props.panelData.naverDraftState || { loading: false, message: '', error: '', needsLogin: false },
  instagramDraftState: props.panelData.instagramDraftState || { loading: false, message: '', error: '', needsLogin: false }
}));

const sessionTokenBarData = computed(() => ({
  convId: props.panelData.agent && props.panelData.agent.convId,
  sessionUsage: props.panelData.sessionUsage || null,
  agentTokenUsage: props.panelData.agent && props.panelData.agent.tokenUsage,
  startedAtIso: props.panelData.agent && props.panelData.agent.startedAtIso,
  lastActiveIso: props.panelData.agent && props.panelData.agent.lastActiveIso,
  durationMs: props.panelData.agent && props.panelData.agent.durationMs
}));

const rawLogTabData = computed(() => ({
  fontSize: chatFontSize.value,
  totalToolCallCount: totalToolCallCount.value,
  toolHistoryEntries: toolHistoryEntries.value,
  rawStreamLogs: props.panelData.rawStreamLogs || [],
  agentLogs: (props.panelData.agent && props.panelData.agent.logs) || []
}));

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

function isLongUserText(text) {
  return typeof text === 'string' && (text.length > 260 || text.split(/\r?\n/).length > 4);
}

function cleanUserDisplayContent(raw) {
  return String(raw || '')
    .replace(/^\/plan\s+/i, '')
    .replace(/^\[(?:담당 역할|서재 영역):[^\r\n]*\]\s*/m, '')
    .replace(/^\/plan\s+/i, '')
    .trim();
}

function getUserDisplayText(msg) {
  if (!msg || !msg.content) return '-';
  const text = cleanUserDisplayContent(msg.content) || '-';
  if (expandedUserIds.has(msg.id) || !isLongUserText(text)) {
    return text;
  }
  return `${text.slice(0, 240).trim()}...`;
}

function toggleUserExpand(id) {
  if (expandedUserIds.has(id)) expandedUserIds.delete(id);
  else expandedUserIds.add(id);
}

function renderMarkdownCached(id, text) {
  const key = `${id}:${text.length}`;
  if (markdownCache.has(key)) return markdownCache.get(key);
  const html = renderMarkdown(text);
  if (markdownCache.size > 250) markdownCache.clear();
  markdownCache.set(key, html);
  return html;
}

function renderStreamMarkdown(text) {
  return renderMarkdown(text);
}

const filePreview = computed(() => (props.panelData && props.panelData.filePreview) || { open: false });

/**
 * 코드블록 복사 버튼 및 로컬 문서(file://, .md) 링크 클릭 이벤트 위임
 * @author Jangsung
 * @param {MouseEvent} ev
 */
async function onMarkdownClick(ev) {
  const btn = ev.target && ev.target.closest ? ev.target.closest('.md-code-copy') : null;
  if (btn) {
    const wrap = btn.closest('.md-code-wrap');
    const codeEl = wrap ? wrap.querySelector('pre code') : null;
    if (!codeEl) return;
    try {
      await navigator.clipboard.writeText(codeEl.textContent || '');
      btn.textContent = '복사됨';
      setTimeout(() => {
        btn.textContent = '복사';
      }, 1200);
    } catch (_) {}
    return;
  }

  const link = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
  if (!link) return;
  const href = (link.getAttribute('href') || '').trim();
  if (!href || href.startsWith('#') || /^https?:\/\//i.test(href) || /^mailto:/i.test(href)) {
    return;
  }
  ev.preventDefault();
  const convId = (props.panelData && props.panelData.agent && props.panelData.agent.convId) || '';
  emitAction('OPEN_FILE_PREVIEW', { path: href, convId });
}

function onScrollContainer() {
  const el = chatScrollRef.value;
  if (!el) return;
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  isPinnedToBottom.value = distanceFromBottom <= 36;
}

function scrollToBottom(force = false) {
  nextTick(() => {
    if (activeTab.value === 'raw') {
      if (rawTabRef.value && typeof rawTabRef.value.scrollToBottom === 'function') {
        rawTabRef.value.scrollToBottom();
      }
      return;
    }
    const el = chatScrollRef.value;
    if (!el) return;
    if (force || isPinnedToBottom.value) {
      el.scrollTop = el.scrollHeight;
    }
  });
}

watch(
  () => [
    props.panelData.agent.id,
    props.panelData.messages.length,
    props.panelData.activeStream && props.panelData.activeStream.text,
    props.panelData.rawStreamLogs.length
  ],
  () => {
    scrollToBottom(false);
  }
);

watch(
  () => props.panelData.agent.id,
  () => {
    isPinnedToBottom.value = true;
    scrollToBottom(true);
  }
);

function onDocKeydown(ev) {
  if (ev.key === 'Escape' && isExpanded.value && !filePreview.value.open) {
    isExpanded.value = false;
  }
}

onMounted(() => {
  document.addEventListener('keydown', onDocKeydown);
});

onUnmounted(() => {
  document.removeEventListener('keydown', onDocKeydown);
});
</script>

<style lang="scss" scoped>
.chat-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background-color: $term-bg;

  &.is-expanded {
    position: fixed;
    inset: 12px;
    z-index: 500;
    border: 1px solid $border-strong;
    border-radius: 6px;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55);
  }
}

.tool-btn.is-expanded-btn {
  background-color: $navy-accent;
  border-color: $navy-border;
  color: $text-primary;
}

.panel-toolbar {
  height: 36px;
  min-height: 36px;
  padding: 0 12px;
  background-color: $bg-header;
  border-bottom: 1px solid $border-strong;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tab-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.tab-btn {
  padding: 5px 10px;
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  color: $text-muted;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    color: $text-secondary;
  }

  &.is-active {
    color: $text-primary;
    border-bottom-color: $state-working;
  }
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.error-mode-ctrl {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-right: 4px;
}

.error-mode-label {
  font-size: 10.5px;
  color: $text-muted;
  margin-right: 2px;
}

.mode-btn {
  padding: 2px 6px;
  font-size: 10.5px;

  &.is-selected {
    background-color: $navy-accent;
    border-color: $navy-border;
    color: $text-primary;
  }
}

.font-stepper {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 4px 1px 6px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  margin-right: 2px;
}

.font-size-val {
  min-width: 28px;
  text-align: center;
  font-family: $font-mono;
  font-size: 10.5px;
  color: $text-secondary;
}

.font-arrows {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.font-arrow-btn {
  padding: 0 3px;
  line-height: 1;
  height: 10px;
  background: transparent;
  border: none;
  color: $text-secondary;
  font-size: 7.5px;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: $text-primary;
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
}

.meta-count {
  font-family: $font-mono;
  font-size: 11px;
  color: $text-muted;
}

.tool-btn {
  padding: 3px 8px;
  background-color: $bg-elevated;
  border: 1px solid $border-strong;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 11px;
  cursor: pointer;

  &:hover:not(:disabled) {
    background-color: $bg-hover;
    color: $text-primary;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.terminal-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 20px;
  font-family: $font-mono;
  font-size: 13px;
  line-height: 1.65;
  background-color: $term-bg;
}

.boot-line {
  margin-bottom: 2px;
}

.boot-meta {
  font-size: 0.88em;
  color: $text-muted;
  margin-bottom: 12px;
}

.empty-guide {
  padding: 10px 12px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 4px;
  font-family: $font-sans;
  font-size: 0.95em;
  line-height: 1.6;
}

.thread-item,
.stream-turn {
  margin-bottom: 14px;
}

.user-turn {
  margin-bottom: 8px;
}

.turn-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 4px;
}

.prompt-prefix {
  color: $term-blue;
  font-weight: 700;
}

.cmd-echo {
  color: $text-primary;
  font-weight: 600;
}

.turn-role {
  font-size: 11px;
  font-weight: 700;
}

.turn-time {
  font-size: 10.5px;
  color: $text-muted;
}

.aborted-tag {
  font-family: $font-mono;
  font-size: 10.5px;
  font-weight: 700;
  color: $term-yellow;
}

.inline-toggle-btn {
  padding: 1px 6px;
  background-color: $bg-elevated;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  color: $text-secondary;
  font-size: 10.5px;
  cursor: pointer;

  &:hover {
    color: $text-primary;
  }
}

.user-prompt-box {
  padding: 9px 12px;
  background-color: $bg-user-turn;
  border: 1px solid $border-user-turn;
  border-left: 3px solid $term-blue;
  border-radius: 0 4px 4px 0;
  font-family: $font-sans;
  font-size: 1em;
  color: $text-primary;
  white-space: pre-wrap;
  word-break: break-word;
}

.answer-box {
  padding: 11px 13px;
  background-color: $bg-answer;
  border: 1px solid $border-answer;
  border-left: 3px solid $term-green;
  border-radius: 0 4px 4px 0;
  font-family: $font-sans;

  &.is-streaming {
    border-color: $border-stream;
    border-left-color: $term-green;
    background-color: $bg-stream;
  }

  &.is-error {
    border-color: $border-error-box;
    border-left-color: $term-danger;
    background-color: $bg-error-box;
  }
}

.answer-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
  font-family: $font-mono;
  font-size: 11px;
}

.msg-token-chip {
  margin-left: auto;
  padding: 1px 6px;
  background-color: $bg-input;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  font-size: 10px;
  color: $text-muted;
}

.tag-done {
  color: $term-green;
  font-weight: 700;
}

.tag-error {
  color: $term-danger;
  font-weight: 700;
}

.tag-stream {
  color: $term-green;
  font-weight: 700;
}

.stream-error-wrap {
  margin-bottom: 8px;
}

.stream-error-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 5px;
  font-family: $font-mono;
  font-size: 11px;
}

.stream-error {
  color: $term-danger;
  font-family: $font-mono;
  font-size: 12px;
  margin-bottom: 6px;
}

.error-friendly-box {
  margin: 4px 0 8px;
  padding: 8px 10px;
  background-color: $bg-surface;
  border: 1px solid $border-strong;
  border-radius: 4px;
  font-family: $font-sans;
  font-size: 12px;
  line-height: 1.5;
}

.friendly-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.friendly-title {
  font-weight: 700;
  color: $term-yellow;
}

.friendly-meta {
  font-size: 10px;
  color: $text-muted;
}

.friendly-summary {
  color: $text-primary;
  margin-bottom: 3px;
}

.friendly-action {
  color: $term-green;
  font-size: 11.5px;
}

.friendly-loading {
  margin-top: 6px;
  font-size: 11px;
  color: $term-blue;
}

.friendly-err {
  margin-top: 6px;
  font-size: 11px;
  color: $term-danger;
}

.friendly-note {
  margin-top: 6px;
  font-size: 11px;
  color: $text-secondary;
}

.friendly-ai {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
}

.raw-toggle-btn {
  margin-top: 4px;
}

.cursor {
  display: inline-block;
  width: 7px;
  height: 14px;
  vertical-align: -2px;
  background-color: $term-green;
  margin-left: 4px;
  animation: term-blink 0.9s infinite;
}

@keyframes term-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0; }
}

.c-muted { color: $text-muted; }
.c-text { color: $text-secondary; }
.c-green { color: $term-green; }
.c-yellow { color: $term-yellow; }
.c-blue { color: $term-blue; }

.delegation-cards {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.delegation-head {
  font-family: $font-mono;
  font-size: 11px;
  font-weight: 700;
  color: $term-blue;
}

.delegation-card {
  padding: 7px 9px;
  background-color: $bg-input;
  border: 1px solid $border-strong;
  border-radius: 4px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.delegation-card-top {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
  min-width: 0;
}

.delegation-target {
  color: $term-green;
  font-weight: 700;
  flex-shrink: 0;
}

.delegation-id {
  font-size: 10.5px;
  color: $text-muted;
  flex-shrink: 0;
}

.delegation-role {
  color: $text-secondary;
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.delegation-input {
  width: 100%;
  resize: vertical;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  color: $text-primary;
  padding: 5px 7px;
  font-family: $font-sans;
  font-size: 11.5px;
  line-height: 1.45;
  outline: none;

  &:focus {
    border-color: $state-working;
  }
}

.delegation-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.is-dispatch-primary {
  background-color: $navy-accent;
  border-color: $navy-border;
  color: $text-primary;

  &:hover {
    background-color: $navy-accent-hover;
  }
}

.hire-head {
  font-family: $font-mono;
  font-size: 11px;
  font-weight: 700;
  color: $term-yellow;
}

.hire-fields-grid {
  display: grid;
  grid-template-columns: 110px 130px 1fr;
  gap: 6px;
}

.hire-input {
  min-width: 0;
  background-color: $bg-surface;
  border: 1px solid $border-subtle;
  border-radius: 3px;
  color: $text-primary;
  padding: 4px 7px;
  font-size: 11.5px;
  outline: none;

  &:focus {
    border-color: $state-working;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.hire-exists-badge {
  font-size: 10.5px;
  color: $term-green;
  font-weight: 600;
}
</style>
